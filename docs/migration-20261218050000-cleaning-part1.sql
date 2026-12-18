-- 20261218050000_cleaning.sql 분할 실행 1/5: 테이블·트리거·내부 헬퍼(앞부분)
-- 원본: supabase/migrations/20261218050000_cleaning.sql (1221줄, 브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part2 → part3 → part4 → part5. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part5까지 끝나기 전에는 앱을 배포하지 않는다(권한 grant가 part5에 있다).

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


-- 중간 상태 보안: RLS·권한을 먼저 잠근다(part5에서 정책·grant 완성).
alter table public.cleaning_checklist_templates enable row level security;
alter table public.cleaning_jobs enable row level security;
alter table public.cleaning_photos enable row level security;
alter table public.cleaning_events enable row level security;
alter table public.cleaning_access_attempts enable row level security;
revoke all on public.cleaning_checklist_templates from public, anon, authenticated;
revoke all on public.cleaning_jobs from public, anon, authenticated;
revoke all on public.cleaning_photos from public, anon, authenticated;
revoke all on public.cleaning_events from public, anon, authenticated;
revoke all on public.cleaning_access_attempts from public, anon, authenticated;
revoke execute on function public.cleaning_default_checklist() from public, anon, authenticated;
revoke execute on function public.cleaning_normalize_checklist(jsonb) from public, anon, authenticated;
revoke execute on function public.cleaning_normalize_items(jsonb) from public, anon, authenticated;
revoke execute on function public.cleaning_log_event(uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public.cleaning_owned_job(uuid) from public, anon, authenticated;

commit;
