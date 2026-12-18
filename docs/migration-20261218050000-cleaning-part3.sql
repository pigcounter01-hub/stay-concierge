-- 20261218050000_cleaning.sql 분할 실행 3/5: 운영자 RPC(수정·링크·확인/반려)·담당자 조회 RPC
-- 원본: supabase/migrations/20261218050000_cleaning.sql (1221줄, 브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part2 → part3 → part4 → part5. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part5까지 끝나기 전에는 앱을 배포하지 않는다(권한 grant가 part5에 있다).

begin;

-- 일정 수정: 제출·확인 뒤에는 이력 보존을 위해 막는다.
-- 체크리스트 스냅샷은 수정 대상이 아니다(템플릿 변경도 기존 일정에 영향 없음).
create or replace function public.update_cleaning_job(
  p_job_id uuid,
  p_scheduled_at timestamptz,
  p_assignee_name text,
  p_assignee_contact text,
  p_instructions text,
  p_share_address boolean,
  p_share_access boolean
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.cleaning_jobs%rowtype;
begin
  v_job := public.cleaning_owned_job(p_job_id);
  if v_job.status not in ('scheduled', 'in_progress', 'rejected') then
    raise exception '제출된 업무는 수정할 수 없습니다.';
  end if;
  if p_scheduled_at is null
     or p_scheduled_at < now() - interval '366 days'
     or p_scheduled_at > now() + interval '730 days' then
    raise exception '청소 날짜와 시간이 올바르지 않습니다.';
  end if;
  if char_length(trim(coalesce(p_assignee_name, ''))) > 100
     or char_length(trim(coalesce(p_assignee_contact, ''))) > 100
     or char_length(trim(coalesce(p_instructions, ''))) > 2000 then
    raise exception '입력 길이가 올바르지 않습니다.';
  end if;

  update public.cleaning_jobs
  set scheduled_at = p_scheduled_at,
      assignee_name = trim(coalesce(p_assignee_name, '')),
      assignee_contact = trim(coalesce(p_assignee_contact, '')),
      instructions = trim(coalesce(p_instructions, '')),
      share_address = coalesce(p_share_address, false),
      share_access = coalesce(p_share_access, false)
  where id = p_job_id;

  perform public.cleaning_log_event(p_job_id, 'operator', 'updated', '');
  return true;
end;
$$;

-- 비공개 링크 발급/재발급. 재발급하면 이전 토큰은 즉시 무효가 된다.
-- 만료 기본값: 일정 + 48시간과 발급 + 24시간 중 늦은 쪽, 최대 발급 + 30일.
create or replace function public.issue_cleaning_link(
  p_job_id uuid,
  p_expires_at timestamptz default null
)
returns table (token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.cleaning_jobs%rowtype;
  v_token text;
  v_expires_at timestamptz;
begin
  v_job := public.cleaning_owned_job(p_job_id);
  if v_job.status = 'confirmed' then
    raise exception '확인 완료된 업무에는 링크를 발급할 수 없습니다.';
  end if;

  if p_expires_at is null then
    v_expires_at := least(
      greatest(v_job.scheduled_at + interval '48 hours', now() + interval '24 hours'),
      now() + interval '30 days'
    );
  else
    if p_expires_at <= now() + interval '10 minutes'
       or p_expires_at > now() + interval '30 days' then
      raise exception '링크 만료는 지금부터 30일 이내로 정해 주세요.';
    end if;
    v_expires_at := p_expires_at;
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  update public.cleaning_jobs
  set token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex'),
      link_issued_at = now(),
      link_expires_at = v_expires_at,
      link_revoked_at = null
  where id = p_job_id;

  perform public.cleaning_log_event(p_job_id, 'operator', 'link_issued', '');
  return query select v_token, v_expires_at;
end;
$$;

create or replace function public.revoke_cleaning_link(p_job_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.cleaning_jobs%rowtype;
begin
  v_job := public.cleaning_owned_job(p_job_id);
  if v_job.link_issued_at is null then
    raise exception '발급된 링크가 없습니다.';
  end if;
  if v_job.link_revoked_at is not null then
    return true;
  end if;
  update public.cleaning_jobs
  set link_revoked_at = now()
  where id = p_job_id;
  perform public.cleaning_log_event(p_job_id, 'operator', 'link_revoked', '');
  return true;
end;
$$;

-- 운영자 확인/반려. 반려는 사유 필수, 반려 뒤 담당자는 같은 링크로 재작업한다.
create or replace function public.review_cleaning_job(
  p_job_id uuid,
  p_decision text,
  p_reason text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.cleaning_jobs%rowtype;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  v_job := public.cleaning_owned_job(p_job_id);
  if p_decision not in ('confirmed', 'rejected') then
    raise exception '처리 방식이 올바르지 않습니다.';
  end if;
  if v_job.status <> 'submitted' then
    raise exception '완료 제출된 업무만 확인하거나 반려할 수 있습니다.';
  end if;
  if p_decision = 'rejected' and char_length(v_reason) not between 1 and 1000 then
    raise exception '반려 사유를 1~1000자로 입력해 주세요.';
  end if;
  if char_length(v_reason) > 1000 then
    raise exception '사유는 1000자 이하로 입력해 주세요.';
  end if;

  update public.cleaning_jobs
  set status = p_decision,
      reviewed_at = now(),
      review_reason = v_reason
  where id = p_job_id;

  perform public.cleaning_log_event(
    p_job_id, 'operator', p_decision, v_reason
  );
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. 담당자 RPC (로그인 없음, 업무 토큰만)
-- ---------------------------------------------------------------------------

-- 업무 조회: 유효한 토큰으로 해당 업무 하나만 본다.
-- 주소·출입 정보는 일정별 공개 선택이 켜진 것만 포함한다.
-- 담당자 연락처·타 업무·운영자 정보는 응답에 없다.
create or replace function public.get_cleaning_job(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ip_hash text := public.request_ip_hash();
  v_job public.cleaning_jobs%rowtype;
  v_property public.properties%rowtype;
begin
  if (
    select count(*) from public.cleaning_access_attempts
    where ip_hash = v_ip_hash
      and success = false
      and created_at > now() - interval '1 hour'
  ) >= 30 then
    return jsonb_build_object('status', 'invalid');
  end if;

  v_job := public.cleaning_job_by_token(p_token, false);
  if v_job.id is null then
    insert into public.cleaning_access_attempts (ip_hash, success)
    values (v_ip_hash, false);
    -- 시도 기록이 무한히 쌓이지 않게 오래된 기록을 같은 IP 기준으로 정리한다.
    delete from public.cleaning_access_attempts
    where ip_hash = v_ip_hash and created_at < now() - interval '7 days';
    return jsonb_build_object('status', 'invalid');
  end if;

  select * into v_property
  from public.properties where id = v_job.property_id;
  if v_property.id is null or public.is_operator_suspended(v_property.owner_id) then
    return jsonb_build_object('status', 'invalid');
  end if;
  if v_job.link_revoked_at is not null then
    return jsonb_build_object('status', 'revoked');
  end if;
  if v_job.link_expires_at is not null and v_job.link_expires_at <= now() then
    return jsonb_build_object('status', 'expired');
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'property_name', v_property.name,
    'scheduled_at', v_job.scheduled_at,
    'assignee_name', v_job.assignee_name,
    'instructions', v_job.instructions,
    'checklist', v_job.checklist,
    'cleaner_memo', v_job.cleaner_memo,
    'job_status', v_job.status,
    'submitted_at', v_job.submitted_at,
    'review_reason', case when v_job.status = 'rejected' then v_job.review_reason else '' end,
    'address', case
      when v_job.share_address then trim(
        coalesce(v_property.address_area, '') || ' ' ||
        coalesce(v_property.address_detail, '') || ' ' ||
        coalesce(v_property.unit_info, '')
      )
      else ''
    end,
    'access_guide', case when v_job.share_access then v_property.access_guide else '' end,
    'door_code', case when v_job.share_access then v_property.door_code else '' end,
    'link_expires_at', v_job.link_expires_at,
    'photos', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', ph.id,
          'kind', ph.kind,
          'file_name', ph.file_name,
          'created_at', ph.created_at
        ) order by ph.created_at
      )
      from public.cleaning_photos ph
      where ph.job_id = v_job.id and ph.uploaded_at is not null
    ), '[]'::jsonb)
  );
end;
$$;


-- 중간 상태 보안: RPC 실행 권한은 part5에서 grant한다.
revoke execute on function public.update_cleaning_job(uuid, timestamptz, text, text, text, boolean, boolean) from public, anon, authenticated;
revoke execute on function public.issue_cleaning_link(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.revoke_cleaning_link(uuid) from public, anon, authenticated;
revoke execute on function public.review_cleaning_job(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.get_cleaning_job(text) from public, anon, authenticated;

commit;
