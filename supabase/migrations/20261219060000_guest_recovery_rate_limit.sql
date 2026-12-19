-- Stay Concierge 게스트 본인 재발급(접수번호+PIN) + 공유 IP 속도 제한 완화
-- 적용 순서: 20261219050000_edge_case_fixes.sql까지 적용된 DB에 적용한 뒤
--   앱을 배포한다. 앱이 submit_guest_request_v2·reissue_guest_request_token을
--   호출하므로 마이그레이션 전 배포하면 도움 요청 접수가 실패한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- 재실행 안전: add column/index/table if not exists, create or replace,
--   revoke/grant 반복 가능. 전체를 한 트랜잭션으로 묶어 부분 적용을 막는다.
-- docs 분할본은 part 순서대로 실행하며 각 조각이 독립 트랜잭션이다.
--   권한(revoke/grant)은 함수·테이블마다 같은 조각에서 바로 적용하므로,
--   중간 조각까지만 실행돼도 새 RPC·테이블이 공개 상태로 남지 않는다.
--
-- 설계:
-- - 제출 시 게스트가 6자리 PIN을 정하고, 서버가 접수번호(base32 10자)를
--   발급한다. 확인 링크를 잃으면 접수번호+PIN으로 본인이 재발급받는다.
-- - PIN 해시(bcrypt)는 별도 테이블 guest_request_recovery에만 두고
--   RLS+권한 회수로 RPC(security definer)만 접근한다. 운영자 조회·
--   내 데이터 내보내기(export_my_data) 어디에도 나오지 않는다.
-- - 속도 제한은 기기 키·IP·숙소 전체·동일 본문 버킷으로 나눠, 숙소
--   와이파이 같은 공유 IP에서 여러 게스트가 막히지 않게 한다.
-- - 구 submit_guest_request는 구버전 앱 호환을 위해 유지한다. 새 앱
--   배포가 끝나면 별도 마이그레이션으로 구 RPC 실행 권한을 회수한다.

begin;

-- === PART 1 ===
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

-- === PART 2 ===
-- ---------------------------------------------------------------------------
-- 4. 도움 요청 접수 v2: PIN 필수, 접수번호 발급, 버킷별 속도 제한
--    - 기기 키(숙소+client_key) 시간당 5건
--    - IP(숙소+IP) 시간당 20건. IP를 모르면 이 버킷은 건너뛴다.
--    - 숙소 전체 시간당 clamp(30, max_guests*6, 120)건
--    - 동일 본문(숙소+body_hash) 시간당 3건
--    숙소 단위 advisory lock으로 동시 제출에도 개수가 정확하다.
--    멱등 중복이면 토큰 없이 접수번호만 다시 돌려준다(응답 유실 복구).
-- ---------------------------------------------------------------------------
create or replace function public.submit_guest_request_v2(
  p_slug text,
  p_type text,
  p_body text,
  p_idempotency_key text,
  p_pin text,
  p_client_key text
)
returns table (
  request_id uuid,
  token text,
  expires_at timestamptz,
  already_exists boolean,
  receipt_code text
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_property_id uuid;
  v_max_guests integer;
  v_ip_hash text := public.request_ip_hash_or_null();
  v_client_key_hash text;
  v_body_hash text;
  v_property_limit integer;
  v_token text;
  v_receipt_code text;
  v_request public.guest_requests%rowtype;
  v_inserted boolean;
  v_constraint text;
  v_attempt integer;
begin
  if p_type not in ('생활용품', '청결', '시설', '기타') then
    raise exception '요청 유형이 올바르지 않습니다.';
  end if;
  if char_length(trim(coalesce(p_body, ''))) not between 1 and 1000 then
    raise exception '요청 내용은 1~1000자로 입력해 주세요.';
  end if;
  if char_length(coalesce(p_idempotency_key, '')) not between 8 and 128 then
    raise exception '중복 제출 방지 키가 올바르지 않습니다.';
  end if;
  if coalesce(p_pin, '') !~ '^[0-9]{6}$' then
    raise exception '재발급 PIN은 숫자 6자리로 정해 주세요.';
  end if;
  if public.is_weak_recovery_pin(p_pin) then
    raise exception '너무 쉬운 PIN이에요. 연속·반복 숫자는 피해 주세요.';
  end if;
  if coalesce(p_client_key, '') !~ '^[A-Za-z0-9_-]{16,128}$' then
    raise exception '기기 키가 올바르지 않습니다.';
  end if;

  select id, max_guests into v_property_id, v_max_guests
  from public.properties
  where public_slug = p_slug and published = true and is_active = true;
  if v_property_id is null then
    raise exception '안내가 발행되지 않은 숙소입니다.';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('guest_request_submit:' || v_property_id::text, 0)
  );

  -- 중복 제출: 새 요청을 만들지 않고 접수번호만 다시 알려준다.
  -- 토큰은 재발급하지 않으며, 링크를 잃었으면 접수번호+PIN으로 재발급한다.
  select * into v_request
  from public.guest_requests
  where property_id = v_property_id and idempotency_key = p_idempotency_key;
  if found then
    return query select v_request.id, null::text, v_request.expires_at,
                        true, v_request.receipt_code;
    return;
  end if;

  v_client_key_hash :=
    encode(extensions.digest(p_client_key, 'sha256'), 'hex');
  v_body_hash := encode(extensions.digest(
    regexp_replace(lower(trim(p_body)), '\s+', ' ', 'g'), 'sha256'
  ), 'hex');
  v_property_limit :=
    least(120, greatest(30, coalesce(v_max_guests, 0) * 6));

  if (
    select count(*) from public.guest_requests
    where property_id = v_property_id
      and client_key_hash = v_client_key_hash
      and created_at > now() - interval '1 hour'
  ) >= 5 then
    raise exception '요청이 너무 많습니다. 잠시 뒤 다시 시도하거나 운영자에게 직접 연락해 주세요.';
  end if;
  if v_ip_hash is not null and (
    select count(*) from public.guest_requests
    where property_id = v_property_id
      and ip_hash = v_ip_hash
      and created_at > now() - interval '1 hour'
  ) >= 20 then
    raise exception '요청이 너무 많습니다. 잠시 뒤 다시 시도하거나 운영자에게 직접 연락해 주세요.';
  end if;
  if (
    select count(*) from public.guest_requests
    where property_id = v_property_id
      and created_at > now() - interval '1 hour'
  ) >= v_property_limit then
    raise exception '요청이 너무 많습니다. 잠시 뒤 다시 시도하거나 운영자에게 직접 연락해 주세요.';
  end if;
  if (
    select count(*) from public.guest_requests
    where property_id = v_property_id
      and body_hash = v_body_hash
      and created_at > now() - interval '1 hour'
  ) >= 3 then
    raise exception '요청이 너무 많습니다. 잠시 뒤 다시 시도하거나 운영자에게 직접 연락해 주세요.';
  end if;

  -- 접수번호·토큰 충돌은 다시 뽑아 재시도하고, 멱등 키 충돌(구 RPC와의
  -- 동시 제출)은 기존 요청을 중복으로 돌려준다.
  v_inserted := false;
  for v_attempt in 1..5 loop
    v_token := encode(extensions.gen_random_bytes(32), 'hex');
    v_receipt_code := public.generate_receipt_code();
    begin
      insert into public.guest_requests
        (property_id, type, body, token_hash, idempotency_key, ip_hash,
         receipt_code, client_key_hash, body_hash)
      values
        (v_property_id, p_type, trim(p_body),
         encode(extensions.digest(v_token, 'sha256'), 'hex'),
         p_idempotency_key, v_ip_hash,
         v_receipt_code, v_client_key_hash, v_body_hash)
      returning * into v_request;
      v_inserted := true;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'guest_requests_idempotency_idx' then
        select * into v_request
        from public.guest_requests
        where property_id = v_property_id
          and idempotency_key = p_idempotency_key;
        return query select v_request.id, null::text, v_request.expires_at,
                            true, v_request.receipt_code;
        return;
      elsif v_constraint not in ('guest_requests_receipt_code_idx',
                                 'guest_requests_token_hash_key') then
        raise;
      end if;
    end;
    exit when v_inserted;
  end loop;
  if not v_inserted then
    raise exception '요청 접수에 실패했어요. 잠시 뒤 다시 시도해 주세요.';
  end if;

  insert into public.guest_request_recovery (request_id, pin_hash)
  values (v_request.id,
          extensions.crypt(p_pin, extensions.gen_salt('bf', 10)));

  insert into public.request_events (request_id, actor_type, status, message)
  values (v_request.id, 'guest', 'received', '');
  insert into public.notification_logs (request_id, event_type, channel, status)
  values (v_request.id, 'new_request', 'email', 'pending')
  on conflict (request_id, event_type, channel) do nothing;

  return query select v_request.id, v_token, v_request.expires_at,
                      false, v_request.receipt_code;
end;
$$;

revoke execute on function public.submit_guest_request_v2(
  text, text, text, text, text, text) from public;
grant execute on function public.submit_guest_request_v2(
  text, text, text, text, text, text) to anon, authenticated;

-- === PART 3 ===
-- ---------------------------------------------------------------------------
-- 5. 게스트 본인 재발급: 접수번호+PIN 확인 후 새 확인 링크 토큰 발급
--    - 실패 사유는 구분하지 않는다. 토큰 null 반환이 단일 오류 신호이며,
--      앱이 하나의 안내 문구로 보여준다. 예외를 던지면 시도 기록까지
--      롤백되므로 실패도 정상 반환으로 처리한다.
--    - 폐기된 요청은 재발급 불가. 만료 후 7일까지 유예하고, 새 만료는
--      least(now+30일, 접수+90일)로 제한한다. 옛 토큰은 즉시 무효다.
--    - 실패 제한: 접수번호당 시간당 5회 실패 시 쿨다운(차단된 시도는
--      실패로 세지 않아 공격자가 쿨다운을 연장할 수 없다),
--      숙소+IP 시간당 실패·차단 10회, 성공은 접수번호당 하루 3회.
-- ---------------------------------------------------------------------------
create or replace function public.reissue_guest_request_token(
  p_slug text,
  p_receipt_code text,
  p_pin text
)
returns table (token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_property_id uuid;
  v_receipt_code text := public.normalize_receipt_code(p_receipt_code);
  v_receipt_hash text;
  v_ip_hash text := public.request_ip_hash_or_null();
  v_request public.guest_requests%rowtype;
  v_pin_hash text;
  v_new_expiry timestamptz;
  v_token text;
  v_failures bigint;
  v_ip_attempts bigint;
  v_successes bigint;
  v_verified boolean := false;
begin
  v_receipt_hash :=
    encode(extensions.digest(v_receipt_code, 'sha256'), 'hex');

  -- 안내가 내려간 숙소라도 기존 요청 재발급은 막지 않는다(토큰 조회와 동일).
  select id into v_property_id
  from public.properties
  where public_slug = p_slug;

  perform pg_advisory_xact_lock(hashtextextended(
    'guest_recovery:' || coalesce(v_property_id::text, v_receipt_hash), 0
  ));

  select count(*) into v_failures
  from public.guest_recovery_attempts
  where receipt_code_hash = v_receipt_hash
    and outcome = 'failure'
    and created_at > now() - interval '1 hour';
  if v_ip_hash is not null then
    select count(*) into v_ip_attempts
    from public.guest_recovery_attempts
    where property_id is not distinct from v_property_id
      and ip_hash = v_ip_hash
      and outcome in ('failure', 'blocked')
      and created_at > now() - interval '1 hour';
  else
    v_ip_attempts := 0;
  end if;
  if v_failures >= 5 or v_ip_attempts >= 10 then
    perform public.record_recovery_attempt(
      v_property_id, v_receipt_hash, v_ip_hash, 'blocked');
    return query select null::text, null::timestamptz;
    return;
  end if;

  if v_property_id is not null
      and v_receipt_code ~ '^[0-9A-HJKMNP-TV-Z]{10}$' then
    select * into v_request
    from public.guest_requests
    where property_id = v_property_id
      and receipt_code = v_receipt_code
    for update;
    if found then
      select pin_hash into v_pin_hash
      from public.guest_request_recovery
      where request_id = v_request.id;
    end if;
  end if;

  if v_pin_hash is not null and coalesce(p_pin, '') ~ '^[0-9]{6}$' then
    v_new_expiry := least(now() + interval '30 days',
                          v_request.created_at + interval '90 days');
    v_verified :=
      extensions.crypt(p_pin, v_pin_hash) = v_pin_hash
      and v_request.revoked_at is null
      and v_request.expires_at >= now() - interval '7 days'
      and v_new_expiry > now();
  else
    -- 없는 접수번호·구버전 요청도 bcrypt 시간을 써서 존재 여부를
    -- 응답 시간으로 구분할 수 없게 한다.
    perform extensions.crypt(
      case when coalesce(p_pin, '') ~ '^[0-9]{6}$' then p_pin
           else '000000' end,
      extensions.gen_salt('bf', 10)
    );
  end if;

  if not v_verified then
    perform public.record_recovery_attempt(
      v_property_id, v_receipt_hash, v_ip_hash, 'failure');
    return query select null::text, null::timestamptz;
    return;
  end if;

  select count(*) into v_successes
  from public.guest_recovery_attempts
  where receipt_code_hash = v_receipt_hash
    and outcome = 'success'
    and created_at > now() - interval '1 day';
  if v_successes >= 3 then
    perform public.record_recovery_attempt(
      v_property_id, v_receipt_hash, v_ip_hash, 'blocked');
    return query select null::text, null::timestamptz;
    return;
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  update public.guest_requests
  set token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex'),
      expires_at = v_new_expiry
  where id = v_request.id;

  update public.guest_request_recovery
  set reissue_count = reissue_count + 1,
      last_reissued_at = now(),
      updated_at = now()
  where request_id = v_request.id;

  insert into public.request_events (request_id, actor_type, status, message)
  values (v_request.id, 'guest', v_request.status,
          '본인 확인으로 확인 링크 재발급');

  perform public.record_recovery_attempt(
    v_property_id, v_receipt_hash, v_ip_hash, 'success');

  return query select v_token, v_new_expiry;
end;
$$;

revoke execute on function public.reissue_guest_request_token(text, text, text)
  from public;
grant execute on function public.reissue_guest_request_token(text, text, text)
  to anon, authenticated;

-- === PART 4 ===
-- ---------------------------------------------------------------------------
-- 6. 운영자 상태 변경 반환값에서 비밀 컬럼 제거
--    update_guest_request는 guest_requests 행 전체를 반환하므로, 접수번호·
--    해시류가 운영자에게 새지 않게 반환 직전 null로 비운다.
--    본문 로직은 20261217003000 원본과 동일하다.
-- ---------------------------------------------------------------------------
create or replace function public.update_guest_request(
  p_request_id uuid,
  p_status text,
  p_message text
)
returns public.guest_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request public.guest_requests%rowtype;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if p_status not in ('received', 'in_progress', 'completed') then
    raise exception '상태가 올바르지 않습니다.';
  end if;
  if char_length(coalesce(p_message, '')) > 1000 then
    raise exception '답변은 1000자 이하로 입력해 주세요.';
  end if;

  select r.* into v_request
  from public.guest_requests r
  join public.properties p on p.id = r.property_id
  where r.id = p_request_id and p.owner_id = auth.uid()
  for update of r;
  if not found then
    raise exception '요청을 찾을 수 없습니다.';
  end if;

  if not (
    v_request.status = p_status
    or (v_request.status = 'received' and p_status in ('in_progress', 'completed'))
    or (v_request.status = 'in_progress' and p_status = 'completed')
  ) then
    raise exception '이미 완료된 요청은 상태를 되돌릴 수 없습니다.';
  end if;

  update public.guest_requests
  set status = p_status
  where id = p_request_id
  returning * into v_request;

  insert into public.request_events (request_id, actor_type, status, message)
  values (p_request_id, 'operator', p_status, trim(coalesce(p_message, '')));

  v_request.token_hash := null;
  v_request.ip_hash := null;
  v_request.idempotency_key := null;
  v_request.receipt_code := null;
  v_request.client_key_hash := null;
  v_request.body_hash := null;
  return v_request;
end;
$$;

revoke execute on function public.update_guest_request(uuid, text, text)
  from public, anon;
grant execute on function public.update_guest_request(uuid, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 7. 내 데이터 내보내기: guest_requests 제외 목록에 receipt_code·
--    client_key_hash·body_hash·idempotency_key 추가.
--    (멱등 키를 알면 중복 제출 응답으로 접수번호를 얻을 수 있어 함께 뺀다.
--     PIN 해시는 별도 테이블이라 원래부터 포함되지 않는다.)
--    본문은 20261219050000 원본에서 위 제외 목록만 바꾼 것이다.
-- ---------------------------------------------------------------------------
create or replace function public.export_my_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if not exists (select 1 from public.profiles where id = v_uid) then
    raise exception '계정을 찾을 수 없습니다.';
  end if;
  return jsonb_build_object(
    'exported_at', now(),
    'profile', (
      select jsonb_build_object(
        'id', id, 'role', role, 'display_name', display_name,
        'terms_version', terms_version,
        'terms_agreed_at', terms_agreed_at,
        'privacy_version', privacy_version,
        'privacy_agreed_at', privacy_agreed_at,
        'suspended_at', suspended_at,
        'created_at', created_at)
      from public.profiles where id = v_uid),
    'subscription', (
      select jsonb_build_object(
        'status', status, 'expires_at', expires_at,
        'property_limit', property_limit, 'created_at', created_at)
      from public.subscriptions where owner_id = v_uid),
    'properties', coalesce((
      select jsonb_agg(
        to_jsonb(p) - 'wifi_password' - 'door_code' - 'access_guide'
          - 'cover_image_storage_path' - 'cover_image_storage_paths'
        order by p.created_at)
      from public.properties p where p.owner_id = v_uid), '[]'::jsonb),
    'content_items', coalesce((
      select jsonb_agg(to_jsonb(c) - 'image_storage_path'
               order by c.property_id, c.sort_order)
      from (
        select ci.* from public.content_items ci
        join public.properties p on p.id = ci.property_id
        where p.owner_id = v_uid
        order by ci.created_at desc limit 500
      ) c), '[]'::jsonb),
    'guest_requests', coalesce((
      select jsonb_agg(to_jsonb(r) - 'token_hash' - 'ip_hash'
               - 'receipt_code' - 'client_key_hash' - 'body_hash'
               - 'idempotency_key'
               order by r.created_at desc)
      from (
        select gr.* from public.guest_requests gr
        join public.properties p on p.id = gr.property_id
        where p.owner_id = v_uid
        order by gr.created_at desc limit 500
      ) r), '[]'::jsonb),
    'service_requests', coalesce((
      select jsonb_agg(to_jsonb(r) - 'token_hash' - 'ip_hash'
               - 'idempotency_key' order by r.created_at desc)
      from (
        select sr.* from public.service_requests sr
        join public.properties p on p.id = sr.property_id
        where p.owner_id = v_uid
        order by sr.created_at desc limit 500
      ) r), '[]'::jsonb),
    'cleaning_jobs', coalesce((
      select jsonb_agg(to_jsonb(j) - 'token_hash'
               order by j.scheduled_at desc)
      from (
        select cj.* from public.cleaning_jobs cj
        join public.properties p on p.id = cj.property_id
        where p.owner_id = v_uid
        order by cj.scheduled_at desc limit 500
      ) j), '[]'::jsonb),
    'community', jsonb_build_object(
      'help_posts', coalesce((
        select jsonb_agg(to_jsonb(h) order by h.created_at desc)
        from (
          select * from public.community_help_posts
          where author_id = v_uid
          order by created_at desc limit 500
        ) h), '[]'::jsonb),
      'market_posts', coalesce((
        select jsonb_agg(to_jsonb(m) order by m.created_at desc)
        from (
          select * from public.community_market_posts
          where author_id = v_uid
          order by created_at desc limit 500
        ) m), '[]'::jsonb),
      'help_applications', coalesce((
        select jsonb_agg(to_jsonb(a) order by a.created_at desc)
        from (
          select * from public.community_help_applications
          where applicant_id = v_uid
          order by created_at desc limit 500
        ) a), '[]'::jsonb),
      'market_inquiries', coalesce((
        select jsonb_agg(to_jsonb(i) order by i.created_at desc)
        from (
          select * from public.community_market_inquiries
          where inquirer_id = v_uid
          order by created_at desc limit 500
        ) i), '[]'::jsonb),
      'reviews_written', coalesce((
        select jsonb_agg(to_jsonb(r) order by r.created_at desc)
        from (
          select * from public.community_reviews
          where reviewer_id = v_uid
          order by created_at desc limit 500
        ) r), '[]'::jsonb),
      'reviews_received', coalesce((
        select jsonb_agg(to_jsonb(r) order by r.created_at desc)
        from (
          select * from public.community_reviews
          where reviewee_id = v_uid and visible_at <= now()
          order by created_at desc limit 500
        ) r), '[]'::jsonb),
      'reports_made', coalesce((
        select jsonb_agg(to_jsonb(r) order by r.created_at desc)
        from (
          select * from public.community_reports
          where reporter_id = v_uid
          order by created_at desc limit 500
        ) r), '[]'::jsonb),
      'noshow_reports_made', coalesce((
        select jsonb_agg(to_jsonb(n) order by n.created_at desc)
        from (
          select * from public.community_noshow_reports
          where reporter_id = v_uid
          order by created_at desc limit 500
        ) n), '[]'::jsonb),
      'noshow_received_count', (
        select count(*) from public.community_noshow_reports
        where reported_id = v_uid),
      'blocked_user_ids', coalesce((
        select jsonb_agg(blocked_id order by created_at)
        from public.community_blocks
        where blocker_id = v_uid), '[]'::jsonb)
    )
  );
end;
$$;

revoke execute on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

-- === PART 5 ===
-- ---------------------------------------------------------------------------
-- 8. 재발급 시도 기록 보존 정리: 다른 시도 기록과 같은 90일.
--    본문은 20261219010000 원본에 guest_recovery_attempts만 추가한 것이다.
--    pg_cron 작업(stay-concierge-data-retention)은 그대로 이 함수를 부른다.
-- ---------------------------------------------------------------------------
create or replace function public.purge_expired_logs()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_error bigint := 0;
  v_audit bigint := 0;
  v_notification bigint := 0;
  v_reservation_attempts bigint := 0;
  v_cleaning_attempts bigint := 0;
  v_recovery_attempts bigint := 0;
begin
  delete from public.error_logs
  where created_at < now() - interval '90 days';
  get diagnostics v_error = row_count;

  delete from public.audit_logs
  where created_at < now() - interval '365 days';
  get diagnostics v_audit = row_count;

  delete from public.notification_logs
  where status = 'sent'
    and created_at < now() - interval '90 days';
  get diagnostics v_notification = row_count;

  delete from public.reservation_guide_attempts
  where created_at < now() - interval '90 days';
  get diagnostics v_reservation_attempts = row_count;

  delete from public.cleaning_access_attempts
  where created_at < now() - interval '90 days';
  get diagnostics v_cleaning_attempts = row_count;

  delete from public.guest_recovery_attempts
  where created_at < now() - interval '90 days';
  get diagnostics v_recovery_attempts = row_count;

  return jsonb_build_object(
    'error_logs', v_error,
    'audit_logs', v_audit,
    'notification_logs_sent', v_notification,
    'reservation_guide_attempts', v_reservation_attempts,
    'cleaning_access_attempts', v_cleaning_attempts,
    'guest_recovery_attempts', v_recovery_attempts
  );
end;
$$;

comment on function public.purge_expired_logs() is
  '보존 기간이 지난 로그·시도 기록 삭제 (오류 90일, 감사 365일, 발송 완료 알림 90일, 시도 기록 90일). pg_cron 전용.';

-- 스케줄러(소유자)와 관리자 SQL만 실행한다. 앱 역할에는 권한을 주지 않는다.
revoke all on function public.purge_expired_logs() from public, anon, authenticated;

commit;
