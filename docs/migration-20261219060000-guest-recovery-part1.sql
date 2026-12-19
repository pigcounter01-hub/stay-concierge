-- 20261219060000_guest_recovery_rate_limit.sql 분할 실행 1/5
-- 원본: supabase/migrations/20261219060000_guest_recovery_rate_limit.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part5. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part5까지 끝나기 전에는 앱을 배포하지 않는다. 권한은 함수·테이블마다 같은 조각에서 적용된다.

begin;
-- ---------------------------------------------------------------------------
-- 1. guest_requests 새 컬럼·인덱스
--    receipt_code: 게스트에게만 알려주는 접수번호(운영자 조회에서 제외).
--    client_key_hash/body_hash: 속도 제한용 해시(원문 저장 안 함).
-- ---------------------------------------------------------------------------
alter table public.guest_requests
  add column if not exists receipt_code text,
  add column if not exists client_key_hash text,
  add column if not exists body_hash text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'guest_requests_receipt_code_format'
      and conrelid = 'public.guest_requests'::regclass
  ) then
    alter table public.guest_requests
      add constraint guest_requests_receipt_code_format
      check (receipt_code is null
        or receipt_code ~ '^[0-9A-HJKMNP-TV-Z]{10}$');
  end if;
end $$;

create unique index if not exists guest_requests_receipt_code_idx
  on public.guest_requests (receipt_code)
  where receipt_code is not null;
create index if not exists guest_requests_client_rate_idx
  on public.guest_requests (property_id, client_key_hash, created_at desc)
  where client_key_hash is not null;
create index if not exists guest_requests_body_rate_idx
  on public.guest_requests (property_id, body_hash, created_at desc)
  where body_hash is not null;

-- 운영자(authenticated) 직접 조회는 표시용 컬럼만 허용한다. 접수번호·
-- 토큰 해시·IP 해시·기기/본문 해시·멱등 키는 컬럼 권한 자체를 주지 않는다.
revoke select on public.guest_requests from authenticated;
grant select (id, property_id, type, body, status, expires_at, revoked_at,
              created_at, updated_at)
  on public.guest_requests to authenticated;
revoke all on public.guest_requests from anon;

-- ---------------------------------------------------------------------------
-- 2. PIN 해시·재발급 시도 테이블 (RPC만 접근, 정책 없음 = 전부 차단)
-- ---------------------------------------------------------------------------
create table if not exists public.guest_request_recovery (
  request_id uuid primary key
    references public.guest_requests (id) on delete cascade,
  pin_hash text not null,
  reissue_count integer not null default 0 check (reissue_count >= 0),
  last_reissued_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.guest_recovery_attempts (
  id uuid primary key default gen_random_uuid(),
  property_id uuid references public.properties (id) on delete cascade,
  -- 접수번호 원문은 남기지 않고 해시로만 센다(추측 시도 기록 포함).
  receipt_code_hash text not null,
  ip_hash text,
  outcome text not null check (outcome in ('success', 'failure', 'blocked')),
  created_at timestamptz not null default now()
);
create index if not exists guest_recovery_attempts_receipt_idx
  on public.guest_recovery_attempts (receipt_code_hash, created_at desc);
create index if not exists guest_recovery_attempts_ip_idx
  on public.guest_recovery_attempts (property_id, ip_hash, created_at desc)
  where ip_hash is not null;
create index if not exists guest_recovery_attempts_created_idx
  on public.guest_recovery_attempts (created_at);

alter table public.guest_request_recovery enable row level security;
alter table public.guest_recovery_attempts enable row level security;
revoke all on public.guest_request_recovery
  from public, anon, authenticated;
revoke all on public.guest_recovery_attempts
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. 내부 헬퍼 (앱 역할 실행 금지, security definer RPC 안에서만 호출)
-- ---------------------------------------------------------------------------

-- IP를 알 수 없으면 null. 공유 IP 버킷에서 'unknown'끼리 묶지 않기 위함이다.
create or replace function public.request_ip_hash_or_null()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when v_ip is null or v_ip = '' or lower(v_ip) = 'unknown' then null
    else encode(extensions.digest(v_ip, 'sha256'), 'hex')
  end
  from (
    select nullif(trim(split_part(
      coalesce(
        nullif(current_setting('request.headers', true), '')::json
          ->> 'x-forwarded-for',
        ''
      ),
      ',', 1
    )), '') as v_ip
  ) s;
$$;

-- 단순 PIN 판정. 앱(src/lib/guestRecovery.ts)과 같은 규칙을 유지한다.
create or replace function public.is_weak_recovery_pin(p_pin text)
returns boolean
language plpgsql
immutable
as $$
declare
  d integer[] := array[]::integer[];
  i integer;
  v_period integer;
  v_asc boolean := true;
  v_desc boolean := true;
  v_repeated boolean;
begin
  if coalesce(p_pin, '') !~ '^[0-9]{6}$' then
    return true;
  end if;
  if p_pin in ('123456', '654321', '111111', '000000', '123123', '121212',
               '112233', '123321', '111222', '123000', '100000', '999999') then
    return true;
  end if;
  if reverse(p_pin) = p_pin then
    return true;
  end if;
  for i in 1..6 loop
    d := d || substr(p_pin, i, 1)::integer;
  end loop;
  for i in 2..6 loop
    if d[i] <> (d[i - 1] + 1) % 10 then v_asc := false; end if;
    if d[i] <> (d[i - 1] + 9) % 10 then v_desc := false; end if;
  end loop;
  if v_asc or v_desc then
    return true;
  end if;
  for v_period in 1..3 loop
    v_repeated := true;
    for i in 1..6 loop
      if substr(p_pin, i, 1)
          <> substr(p_pin, ((i - 1) % v_period) + 1, 1) then
        v_repeated := false;
      end if;
    end loop;
    if v_repeated then
      return true;
    end if;
  end loop;
  return false;
end;
$$;

-- 접수번호 입력 정규화: 대문자화, 구분자 제거, 헷갈리는 글자 치환.
create or replace function public.normalize_receipt_code(p_code text)
returns text
language sql
immutable
as $$
  select translate(
    regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g'),
    'OILU', '011V'
  );
$$;

-- 접수번호 생성: Crockford base32(I·L·O·U 제외) 10자 = 50비트.
create or replace function public.generate_receipt_code()
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  v_bytes bytea := extensions.gen_random_bytes(10);
  v_code text := '';
  i integer;
begin
  for i in 0..9 loop
    v_code := v_code || substr(v_alphabet, get_byte(v_bytes, i) % 32 + 1, 1);
  end loop;
  return v_code;
end;
$$;

create or replace function public.record_recovery_attempt(
  p_property_id uuid,
  p_receipt_code_hash text,
  p_ip_hash text,
  p_outcome text
)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.guest_recovery_attempts
    (property_id, receipt_code_hash, ip_hash, outcome)
  values (p_property_id, p_receipt_code_hash, p_ip_hash, p_outcome);
$$;

revoke execute on function public.request_ip_hash_or_null()
  from public, anon, authenticated;
revoke execute on function public.is_weak_recovery_pin(text)
  from public, anon, authenticated;
revoke execute on function public.normalize_receipt_code(text)
  from public, anon, authenticated;
revoke execute on function public.generate_receipt_code()
  from public, anon, authenticated;
revoke execute on function public.record_recovery_attempt(uuid, text, text, text)
  from public, anon, authenticated;

commit;
