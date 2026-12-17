-- Stay Concierge LITE 경쟁사 기능: 와이파이 QR, 주변 장소, 예약 비공개 안내,
-- 부가서비스 신청, 예약 메시지 템플릿/예약 발송, 콘텐츠 다국어 번역
-- 적용 순서: 20261217010000 적용 후 이 파일을 적용하고, 그 뒤 앱을 배포한다.
-- (앱이 아래 컬럼·테이블·RPC를 호출하므로 순서가 바뀌면 해당 화면이 실패한다)
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB에 적용 금지.
-- pgcrypto 함수는 extensions 스키마에 있으므로 extensions.로 한정한다.
--
-- 보안 원칙
-- - access_guide/door_code는 비공개다. anon 컬럼 권한을 절대 주지 않고,
--   예약 토큰 RPC(get_reservation_guide)가 공개 구간 안에서만 돌려준다.
-- - 토큰 원문은 저장하지 않고 sha256 해시만 저장한다(기존 guest_requests와 동일).
-- - 정지된 운영자(is_operator_suspended)의 숙소는 공개 조회·공개 접수·
--   예약 안내 공개에서 모두 제외한다(20261217008000 정책과 동일 기준).
-- - 외부 연동(결제 PG·SMS·자동 번역·AI 챗봇·PMS)은 이 마이그레이션 범위가
--   아니다. 연동 지점과 필요한 키는 docs/competitor-features.md 참고.

-- ---------------------------------------------------------------------------
-- 1. 숙소 와이파이·비공개 출입 정보
-- ---------------------------------------------------------------------------
alter table public.properties
  add column if not exists wifi_ssid text not null default ''
    check (char_length(wifi_ssid) <= 64),
  add column if not exists wifi_password text not null default ''
    check (char_length(wifi_password) <= 128),
  add column if not exists wifi_security text not null default 'WPA'
    check (wifi_security in ('WPA', 'WEP', 'nopass')),
  add column if not exists access_guide text not null default ''
    check (char_length(access_guide) <= 2000),
  add column if not exists door_code text not null default ''
    check (char_length(door_code) <= 100);

-- 공개 안내에 와이파이 접속 정보를 표시하기 위해 이 세 컬럼만 anon 조회를 연다.
-- 기존 패턴(20261217001000/05000)과 같은 컬럼 단위 grant다.
-- 행 접근은 기존 properties_select_published_public 정책
-- (발행·활성·미정지)이 제한한다.
grant select (wifi_ssid, wifi_password, wifi_security)
  on public.properties to anon;
-- access_guide/door_code는 anon에 주지 않는다. 실수로 부여된 적이 있어도
-- 여기서 회수해 비공개 상태를 보장한다(테이블 단위 grant가 없다는 전제).
revoke select (access_guide, door_code) on public.properties from anon;

-- ---------------------------------------------------------------------------
-- 2. 주변 장소 (맛집·편의점·교통 등)
-- ---------------------------------------------------------------------------
create table if not exists public.local_places (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  category text not null default '주변'
    check (char_length(trim(category)) between 1 and 50),
  name text not null check (char_length(trim(name)) between 1 and 100),
  description text not null default '' check (char_length(description) <= 1000),
  distance_text text not null default '' check (char_length(distance_text) <= 100),
  walk_minutes integer check (walk_minutes is null or walk_minutes between 0 and 600),
  map_query text not null default '' check (char_length(map_query) <= 200),
  sort_order integer not null default 0,
  is_visible boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists local_places_property_idx
  on public.local_places (property_id, sort_order);

-- ---------------------------------------------------------------------------
-- 3. 예약 (비공개 확인 링크의 단위)
-- ---------------------------------------------------------------------------
create table if not exists public.reservations (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  guest_label text not null check (char_length(trim(guest_label)) between 1 and 200),
  checkin_at timestamptz not null,
  checkout_at timestamptz not null,
  token_hash text not null unique,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (checkout_at > checkin_at)
);
create index if not exists reservations_property_idx
  on public.reservations (property_id, checkin_at desc);

-- 예약 안내 조회 시도 로그: 같은 slug+IP 해시의 실패 시도 속도 제한용.
-- 원문 IP는 저장하지 않는다(기존 request_ip_hash 재사용).
create table if not exists public.reservation_guide_attempts (
  id uuid primary key default gen_random_uuid(),
  property_id uuid references public.properties (id) on delete cascade,
  slug text not null,
  ip_hash text,
  success boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists reservation_guide_attempts_rate_idx
  on public.reservation_guide_attempts (slug, ip_hash, created_at desc);

-- ---------------------------------------------------------------------------
-- 4. 부가서비스 항목·신청 (결제는 payment_guide 안내까지만, PG 연동은 후속)
-- ---------------------------------------------------------------------------
create table if not exists public.service_items (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 100),
  description text not null default '' check (char_length(description) <= 1000),
  price_krw integer not null default 0 check (price_krw between 0 and 100000000),
  payment_guide text not null default '' check (char_length(payment_guide) <= 1000),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists service_items_property_idx
  on public.service_items (property_id, sort_order);

create table if not exists public.service_requests (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  service_item_id uuid not null references public.service_items (id) on delete cascade,
  guest_label text not null check (char_length(trim(guest_label)) between 1 and 100),
  note text not null default '' check (char_length(note) <= 1000),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  token_hash text not null unique,
  idempotency_key text,
  ip_hash text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  updated_at timestamptz not null default now()
);
create unique index if not exists service_requests_idempotency_idx
  on public.service_requests (property_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists service_requests_property_status_idx
  on public.service_requests (property_id, status, created_at desc);
create index if not exists service_requests_rate_idx
  on public.service_requests (property_id, ip_hash, created_at desc);

-- ---------------------------------------------------------------------------
-- 5. 예약 메시지 템플릿·예약 발송 큐
-- ---------------------------------------------------------------------------
create table if not exists public.message_templates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  -- null이면 운영자의 모든 숙소에 적용되는 기본 템플릿
  property_id uuid references public.properties (id) on delete cascade,
  trigger_type text not null check (trigger_type in (
    'checkin_minus_1d', 'checkin_day', 'checkout_minus_1d', 'checkout_day'
  )),
  channel text not null default 'email' check (channel in ('email', 'sms')),
  subject text not null default '' check (char_length(subject) <= 200),
  body text not null default '' check (char_length(body) <= 4000),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists message_templates_owner_idx
  on public.message_templates (owner_id, is_active);

create table if not exists public.scheduled_messages (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references public.reservations (id) on delete cascade,
  template_id uuid not null references public.message_templates (id) on delete cascade,
  channel text not null check (channel in ('email', 'sms')),
  -- 수신처를 알 수 없으면 null로 두고 pending을 유지한다(claim 대상에서 제외).
  recipient text,
  subject text not null default '',
  body text not null default '',
  send_at timestamptz not null,
  status text not null default 'pending'
    check (status in ('pending', 'sending', 'sent', 'failed', 'cancelled')),
  attempts integer not null default 0,
  last_error text,
  claimed_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (reservation_id, template_id)
);
create index if not exists scheduled_messages_due_idx
  on public.scheduled_messages (status, send_at)
  where status in ('pending', 'sending');

-- ---------------------------------------------------------------------------
-- 6. 콘텐츠 번역 (원문은 content_items, 번역은 언어별 행)
-- ---------------------------------------------------------------------------
create table if not exists public.content_translations (
  content_id uuid not null references public.content_items (id) on delete cascade,
  locale text not null check (locale in ('en', 'ja', 'zh')),
  title text not null default '' check (char_length(title) <= 500),
  body text not null default '' check (char_length(body) <= 10000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (content_id, locale)
);

-- updated_at 자동 갱신 (기존 set_updated_at 재사용)
drop trigger if exists local_places_set_updated_at on public.local_places;
create trigger local_places_set_updated_at
  before update on public.local_places
  for each row execute function public.set_updated_at();
drop trigger if exists reservations_set_updated_at on public.reservations;
create trigger reservations_set_updated_at
  before update on public.reservations
  for each row execute function public.set_updated_at();
drop trigger if exists service_items_set_updated_at on public.service_items;
create trigger service_items_set_updated_at
  before update on public.service_items
  for each row execute function public.set_updated_at();
drop trigger if exists service_requests_set_updated_at on public.service_requests;
create trigger service_requests_set_updated_at
  before update on public.service_requests
  for each row execute function public.set_updated_at();
drop trigger if exists message_templates_set_updated_at on public.message_templates;
create trigger message_templates_set_updated_at
  before update on public.message_templates
  for each row execute function public.set_updated_at();
drop trigger if exists scheduled_messages_set_updated_at on public.scheduled_messages;
create trigger scheduled_messages_set_updated_at
  before update on public.scheduled_messages
  for each row execute function public.set_updated_at();
drop trigger if exists content_translations_set_updated_at on public.content_translations;
create trigger content_translations_set_updated_at
  before update on public.content_translations
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 7. 알림 로그를 부가서비스 신청에도 연결 (기존 이메일 알림 흐름 재사용)
-- 기존 notification_logs는 request_id/checkout_report_id 중 정확히 하나를
-- 요구하는 source check가 있어 그대로는 서비스 신청 알림을 넣을 수 없다.
-- service_request_id를 세 번째 출처로 추가하고, claim/retry/조회 정책을
-- 같은 기준으로 넓힌다. claim 반환 컬럼은 바꾸지 않아 기존
-- send-notifications Edge Function이 그대로 동작한다.
-- ---------------------------------------------------------------------------
alter table public.notification_logs
  add column if not exists service_request_id uuid
    references public.service_requests (id) on delete cascade;
alter table public.notification_logs
  drop constraint if exists notification_logs_source_check;
alter table public.notification_logs
  add constraint notification_logs_source_check
  check (
    (request_id is not null)::integer
    + (checkout_report_id is not null)::integer
    + (service_request_id is not null)::integer = 1
  );
create unique index if not exists notification_logs_service_unique_idx
  on public.notification_logs (service_request_id, event_type, channel)
  where service_request_id is not null;

-- 알림 claim: 서비스 신청 알림도 함께 가져온다(반환 컬럼은 기존과 동일).
create or replace function public.claim_pending_notifications(p_limit integer default 20)
returns table (
  notification_id uuid,
  request_id uuid,
  checkout_report_id uuid,
  event_type text,
  recipient text,
  property_name text,
  property_slug text,
  request_type text,
  request_body text,
  request_created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with candidates as (
    select n.id
    from public.notification_logs n
    where n.channel = 'email'
      and (
        n.status = 'pending'
        or (n.status = 'sending' and n.claimed_at < now() - interval '15 minutes')
      )
    order by n.created_at
    limit least(greatest(coalesce(p_limit, 20), 1), 100)
    for update skip locked
  ),
  claimed as (
    update public.notification_logs n
    set status = 'sending',
        claimed_at = now(),
        attempts = n.attempts + 1,
        recipient = (
          select case
            when coalesce(os.email_notifications_enabled, true)
              and coalesce(os.notification_email, '') <> ''
            then os.notification_email
            else null
          end
          from public.properties p
          left join public.operator_settings os on os.owner_id = p.owner_id
          where p.id = coalesce(
            (select r.property_id from public.guest_requests r where r.id = n.request_id),
            (select c.property_id from public.checkout_reports c
             where c.id = n.checkout_report_id),
            (select s.property_id from public.service_requests s
             where s.id = n.service_request_id)
          )
        )
    from candidates c
    where n.id = c.id
    returning n.*
  )
  select
    cl.id,
    cl.request_id,
    cl.checkout_report_id,
    cl.event_type,
    cl.recipient,
    p.name,
    p.public_slug,
    case
      when cl.event_type = 'checkout_report' then '퇴실 신고'
      when cl.event_type = 'service_request' then '부가서비스 신청'
      else r.type
    end,
    case
      when cl.event_type = 'checkout_report' then
        '퇴실 체크: ' || coalesce(
          (select string_agg(item, ', ')
           from jsonb_array_elements_text(co.checked_items) as item),
          ''
        ) || case when co.note <> '' then E'\n메모: ' || co.note else '' end
      when cl.event_type = 'service_request' then
        coalesce(si.name, '부가서비스')
        || ' 신청 (' || coalesce(sr.guest_label, '') || ')'
        || case when coalesce(sr.note, '') <> '' then E'\n메모: ' || sr.note else '' end
      else r.body
    end,
    coalesce(r.created_at, co.created_at, sr.created_at)
  from claimed cl
  left join public.guest_requests r on r.id = cl.request_id
  left join public.checkout_reports co on co.id = cl.checkout_report_id
  left join public.service_requests sr on sr.id = cl.service_request_id
  left join public.service_items si on si.id = sr.service_item_id
  join public.properties p
    on p.id = coalesce(r.property_id, co.property_id, sr.property_id)
  order by cl.created_at;
end;
$$;

-- 알림 재발송: 서비스 신청 알림도 본인 숙소 건이면 재발송할 수 있다.
create or replace function public.retry_notification(
  p_notification_id uuid,
  p_reason text default ''
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_id uuid;
  v_property_id uuid;
  v_status text;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;
  select p.owner_id, p.id, n.status
  into v_owner_id, v_property_id, v_status
  from public.notification_logs n
  left join public.guest_requests r on r.id = n.request_id
  left join public.checkout_reports co on co.id = n.checkout_report_id
  left join public.service_requests sr on sr.id = n.service_request_id
  join public.properties p
    on p.id = coalesce(r.property_id, co.property_id, sr.property_id)
  where n.id = p_notification_id
  for update of n;
  if not found then
    raise exception '알림 기록을 찾을 수 없습니다.';
  end if;
  if v_owner_id <> auth.uid() then
    perform public.require_master_aal2();
    perform public.require_reason(p_reason);
  end if;
  if v_status <> 'failed' then
    raise exception '실패한 알림만 재발송할 수 있습니다.';
  end if;
  update public.notification_logs
  set status = 'pending', claimed_at = null, error_message = null
  where id = p_notification_id;
  if v_owner_id <> auth.uid() then
    perform public.write_audit_log(
      'notification_retry', v_owner_id, v_property_id, 'notification_log',
      p_notification_id::text, trim(p_reason), null, null
    );
  end if;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. 예약 RPC (생성·폐기는 소유 운영자만, 안내는 토큰 소지자만)
-- ---------------------------------------------------------------------------

-- 예약 생성: 토큰 원문은 이때 한 번만 반환하고 DB에는 해시만 남긴다.
-- 활성 메시지 템플릿(숙소 전용이 있으면 같은 트리거·채널의 기본 템플릿보다
-- 우선)으로 scheduled_messages를 함께 만든다. 수신처는 guest_label이
-- 이메일 형식이고 채널이 email일 때만 채우고, 아니면 null+pending으로 둔다.
-- 템플릿의 {{guest_label}}, {{property_name}} 자리표시자는 여기서 치환한다.
-- 예약 토큰·도어 코드는 scheduled_messages에 절대 넣지 않는다.
create or replace function public.create_reservation(
  p_property_id uuid,
  p_guest_label text,
  p_checkin_at timestamptz,
  p_checkout_at timestamptz
)
returns table (id uuid, token text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_property public.properties%rowtype;
  v_reservation_id uuid := gen_random_uuid();
  v_token text;
  v_guest_label text := trim(coalesce(p_guest_label, ''));
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if char_length(v_guest_label) not between 1 and 200 then
    raise exception '게스트 표시는 1~200자로 입력해 주세요.';
  end if;
  if p_checkin_at is null or p_checkout_at is null or p_checkout_at <= p_checkin_at then
    raise exception '체크아웃은 체크인보다 뒤여야 합니다.';
  end if;

  select * into v_property
  from public.properties
  where properties.id = p_property_id and owner_id = auth.uid();
  if not found then
    raise exception '숙소를 찾을 수 없습니다.';
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.reservations
    (id, property_id, guest_label, checkin_at, checkout_at, token_hash)
  values
    (v_reservation_id, p_property_id, v_guest_label, p_checkin_at, p_checkout_at,
     encode(extensions.digest(v_token, 'sha256'), 'hex'));

  insert into public.scheduled_messages
    (reservation_id, template_id, channel, recipient, subject, body, send_at)
  select
    v_reservation_id,
    t.id,
    t.channel,
    case
      when t.channel = 'email'
        and v_guest_label ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
      then v_guest_label
      else null
    end,
    replace(replace(t.subject, '{{guest_label}}', v_guest_label),
            '{{property_name}}', v_property.name),
    replace(replace(t.body, '{{guest_label}}', v_guest_label),
            '{{property_name}}', v_property.name),
    case t.trigger_type
      when 'checkin_minus_1d' then p_checkin_at - interval '1 day'
      when 'checkin_day' then p_checkin_at
      when 'checkout_minus_1d' then p_checkout_at - interval '1 day'
      when 'checkout_day' then p_checkout_at
    end
  from (
    select distinct on (mt.trigger_type, mt.channel) mt.*
    from public.message_templates mt
    where mt.owner_id = auth.uid()
      and mt.is_active = true
      and (mt.property_id is null or mt.property_id = p_property_id)
    order by mt.trigger_type, mt.channel, mt.property_id nulls last, mt.created_at
  ) t
  on conflict (reservation_id, template_id) do nothing;

  return query select v_reservation_id, v_token;
end;
$$;

-- 예약 폐기: 소유 운영자만. 아직 안 보낸 예약 메시지도 함께 취소한다.
create or replace function public.revoke_reservation(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;
  update public.reservations r
  set revoked_at = coalesce(r.revoked_at, now())
  from public.properties p
  where r.id = p_id
    and p.id = r.property_id
    and p.owner_id = auth.uid();
  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception '예약을 찾을 수 없습니다.';
  end if;
  update public.scheduled_messages
  set status = 'cancelled'
  where reservation_id = p_id and status = 'pending';
  return true;
end;
$$;

-- 예약 비공개 안내: 토큰이 맞고, 폐기되지 않았고, 지금이
-- 체크인 24시간 전 ~ 체크아웃 6시간 후 구간일 때만 비공개 정보를 준다.
-- 구간 밖·폐기·무효 토큰은 상태만 돌려주고 비공개 정보는 절대 포함하지 않는다.
-- 발행·활성·미정지 숙소가 아니면 무효로 취급한다(정지 운영자 공개 차단).
-- 속도 제한: 같은 slug+IP 해시의 실패 시도가 시간당 30회를 넘으면
-- 토큰을 확인하지 않고 invalid를 돌려준다.
create or replace function public.get_reservation_guide(
  p_slug text,
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ip_hash text := public.request_ip_hash();
  v_reservation public.reservations%rowtype;
  v_property public.properties%rowtype;
  v_status text;
begin
  if (
    select count(*) from public.reservation_guide_attempts
    where slug = coalesce(p_slug, '')
      and ip_hash = v_ip_hash
      and success = false
      and created_at > now() - interval '1 hour'
  ) >= 30 then
    return jsonb_build_object('status', 'invalid');
  end if;

  select r.* into v_reservation
  from public.reservations r
  join public.properties p on p.id = r.property_id
  where p.public_slug = p_slug
    and r.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');

  if not found then
    insert into public.reservation_guide_attempts (property_id, slug, ip_hash, success)
    values (null, coalesce(p_slug, ''), v_ip_hash, false);
    return jsonb_build_object('status', 'invalid');
  end if;

  select * into v_property from public.properties where properties.id = v_reservation.property_id;

  if v_property.published <> true
     or v_property.is_active <> true
     or public.is_operator_suspended(v_property.owner_id) then
    insert into public.reservation_guide_attempts (property_id, slug, ip_hash, success)
    values (v_property.id, coalesce(p_slug, ''), v_ip_hash, false);
    return jsonb_build_object('status', 'invalid');
  end if;

  if v_reservation.revoked_at is not null then
    insert into public.reservation_guide_attempts (property_id, slug, ip_hash, success)
    values (v_property.id, coalesce(p_slug, ''), v_ip_hash, false);
    return jsonb_build_object('status', 'revoked');
  end if;

  if now() < v_reservation.checkin_at - interval '24 hours' then
    v_status := 'before';
  elsif now() > v_reservation.checkout_at + interval '6 hours' then
    v_status := 'after';
  else
    v_status := 'active';
  end if;

  insert into public.reservation_guide_attempts (property_id, slug, ip_hash, success)
  values (v_property.id, coalesce(p_slug, ''), v_ip_hash, true);

  if v_status <> 'active' then
    return jsonb_build_object('status', v_status);
  end if;

  return jsonb_build_object(
    'status', 'active',
    'property_name', v_property.name,
    'property_slug', v_property.public_slug,
    'guest_label', v_reservation.guest_label,
    'checkin_at', v_reservation.checkin_at,
    'checkout_at', v_reservation.checkout_at,
    'access_guide', v_property.access_guide,
    'door_code', v_property.door_code,
    'wifi_ssid', v_property.wifi_ssid,
    'wifi_password', v_property.wifi_password,
    'wifi_security', v_property.wifi_security
  );
end;
$$;
