-- Stay Concierge LITE 청소 기능: 운영자 수동 배정, 업무 전용 비공개 링크,
-- 체크리스트·완료 제출·전/후 사진, 운영자 확인/반려.
-- 적용 순서: 20261218040000까지 적용된 DB에 이 파일을 적용한 뒤 앱을 배포한다.
--   (앱이 아래 테이블·RPC를 호출하므로 순서가 바뀌면 청소 화면이 실패한다.
--    요약 화면의 청소 조회는 실패를 흡수하므로 다른 메뉴는 동작한다.)
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB에 적용 금지.
-- 재실행 안전: create table if not exists, create or replace,
--   drop policy if exists + create policy, revoke/grant 반복 가능.
--   전체를 한 트랜잭션으로 묶어 부분 적용을 막는다.
--
-- 보안 원칙
-- - 업무 토큰 원문은 저장하지 않고 sha256 해시만 저장한다(기존 요청·예약과 동일).
--   토큰은 해당 업무 하나에만 유효하고, 완료 확인·폐기·만료 뒤에는 수정할 수 없다.
-- - 담당자는 로그인 없이 RPC로만 접근한다. anon에는 청소 테이블 권한을 주지 않는다.
--   Storage 정책도 테이블을 직접 참조하지 않고 security definer 헬퍼만 호출한다
--   (20261218030000/040000에서 겪은 permission denied 패턴 방지).
-- - 담당자 연락처는 운영자 본인만 조회한다. 관리자(마스터) 조회 정책도 두지 않는다.
--   token_hash 컬럼은 운영자에게도 grant하지 않는다.
-- - 주소·출입 정보는 운영자가 일정별로 공개 선택한 것만 토큰 RPC가 돌려준다.
--   숙소 기본정보의 공개 토글(show_address_public 등)과는 별개다. 기본 비공개.
-- - 링크 만료 기본값은 일정 시각 + 48시간(최소 발급 + 24시간, 최대 발급 + 30일).
--   운영자가 발급 시 1/3/7/14일로 바꿀 수 있고 언제든 폐기·재발급할 수 있다.
--   재발급하면 이전 토큰 해시를 교체하므로 옛 링크는 즉시 무효가 된다.
-- - 사진은 비공개 버킷 cleaning-photos, 전/후 각 10장, 장당 5MB,
--   JPEG/PNG/WebP만. 운영자 조회는 단기 서명 URL로만 한다.
-- - 잘못된 토큰 조회는 IP 해시 기준 시간당 30회까지만 허용한다(기존 패턴).
-- - 예약 자동배정·업체 매칭·근태·정산은 이 마이그레이션 범위가 아니다.

begin;

-- ---------------------------------------------------------------------------
-- 1. 테이블
-- ---------------------------------------------------------------------------

-- 숙소별 체크리스트 템플릿(숙소당 1개). 일정 등록 때 스냅샷으로 복사된다.
create table if not exists public.cleaning_checklist_templates (
  property_id uuid primary key references public.properties (id) on delete cascade,
  items jsonb not null default '[]'::jsonb
    check (jsonb_typeof(items) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cleaning_jobs (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  scheduled_at timestamptz not null,
  assignee_name text not null default ''
    check (char_length(assignee_name) <= 100),
  -- 담당자 연락처: 운영자 본인만 조회(RLS + 관리자 정책 없음).
  assignee_contact text not null default ''
    check (char_length(assignee_contact) <= 100),
  instructions text not null default ''
    check (char_length(instructions) <= 2000),
  -- 일정별 체크리스트 스냅샷: [{label, done}] 배열.
  checklist jsonb not null default '[]'::jsonb
    check (jsonb_typeof(checklist) = 'array'),
  -- 일정 단위 공개 선택. 기본 비공개.
  share_address boolean not null default false,
  share_access boolean not null default false,
  status text not null default 'scheduled'
    check (status in ('scheduled', 'in_progress', 'submitted', 'confirmed', 'rejected')),
  cleaner_memo text not null default ''
    check (char_length(cleaner_memo) <= 1000),
  started_at timestamptz,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  review_reason text not null default ''
    check (char_length(review_reason) <= 1000),
  -- 업무 전용 링크. 원문은 발급 때 한 번만 반환하고 해시만 남긴다.
  token_hash text unique,
  link_issued_at timestamptz,
  link_expires_at timestamptz,
  link_revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cleaning_jobs_property_status_idx
  on public.cleaning_jobs (property_id, status, scheduled_at desc);
create index if not exists cleaning_jobs_submitted_idx
  on public.cleaning_jobs (property_id, submitted_at desc)
  where status = 'submitted';

-- 청소 사진 메타데이터. 실제 파일은 비공개 버킷 cleaning-photos에 둔다.
create table if not exists public.cleaning_photos (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.cleaning_jobs (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  kind text not null check (kind in ('before', 'after')),
  storage_path text not null unique,
  file_name text not null default '',
  content_type text not null
    check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 5242880),
  uploaded_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists cleaning_photos_job_idx
  on public.cleaning_photos (job_id, kind, created_at);

-- 업무 이력(등록·링크·시작·제출·확인·반려). 반려 사유도 여기에 남는다.
create table if not exists public.cleaning_events (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.cleaning_jobs (id) on delete cascade,
  actor_type text not null check (actor_type in ('operator', 'cleaner', 'system')),
  event_type text not null check (event_type in (
    'created', 'updated', 'link_issued', 'link_revoked',
    'started', 'submitted', 'confirmed', 'rejected', 'resumed'
  )),
  message text not null default '' check (char_length(message) <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists cleaning_events_job_idx
  on public.cleaning_events (job_id, created_at);

-- 잘못된 토큰 조회 속도 제한용. 원문 IP는 저장하지 않는다(request_ip_hash 재사용).
create table if not exists public.cleaning_access_attempts (
  id uuid primary key default gen_random_uuid(),
  ip_hash text,
  success boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists cleaning_access_attempts_rate_idx
  on public.cleaning_access_attempts (ip_hash, created_at desc);

drop trigger if exists cleaning_templates_set_updated_at
  on public.cleaning_checklist_templates;
create trigger cleaning_templates_set_updated_at
  before update on public.cleaning_checklist_templates
  for each row execute function public.set_updated_at();
drop trigger if exists cleaning_jobs_set_updated_at on public.cleaning_jobs;
create trigger cleaning_jobs_set_updated_at
  before update on public.cleaning_jobs
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. 내부 헬퍼 (외부 직접 호출 금지: revoke 후 security definer RPC만 사용)
-- ---------------------------------------------------------------------------

create or replace function public.cleaning_default_checklist()
returns jsonb
language sql
immutable
set search_path = public
as $$
  select jsonb_build_array(
    jsonb_build_object('label', '침구 교체', 'done', false),
    jsonb_build_object('label', '욕실 청소·소독', 'done', false),
    jsonb_build_object('label', '주방 청소', 'done', false),
    jsonb_build_object('label', '바닥 청소', 'done', false),
    jsonb_build_object('label', '쓰레기 비우기·분리수거', 'done', false),
    jsonb_build_object('label', '소모품 보충', 'done', false),
    jsonb_build_object('label', '가전·조명 작동 확인', 'done', false),
    jsonb_build_object('label', '퇴실 전 최종 점검', 'done', false)
  );
$$;

-- 체크리스트 jsonb 검증·정규화: 1~50개, 항목 1~200자, 중복 항목 금지.
create or replace function public.cleaning_normalize_checklist(p_checklist jsonb)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  v_item jsonb;
  v_label text;
  v_result jsonb := '[]'::jsonb;
  v_seen text[] := '{}';
begin
  if p_checklist is null or jsonb_typeof(p_checklist) <> 'array' then
    raise exception '체크리스트 형식이 올바르지 않습니다.';
  end if;
  if jsonb_array_length(p_checklist) not between 1 and 50 then
    raise exception '체크리스트는 1~50개 항목으로 입력해 주세요.';
  end if;
  for v_item in select value from jsonb_array_elements(p_checklist)
  loop
    if jsonb_typeof(v_item) = 'string' then
      v_label := trim(v_item #>> '{}');
      v_item := jsonb_build_object('label', v_label, 'done', false);
    elsif jsonb_typeof(v_item) = 'object' then
      v_label := trim(coalesce(v_item ->> 'label', ''));
      v_item := jsonb_build_object(
        'label', v_label,
        'done', (v_item -> 'done') = 'true'::jsonb
      );
    else
      raise exception '체크리스트 형식이 올바르지 않습니다.';
    end if;
    if char_length(v_label) not between 1 and 200 then
      raise exception '체크리스트 항목은 1~200자로 입력해 주세요.';
    end if;
    if v_label = any (v_seen) then
      raise exception '체크리스트에 같은 항목이 중복돼 있습니다.';
    end if;
    v_seen := v_seen || v_label;
    v_result := v_result || jsonb_build_array(v_item);
  end loop;
  return v_result;
end;
$$;

-- 템플릿 항목(jsonb 문자열 배열) 검증·정규화.
create or replace function public.cleaning_normalize_items(p_items jsonb)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  v_checklist jsonb;
begin
  v_checklist := public.cleaning_normalize_checklist(p_items);
  return (
    select coalesce(jsonb_agg(item ->> 'label' order by ord), '[]'::jsonb)
    from jsonb_array_elements(v_checklist) with ordinality as t(item, ord)
  );
end;
$$;

create or replace function public.cleaning_log_event(
  p_job_id uuid,
  p_actor_type text,
  p_event_type text,
  p_message text default ''
)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.cleaning_events (job_id, actor_type, event_type, message)
  values (p_job_id, p_actor_type, p_event_type, left(coalesce(p_message, ''), 1000));
$$;

-- 운영자 소유 업무 조회(행 잠금). 본인 숙소 업무가 아니면 존재를 알리지 않는다.
create or replace function public.cleaning_owned_job(p_job_id uuid)
returns public.cleaning_jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.cleaning_jobs%rowtype;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;
  select j.* into v_job
  from public.cleaning_jobs j
  join public.properties p on p.id = j.property_id
  where j.id = p_job_id and p.owner_id = auth.uid()
  for update of j;
  if not found then
    raise exception '청소 일정을 찾을 수 없습니다.';
  end if;
  return v_job;
end;
$$;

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

create or replace function public.start_cleaning_job(p_token text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.cleaning_jobs%rowtype;
begin
  v_job := public.cleaning_assert_token_job(p_token, true);
  if v_job.status = 'in_progress' then
    return v_job.status;
  end if;
  update public.cleaning_jobs
  set status = 'in_progress',
      started_at = coalesce(started_at, now())
  where id = v_job.id;
  perform public.cleaning_log_event(
    v_job.id, 'cleaner',
    case when v_job.status = 'rejected' then 'resumed' else 'started' end,
    ''
  );
  return 'in_progress';
end;
$$;

-- 중간 저장: 체크 상태와 메모만 바꾼다. 예정/반려 상태면 진행 중으로 넘어간다.
create or replace function public.save_cleaning_progress(
  p_token text,
  p_checklist jsonb,
  p_memo text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.cleaning_jobs%rowtype;
  v_checklist jsonb;
begin
  v_job := public.cleaning_assert_token_job(p_token, true);
  if char_length(trim(coalesce(p_memo, ''))) > 1000 then
    raise exception '메모는 1000자 이하로 입력해 주세요.';
  end if;
  v_checklist := public.cleaning_assert_same_items(v_job.checklist, p_checklist);

  update public.cleaning_jobs
  set checklist = v_checklist,
      cleaner_memo = trim(coalesce(p_memo, '')),
      status = 'in_progress',
      started_at = coalesce(started_at, now())
  where id = v_job.id;

  if v_job.status in ('scheduled', 'rejected') then
    perform public.cleaning_log_event(
      v_job.id, 'cleaner',
      case when v_job.status = 'rejected' then 'resumed' else 'started' end,
      ''
    );
  end if;
  return true;
end;
$$;

-- 완료 제출: 체크리스트 전부 완료가 조건이다. 제출 뒤에는 반려 전까지 수정 불가.
create or replace function public.submit_cleaning_job(
  p_token text,
  p_checklist jsonb,
  p_memo text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.cleaning_jobs%rowtype;
  v_checklist jsonb;
begin
  v_job := public.cleaning_assert_token_job(p_token, true);
  if char_length(trim(coalesce(p_memo, ''))) > 1000 then
    raise exception '메모는 1000자 이하로 입력해 주세요.';
  end if;
  v_checklist := public.cleaning_assert_same_items(v_job.checklist, p_checklist);
  if exists (
    select 1 from jsonb_array_elements(v_checklist) as item
    where coalesce((item ->> 'done')::boolean, false) = false
  ) then
    raise exception '체크리스트를 모두 완료한 뒤 제출해 주세요.';
  end if;

  update public.cleaning_jobs
  set checklist = v_checklist,
      cleaner_memo = trim(coalesce(p_memo, '')),
      status = 'submitted',
      started_at = coalesce(started_at, now()),
      submitted_at = now(),
      reviewed_at = null,
      review_reason = ''
  where id = v_job.id;

  perform public.cleaning_log_event(v_job.id, 'cleaner', 'submitted', '');
  return true;
end;
$$;

-- 사진 업로드 자리 발급: 토큰이 유효하고 수정 가능한 상태일 때만 경로를 만든다.
-- Storage 업로드 정책은 이 경로가 존재할 때만 anon 업로드를 허용한다.
create or replace function public.create_cleaning_photo(
  p_token text,
  p_kind text,
  p_file_name text,
  p_content_type text,
  p_size_bytes integer
)
returns table (photo_id uuid, storage_path text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.cleaning_jobs%rowtype;
  v_photo public.cleaning_photos%rowtype;
  v_ext text;
begin
  if p_kind not in ('before', 'after') then
    raise exception '사진 구분이 올바르지 않습니다.';
  end if;
  if p_content_type not in ('image/jpeg', 'image/png', 'image/webp') then
    raise exception '사진은 JPEG, PNG, WebP만 올릴 수 있습니다.';
  end if;
  if p_size_bytes is null or p_size_bytes <= 0 or p_size_bytes > 5242880 then
    raise exception '사진은 장당 5MB 이하만 올릴 수 있습니다.';
  end if;

  v_job := public.cleaning_assert_token_job(p_token, true);

  -- 업로드하다 만 자리(1시간 지난 미완료)는 정리해 장수 제한을 막지 않게 한다.
  delete from public.cleaning_photos
  where job_id = v_job.id
    and uploaded_at is null
    and created_at < now() - interval '1 hour';

  if (
    select count(*) from public.cleaning_photos
    where job_id = v_job.id and kind = p_kind
  ) >= 10 then
    raise exception '사진은 전/후 각각 최대 10장까지 올릴 수 있습니다.';
  end if;

  v_ext := case p_content_type
    when 'image/jpeg' then 'jpg'
    when 'image/png' then 'png'
    else 'webp'
  end;
  insert into public.cleaning_photos
    (job_id, property_id, kind, storage_path, file_name, content_type, size_bytes)
  values
    (v_job.id, v_job.property_id, p_kind,
     'cleaning/' || v_job.id::text || '/' || gen_random_uuid()::text || '.' || v_ext,
     left(coalesce(p_file_name, ''), 200), p_content_type, p_size_bytes)
  returning * into v_photo;

  return query select v_photo.id, v_photo.storage_path;
end;
$$;

create or replace function public.confirm_cleaning_photo(
  p_token text,
  p_photo_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.cleaning_jobs%rowtype;
  v_count integer;
begin
  v_job := public.cleaning_assert_token_job(p_token, true);
  update public.cleaning_photos
  set uploaded_at = coalesce(uploaded_at, now())
  where id = p_photo_id and job_id = v_job.id;
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

-- 잘못 올린 사진 제거(제출 전만). 메타데이터를 지우면 운영자 서명 URL 조회와
-- 담당자 목록에서 사라진다. 버킷 객체는 정책상 누구도 열 수 없게 된다.
create or replace function public.delete_cleaning_photo(
  p_token text,
  p_photo_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.cleaning_jobs%rowtype;
  v_count integer;
begin
  v_job := public.cleaning_assert_token_job(p_token, true);
  delete from public.cleaning_photos
  where id = p_photo_id and job_id = v_job.id;
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. RLS·권한
--    운영자는 본인 숙소 데이터만 조회, 쓰기는 RPC로만.
--    담당자 연락처 보호를 위해 관리자(마스터) 조회 정책은 두지 않는다.
-- ---------------------------------------------------------------------------
alter table public.cleaning_checklist_templates enable row level security;
alter table public.cleaning_jobs enable row level security;
alter table public.cleaning_photos enable row level security;
alter table public.cleaning_events enable row level security;
alter table public.cleaning_access_attempts enable row level security;

drop policy if exists cleaning_templates_select_owner
  on public.cleaning_checklist_templates;
create policy cleaning_templates_select_owner
  on public.cleaning_checklist_templates for select
  to authenticated
  using (exists (
    select 1 from public.properties p
    where p.id = property_id and p.owner_id = auth.uid()
  ));

drop policy if exists cleaning_jobs_select_owner on public.cleaning_jobs;
create policy cleaning_jobs_select_owner
  on public.cleaning_jobs for select
  to authenticated
  using (exists (
    select 1 from public.properties p
    where p.id = property_id and p.owner_id = auth.uid()
  ));

drop policy if exists cleaning_photos_select_owner on public.cleaning_photos;
create policy cleaning_photos_select_owner
  on public.cleaning_photos for select
  to authenticated
  using (exists (
    select 1 from public.properties p
    where p.id = property_id and p.owner_id = auth.uid()
  ));

drop policy if exists cleaning_events_select_owner on public.cleaning_events;
create policy cleaning_events_select_owner
  on public.cleaning_events for select
  to authenticated
  using (exists (
    select 1
    from public.cleaning_jobs j
    join public.properties p on p.id = j.property_id
    where j.id = job_id and p.owner_id = auth.uid()
  ));

-- cleaning_access_attempts는 정책 없이 definer 함수만 접근한다.

-- token_hash는 운영자에게도 주지 않는다(컬럼 단위 grant).
revoke all on public.cleaning_checklist_templates from public, anon, authenticated;
revoke all on public.cleaning_jobs from public, anon, authenticated;
revoke all on public.cleaning_photos from public, anon, authenticated;
revoke all on public.cleaning_events from public, anon, authenticated;
revoke all on public.cleaning_access_attempts from public, anon, authenticated;

grant select (property_id, items, created_at, updated_at)
  on public.cleaning_checklist_templates to authenticated;
grant select (
  id, property_id, scheduled_at, assignee_name, assignee_contact,
  instructions, checklist, share_address, share_access, status,
  cleaner_memo, started_at, submitted_at, reviewed_at, review_reason,
  link_issued_at, link_expires_at, link_revoked_at, created_at, updated_at
) on public.cleaning_jobs to authenticated;
grant select (
  id, job_id, property_id, kind, storage_path, file_name,
  content_type, size_bytes, uploaded_at, created_at
) on public.cleaning_photos to authenticated;
grant select (id, job_id, actor_type, event_type, message, created_at)
  on public.cleaning_events to authenticated;

revoke execute on function public.save_cleaning_template(uuid, jsonb) from public, anon;
revoke execute on function public.create_cleaning_job(uuid, timestamptz, text, text, text, jsonb, boolean, boolean) from public, anon;
revoke execute on function public.update_cleaning_job(uuid, timestamptz, text, text, text, boolean, boolean) from public, anon;
revoke execute on function public.issue_cleaning_link(uuid, timestamptz) from public, anon;
revoke execute on function public.revoke_cleaning_link(uuid) from public, anon;
revoke execute on function public.review_cleaning_job(uuid, text, text) from public, anon;
grant execute on function public.save_cleaning_template(uuid, jsonb) to authenticated;
grant execute on function public.create_cleaning_job(uuid, timestamptz, text, text, text, jsonb, boolean, boolean) to authenticated;
grant execute on function public.update_cleaning_job(uuid, timestamptz, text, text, text, boolean, boolean) to authenticated;
grant execute on function public.issue_cleaning_link(uuid, timestamptz) to authenticated;
grant execute on function public.revoke_cleaning_link(uuid) to authenticated;
grant execute on function public.review_cleaning_job(uuid, text, text) to authenticated;

revoke execute on function public.get_cleaning_job(text) from public;
revoke execute on function public.start_cleaning_job(text) from public;
revoke execute on function public.save_cleaning_progress(text, jsonb, text) from public;
revoke execute on function public.submit_cleaning_job(text, jsonb, text) from public;
revoke execute on function public.create_cleaning_photo(text, text, text, text, integer) from public;
revoke execute on function public.confirm_cleaning_photo(text, uuid) from public;
revoke execute on function public.delete_cleaning_photo(text, uuid) from public;
grant execute on function public.get_cleaning_job(text) to anon, authenticated;
grant execute on function public.start_cleaning_job(text) to anon, authenticated;
grant execute on function public.save_cleaning_progress(text, jsonb, text) to anon, authenticated;
grant execute on function public.submit_cleaning_job(text, jsonb, text) to anon, authenticated;
grant execute on function public.create_cleaning_photo(text, text, text, text, integer) to anon, authenticated;
grant execute on function public.confirm_cleaning_photo(text, uuid) to anon, authenticated;
grant execute on function public.delete_cleaning_photo(text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. 비공개 사진 버킷 + 정책 (테이블 직접 참조 금지, 헬퍼만 호출)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'cleaning-photos',
  'cleaning-photos',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

-- 업로드 판정: 발급된 경로이고, 아직 업로드되지 않았고, 업무가 수정 가능한
-- 상태이며 링크가 유효할 때만 true. 반환값은 boolean 하나뿐이다.
create or replace function public.is_cleaning_photo_upload_path(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.cleaning_photos ph
    join public.cleaning_jobs j on j.id = ph.job_id
    join public.properties p on p.id = j.property_id
    where ph.storage_path = p_name
      and ph.uploaded_at is null
      and j.status in ('scheduled', 'in_progress', 'rejected')
      and j.link_revoked_at is null
      and (j.link_expires_at is null or j.link_expires_at > now())
      and not public.is_operator_suspended(p.owner_id)
  );
$$;

revoke execute on function public.is_cleaning_photo_upload_path(text) from public;
grant execute on function public.is_cleaning_photo_upload_path(text)
  to anon, authenticated;

-- 조회(서명 URL) 판정: 숙소 운영자 본인만. 관리자도 열 수 없다.
create or replace function public.can_view_cleaning_photo(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.cleaning_photos ph
    join public.properties p on p.id = ph.property_id
    where ph.storage_path = p_name
      and ph.uploaded_at is not null
      and p.owner_id = auth.uid()
  );
$$;

revoke execute on function public.can_view_cleaning_photo(text) from public;
grant execute on function public.can_view_cleaning_photo(text) to authenticated;

drop policy if exists cleaning_photos_anon_upload_issued_path on storage.objects;
create policy cleaning_photos_anon_upload_issued_path
  on storage.objects for insert
  to anon, authenticated
  with check (
    bucket_id = 'cleaning-photos'
    and public.is_cleaning_photo_upload_path(name)
  );

drop policy if exists cleaning_photos_select_owner on storage.objects;
create policy cleaning_photos_select_owner
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'cleaning-photos'
    and public.can_view_cleaning_photo(name)
  );

-- ---------------------------------------------------------------------------
-- 7. 회원 탈퇴 시 청소 사진 경로도 함께 돌려준다(20261218000000 본문 + 청소).
--    Edge Function(delete-account)이 cleaning_storage_paths를
--    cleaning-photos 버킷에서 지운다.
-- ---------------------------------------------------------------------------
create or replace function public.prepare_account_deletion(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_paths jsonb;
  v_guide_paths jsonb;
  v_cleaning_paths jsonb;
  v_property_count integer;
begin
  select role into v_role from public.profiles where id = p_user_id;
  if v_role is null then
    raise exception '계정을 찾을 수 없습니다.';
  end if;
  if v_role = 'master' then
    raise exception '마스터 계정은 탈퇴할 수 없습니다. 권한을 넘긴 뒤 서버에서 처리해 주세요.';
  end if;
  if exists (select 1 from public.audit_logs where actor_id = p_user_id) then
    raise exception '감사 로그 작성 이력이 있는 계정은 탈퇴할 수 없습니다. 운영자에게 문의해 주세요.';
  end if;

  update public.properties
  set published = false, is_active = false
  where owner_id = p_user_id;

  select count(*) into v_property_count
  from public.properties where owner_id = p_user_id;

  select coalesce(jsonb_agg(a.storage_path), '[]'::jsonb) into v_paths
  from public.attachments a
  join public.properties p on p.id = a.property_id
  where p.owner_id = p_user_id;

  select coalesce(jsonb_agg(path), '[]'::jsonb) into v_guide_paths
  from (
    select c.image_storage_path as path
    from public.content_items c
    join public.properties p on p.id = c.property_id
    where p.owner_id = p_user_id
      and c.image_storage_path <> ''
    union all
    select cover_path as path
    from public.properties p
    cross join lateral unnest(p.cover_image_storage_paths) as cover_path
    where p.owner_id = p_user_id
      and cover_path <> ''
  ) guide_paths;

  select coalesce(jsonb_agg(ph.storage_path), '[]'::jsonb) into v_cleaning_paths
  from public.cleaning_photos ph
  join public.properties p on p.id = ph.property_id
  where p.owner_id = p_user_id;

  return jsonb_build_object(
    'storage_paths', v_paths,
    'guide_storage_paths', v_guide_paths,
    'cleaning_storage_paths', v_cleaning_paths,
    'property_count', v_property_count
  );
end;
$$;

revoke execute on function public.prepare_account_deletion(uuid)
  from public, anon, authenticated;
grant execute on function public.prepare_account_deletion(uuid) to service_role;

commit;
