-- 20261218050000_cleaning.sql 분할 실행 2/5: 내부 헬퍼(뒷부분)·운영자 RPC(템플릿 저장·일정 등록)
-- 원본: supabase/migrations/20261218050000_cleaning.sql (1221줄, 브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part2 → part3 → part4 → part5. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part5까지 끝나기 전에는 앱을 배포하지 않는다(권한 grant가 part5에 있다).

begin;

-- 토큰으로 업무 조회. 해시 비교라 토큰 원문은 어디에도 남지 않는다.
create or replace function public.cleaning_job_by_token(
  p_token text,
  p_lock boolean default false
)
returns public.cleaning_jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.cleaning_jobs%rowtype;
begin
  if p_lock then
    select * into v_job
    from public.cleaning_jobs
    where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
    for update;
  else
    select * into v_job
    from public.cleaning_jobs
    where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
  end if;
  return v_job;
end;
$$;

-- 토큰 사용 가능 여부 검증(변경 RPC 공통). 실패 사유는 토큰 소지자에게만
-- 구분해 알려준다. 잘못된 토큰은 여기서 기록하지 않는다(예외 시 롤백되므로
-- 기록은 get_cleaning_job이 맡고, 여기서는 그 기록으로 속도 제한만 건다).
create or replace function public.cleaning_assert_token_job(
  p_token text,
  p_require_editable boolean
)
returns public.cleaning_jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.cleaning_jobs%rowtype;
  v_owner_id uuid;
begin
  if (
    select count(*) from public.cleaning_access_attempts
    where ip_hash = public.request_ip_hash()
      and success = false
      and created_at > now() - interval '1 hour'
  ) >= 30 then
    raise exception '시도가 너무 많습니다. 잠시 뒤 다시 시도해 주세요.';
  end if;

  v_job := public.cleaning_job_by_token(p_token, true);
  if v_job.id is null then
    raise exception '청소 링크가 올바르지 않습니다.';
  end if;
  if v_job.link_revoked_at is not null then
    raise exception '폐기된 청소 링크입니다. 운영자에게 문의해 주세요.';
  end if;
  if v_job.link_expires_at is not null and v_job.link_expires_at <= now() then
    raise exception '만료된 청소 링크입니다. 운영자에게 새 링크를 요청해 주세요.';
  end if;

  select owner_id into v_owner_id
  from public.properties where id = v_job.property_id;
  if v_owner_id is null or public.is_operator_suspended(v_owner_id) then
    raise exception '청소 링크가 올바르지 않습니다.';
  end if;

  if p_require_editable
     and v_job.status not in ('scheduled', 'in_progress', 'rejected') then
    raise exception '이미 제출된 업무는 수정할 수 없습니다.';
  end if;
  return v_job;
end;
$$;

-- 담당자가 제출한 체크리스트가 스냅샷 항목과 같은지(순서 포함) 검증한다.
-- 담당자는 done만 바꿀 수 있고 항목 자체는 바꿀 수 없다.
create or replace function public.cleaning_assert_same_items(
  p_snapshot jsonb,
  p_submitted jsonb
)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  v_normalized jsonb := public.cleaning_normalize_checklist(p_submitted);
  v_snapshot_labels text[];
  v_submitted_labels text[];
begin
  select array_agg(item ->> 'label' order by ord) into v_snapshot_labels
  from jsonb_array_elements(p_snapshot) with ordinality as t(item, ord);
  select array_agg(item ->> 'label' order by ord) into v_submitted_labels
  from jsonb_array_elements(v_normalized) with ordinality as t(item, ord);
  if v_snapshot_labels is distinct from v_submitted_labels then
    raise exception '체크리스트 항목은 바꿀 수 없습니다.';
  end if;
  return v_normalized;
end;
$$;

revoke execute on function public.cleaning_default_checklist()
  from public, anon, authenticated;
revoke execute on function public.cleaning_normalize_checklist(jsonb)
  from public, anon, authenticated;
revoke execute on function public.cleaning_normalize_items(jsonb)
  from public, anon, authenticated;
revoke execute on function public.cleaning_log_event(uuid, text, text, text)
  from public, anon, authenticated;
revoke execute on function public.cleaning_owned_job(uuid)
  from public, anon, authenticated;
revoke execute on function public.cleaning_job_by_token(text, boolean)
  from public, anon, authenticated;
revoke execute on function public.cleaning_assert_token_job(text, boolean)
  from public, anon, authenticated;
revoke execute on function public.cleaning_assert_same_items(jsonb, jsonb)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. 운영자 RPC (본인 숙소만)
-- ---------------------------------------------------------------------------

create or replace function public.save_cleaning_template(
  p_property_id uuid,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_items jsonb := public.cleaning_normalize_items(p_items);
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if not exists (
    select 1 from public.properties
    where id = p_property_id and owner_id = auth.uid()
  ) then
    raise exception '숙소를 찾을 수 없습니다.';
  end if;
  insert into public.cleaning_checklist_templates (property_id, items)
  values (p_property_id, v_items)
  on conflict (property_id) do update set items = excluded.items;
  return v_items;
end;
$$;

create or replace function public.create_cleaning_job(
  p_property_id uuid,
  p_scheduled_at timestamptz,
  p_assignee_name text,
  p_assignee_contact text,
  p_instructions text,
  p_checklist jsonb,
  p_share_address boolean,
  p_share_access boolean
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_checklist jsonb;
  v_template_items jsonb;
  v_job_id uuid;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if p_scheduled_at is null
     or p_scheduled_at < now() - interval '366 days'
     or p_scheduled_at > now() + interval '730 days' then
    raise exception '청소 날짜와 시간이 올바르지 않습니다.';
  end if;
  if char_length(trim(coalesce(p_assignee_name, ''))) > 100 then
    raise exception '담당자 이름은 100자 이하로 입력해 주세요.';
  end if;
  if char_length(trim(coalesce(p_assignee_contact, ''))) > 100 then
    raise exception '담당자 연락처는 100자 이하로 입력해 주세요.';
  end if;
  if char_length(trim(coalesce(p_instructions, ''))) > 2000 then
    raise exception '전달 사항은 2000자 이하로 입력해 주세요.';
  end if;
  if not exists (
    select 1 from public.properties
    where id = p_property_id and owner_id = auth.uid()
  ) then
    raise exception '숙소를 찾을 수 없습니다.';
  end if;

  -- 체크리스트를 비워 보내면 숙소 템플릿, 없으면 기본 항목을 스냅샷으로 쓴다.
  if p_checklist is null
     or (jsonb_typeof(p_checklist) = 'array' and jsonb_array_length(p_checklist) = 0) then
    select items into v_template_items
    from public.cleaning_checklist_templates
    where property_id = p_property_id;
    if v_template_items is not null and jsonb_array_length(v_template_items) > 0 then
      v_checklist := public.cleaning_normalize_checklist(v_template_items);
    else
      v_checklist := public.cleaning_default_checklist();
    end if;
  else
    v_checklist := public.cleaning_normalize_checklist(p_checklist);
  end if;
  -- 새 업무의 체크 상태는 항상 미완료에서 시작한다.
  select coalesce(
    jsonb_agg(
      jsonb_build_object('label', item ->> 'label', 'done', false) order by ord
    ),
    '[]'::jsonb
  ) into v_checklist
  from jsonb_array_elements(v_checklist) with ordinality as t(item, ord);

  insert into public.cleaning_jobs (
    property_id, scheduled_at, assignee_name, assignee_contact,
    instructions, checklist, share_address, share_access
  ) values (
    p_property_id,
    p_scheduled_at,
    trim(coalesce(p_assignee_name, '')),
    trim(coalesce(p_assignee_contact, '')),
    trim(coalesce(p_instructions, '')),
    v_checklist,
    coalesce(p_share_address, false),
    coalesce(p_share_access, false)
  )
  returning id into v_job_id;

  perform public.cleaning_log_event(v_job_id, 'operator', 'created', '');
  return v_job_id;
end;
$$;


-- 중간 상태 보안: 운영자 RPC 실행 권한은 part5에서 grant한다.
revoke execute on function public.save_cleaning_template(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.create_cleaning_job(uuid, timestamptz, text, text, text, jsonb, boolean, boolean) from public, anon, authenticated;

commit;
