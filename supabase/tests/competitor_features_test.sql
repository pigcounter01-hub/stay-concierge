-- 경쟁사 기능(20261217011000) 검증 스크립트
-- 실행 조건: 20261217011000_competitor_features.sql 적용 후 개발 DB에서 실행.
-- 전체 트랜잭션 롤백으로 데이터가 남지 않는다. 운영 DB에서 실행 금지.
-- 주의: SQL Editor에서는 request.headers가 없어 IP 해시는 'unknown' 기준으로
-- 동작한다. claim 테스트는 개발 DB에 이미 쌓인 발송 대기 건이 있어도
-- 이 파일이 만든 건이 claim되는지만 확인한다.

begin;

-- 테스트 운영자 2명 (가입 트리거가 profiles/subscriptions 생성)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'comp-a@example.invalid'),
  ('00000000-0000-0000-0000-00000000000b', 'comp-b@example.invalid');

insert into public.properties
  (id, owner_id, name, type, public_slug, published, is_active,
   wifi_ssid, wifi_password, wifi_security, access_guide, door_code)
values
  ('00000000-0000-0000-0000-0000000000a1',
   '00000000-0000-0000-0000-00000000000a',
   'A 숙소', '원룸', 'comp-test-room', true, true,
   'CompWifi', 'wifi-secret', 'WPA', '비밀 출입 안내', '9876#');

insert into public.content_items
  (id, property_id, category, title, body, visibility, reviewed_at)
values
  ('00000000-0000-0000-0000-0000000000c1',
   '00000000-0000-0000-0000-0000000000a1',
   '세탁', '세탁기', '버튼을 눌러 주세요', 'public', now()),
  ('00000000-0000-0000-0000-0000000000c2',
   '00000000-0000-0000-0000-0000000000a1',
   '내부', '비공개 메모', '공개하면 안 됨', 'private', now());

insert into public.content_translations (content_id, locale, title, body) values
  ('00000000-0000-0000-0000-0000000000c1', 'en', 'Washer', 'Press the button'),
  ('00000000-0000-0000-0000-0000000000c2', 'en', 'Private note', 'Must stay hidden');

insert into public.local_places
  (id, property_id, category, name, is_visible, sort_order)
values
  ('00000000-0000-0000-0000-0000000000d1',
   '00000000-0000-0000-0000-0000000000a1', '편의점', '보이는 편의점', true, 1),
  ('00000000-0000-0000-0000-0000000000d2',
   '00000000-0000-0000-0000-0000000000a1', '편의점', '숨긴 편의점', false, 2);

insert into public.service_items
  (id, property_id, name, price_krw, payment_guide, is_active, sort_order)
values
  ('00000000-0000-0000-0000-0000000000e1',
   '00000000-0000-0000-0000-0000000000a1',
   '늦은 체크아웃', 15000, '계좌이체로 보내 주세요', true, 1),
  ('00000000-0000-0000-0000-0000000000e2',
   '00000000-0000-0000-0000-0000000000a1',
   '중단된 서비스', 10000, '', false, 2);

-- 토큰 등 단계 간 값을 담는 임시 테이블
create temp table comp_ctx (key text primary key, value text);
grant all on comp_ctx to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- anon 공개 조회: 와이파이는 보이고, 도어 코드·숨긴 행·비공개 번역은 막힌다
-- ---------------------------------------------------------------------------
set local role anon;

do $$
begin
  if not exists (
    select 1 from public.properties
    where public_slug = 'comp-test-room' and wifi_ssid = 'CompWifi'
  ) then
    raise exception 'FAIL: anon이 공개 와이파이 정보를 조회하지 못했습니다';
  end if;
  begin
    perform door_code from public.properties
    where public_slug = 'comp-test-room';
    raise exception 'FAIL: anon이 door_code를 직접 조회했습니다';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform access_guide from public.properties
    where public_slug = 'comp-test-room';
    raise exception 'FAIL: anon이 access_guide를 직접 조회했습니다';
  exception when insufficient_privilege then
    null;
  end;
  if (select count(*) from public.local_places
      where property_id = '00000000-0000-0000-0000-0000000000a1') <> 1 then
    raise exception 'FAIL: anon 주변 장소 조회가 visible 행만으로 제한되지 않았습니다';
  end if;
  if (select count(*) from public.service_items
      where property_id = '00000000-0000-0000-0000-0000000000a1') <> 1 then
    raise exception 'FAIL: anon 부가서비스 조회가 active 항목만으로 제한되지 않았습니다';
  end if;
  if (select count(*) from public.content_translations
      where content_id in ('00000000-0000-0000-0000-0000000000c1',
                           '00000000-0000-0000-0000-0000000000c2')) <> 1 then
    raise exception 'FAIL: anon 번역 조회가 공개+검수 콘텐츠만으로 제한되지 않았습니다';
  end if;
  begin
    perform 1 from public.reservations limit 1;
    raise exception 'FAIL: anon이 reservations를 직접 조회했습니다';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform 1 from public.service_requests limit 1;
    raise exception 'FAIL: anon이 service_requests를 직접 조회했습니다';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform 1 from public.scheduled_messages limit 1;
    raise exception 'FAIL: anon이 scheduled_messages를 직접 조회했습니다';
  exception when insufficient_privilege then
    null;
  end;
end $$;

reset role;

-- ---------------------------------------------------------------------------
-- 운영자 A: 템플릿 + 예약 생성 → 예약 메시지 자동 생성 확인
-- ---------------------------------------------------------------------------
insert into public.message_templates
  (id, owner_id, property_id, trigger_type, channel, subject, body, is_active)
values
  ('00000000-0000-0000-0000-0000000000f1',
   '00000000-0000-0000-0000-00000000000a', null,
   'checkin_minus_1d', 'email', '{{property_name}} 체크인 안내',
   '{{guest_label}}님, 내일 체크인입니다', true),
  ('00000000-0000-0000-0000-0000000000f2',
   '00000000-0000-0000-0000-00000000000a', null,
   'checkout_day', 'sms', '', '체크아웃 안내', true);

select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-00000000000a',
                    'role', 'authenticated')::text, true);
set local role authenticated;

do $$
declare
  v record;
begin
  -- 이메일 형식 게스트: email 템플릿은 recipient가 채워지고 sms는 null 유지
  select * into v from public.create_reservation(
    '00000000-0000-0000-0000-0000000000a1', 'guest@example.com',
    now() + interval '2 days', now() + interval '4 days');
  if v.token is null or char_length(v.token) <> 64 then
    raise exception 'FAIL: 예약 토큰이 발급되지 않았습니다';
  end if;
  insert into comp_ctx values ('future_reservation_id', v.id::text);
  insert into comp_ctx values ('future_token', v.token);

  if (select count(*) from public.scheduled_messages
      where reservation_id = v.id) <> 2 then
    raise exception 'FAIL: 활성 템플릿으로 예약 메시지가 만들어지지 않았습니다';
  end if;
  if not exists (
    select 1 from public.scheduled_messages
    where reservation_id = v.id and channel = 'email'
      and recipient = 'guest@example.com' and status = 'pending'
      and body like '%guest@example.com님%'
  ) then
    raise exception 'FAIL: 이메일 예약 메시지의 수신처·치환이 올바르지 않습니다';
  end if;
  if not exists (
    select 1 from public.scheduled_messages
    where reservation_id = v.id and channel = 'sms'
      and recipient is null and status = 'pending'
  ) then
    raise exception 'FAIL: SMS 예약 메시지는 수신처 없이 pending이어야 합니다';
  end if;

  -- 이메일이 아닌 게스트 표시: email 템플릿도 recipient null
  select * into v from public.create_reservation(
    '00000000-0000-0000-0000-0000000000a1', '김손님',
    now() + interval '2 days', now() + interval '3 days');
  if exists (
    select 1 from public.scheduled_messages
    where reservation_id = v.id and recipient is not null
  ) then
    raise exception 'FAIL: 이메일 형식이 아닌 게스트에게 수신처가 채워졌습니다';
  end if;
end $$;

reset role;

-- 구간 밖(체크인 2일 전) 토큰: 상태만, 비공개 정보 없음
set local role anon;
do $$
declare
  v_guide jsonb;
begin
  v_guide := public.get_reservation_guide(
    'comp-test-room', (select value from comp_ctx where key = 'future_token'));
  if v_guide ->> 'status' <> 'before' then
    raise exception 'FAIL: 구간 밖 예약 안내 상태가 before가 아닙니다: %', v_guide;
  end if;
  if v_guide::text like '%9876%' or v_guide::text like '%비밀 출입%' then
    raise exception 'FAIL: 구간 밖 예약 안내에 비공개 정보가 포함됐습니다';
  end if;
  v_guide := public.get_reservation_guide('comp-test-room', repeat('0', 64));
  if v_guide ->> 'status' <> 'invalid'
     or v_guide::text like '%9876%' then
    raise exception 'FAIL: 잘못된 토큰이 invalid로 차단되지 않았습니다';
  end if;
end $$;
reset role;

-- 구간 안 예약(직접 삽입): 비공개 정보 공개, 폐기 후 차단
insert into public.reservations
  (id, property_id, guest_label, checkin_at, checkout_at, token_hash)
values
  ('00000000-0000-0000-0000-0000000000a9',
   '00000000-0000-0000-0000-0000000000a1', '지금 손님',
   now() - interval '1 hour', now() + interval '1 day',
   encode(extensions.digest('comp-active-token-0123456789', 'sha256'), 'hex'));

set local role anon;
do $$
declare
  v_guide jsonb;
begin
  v_guide := public.get_reservation_guide(
    'comp-test-room', 'comp-active-token-0123456789');
  if v_guide ->> 'status' <> 'active'
     or v_guide ->> 'door_code' <> '9876#'
     or v_guide ->> 'wifi_ssid' <> 'CompWifi' then
    raise exception 'FAIL: 구간 안 예약 안내가 비공개 정보를 주지 않았습니다: %', v_guide;
  end if;
end $$;
reset role;

select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-00000000000a',
                    'role', 'authenticated')::text, true);
set local role authenticated;
select public.revoke_reservation('00000000-0000-0000-0000-0000000000a9');
reset role;

set local role anon;
do $$
declare
  v_guide jsonb;
begin
  v_guide := public.get_reservation_guide(
    'comp-test-room', 'comp-active-token-0123456789');
  if v_guide ->> 'status' <> 'revoked'
     or v_guide::text like '%9876%' then
    raise exception 'FAIL: 폐기된 예약 안내가 차단되지 않았습니다: %', v_guide;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 부가서비스 신청: 멱등, 알림 로그, 상태 조회
-- ---------------------------------------------------------------------------
do $$
declare
  v_first record;
  v_second record;
  v_status jsonb;
begin
  select * into v_first from public.submit_service_request(
    'comp-test-room', '00000000-0000-0000-0000-0000000000e1',
    '김손님', '1시간 늦게 나가고 싶어요', 'comp-idem-key-1');
  if v_first.token is null then
    raise exception 'FAIL: 부가서비스 신청 토큰이 발급되지 않았습니다';
  end if;
  insert into comp_ctx values ('service_request_id', v_first.id::text);
  insert into comp_ctx values ('service_token', v_first.token);

  select * into v_second from public.submit_service_request(
    'comp-test-room', '00000000-0000-0000-0000-0000000000e1',
    '김손님', '1시간 늦게 나가고 싶어요', 'comp-idem-key-1');
  if v_second.id <> v_first.id or v_second.token is not null then
    raise exception 'FAIL: 멱등 재제출이 새 신청을 만들거나 토큰을 재발급했습니다';
  end if;

  v_status := public.get_service_request('comp-test-room', v_first.token);
  if v_status ->> 'status' <> 'pending'
     or v_status ->> 'service_item_name' <> '늦은 체크아웃'
     or (v_status ->> 'price_krw')::integer <> 15000 then
    raise exception 'FAIL: 부가서비스 상태 조회가 올바르지 않습니다: %', v_status;
  end if;
  if public.get_service_request('comp-test-room', repeat('1', 64)) is not null then
    raise exception 'FAIL: 잘못된 토큰으로 부가서비스 신청이 조회됐습니다';
  end if;

  -- 중단된 항목 신청 차단
  begin
    perform public.submit_service_request(
      'comp-test-room', '00000000-0000-0000-0000-0000000000e2',
      '김손님', '', 'comp-idem-key-2');
    raise exception 'FAIL: 중단된 부가서비스 항목이 신청됐습니다';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
    null;
  end;
end $$;
reset role;

do $$
begin
  if (select count(*) from public.service_requests
      where idempotency_key = 'comp-idem-key-1') <> 1 then
    raise exception 'FAIL: 멱등 키 신청이 1건이 아닙니다';
  end if;
  if not exists (
    select 1 from public.notification_logs
    where service_request_id =
            (select value::uuid from comp_ctx where key = 'service_request_id')
      and event_type = 'service_request'
      and channel = 'email' and status = 'pending'
  ) then
    raise exception 'FAIL: 부가서비스 알림 로그가 pending으로 기록되지 않았습니다';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 타 운영자 B 차단
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-00000000000b',
                    'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.reservations) then
    raise exception 'FAIL: 운영자 B가 A 예약을 조회했습니다';
  end if;
  if exists (select 1 from public.service_requests) then
    raise exception 'FAIL: 운영자 B가 A 부가서비스 신청을 조회했습니다';
  end if;
  if exists (select 1 from public.message_templates) then
    raise exception 'FAIL: 운영자 B가 A 템플릿을 조회했습니다';
  end if;
  if exists (select 1 from public.scheduled_messages) then
    raise exception 'FAIL: 운영자 B가 A 예약 메시지를 조회했습니다';
  end if;
  begin
    perform public.create_reservation(
      '00000000-0000-0000-0000-0000000000a1', '침입자',
      now() + interval '1 day', now() + interval '2 days');
    raise exception 'FAIL: 운영자 B가 A 숙소에 예약을 만들었습니다';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
    null;
  end;
  begin
    perform public.revoke_reservation(
      (select value::uuid from comp_ctx where key = 'future_reservation_id'));
    raise exception 'FAIL: 운영자 B가 A 예약을 폐기했습니다';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
    null;
  end;
  begin
    perform public.decide_service_request(
      (select value::uuid from comp_ctx where key = 'service_request_id'),
      'approved');
    raise exception 'FAIL: 운영자 B가 A 부가서비스 신청을 결정했습니다';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
    null;
  end;
end $$;
reset role;

-- 운영자 A 승인 후 상태 반영, 재결정 차단
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-00000000000a',
                    'role', 'authenticated')::text, true);
set local role authenticated;
select public.decide_service_request(
  (select value::uuid from comp_ctx where key = 'service_request_id'),
  'approved');
do $$
begin
  begin
    perform public.decide_service_request(
      (select value::uuid from comp_ctx where key = 'service_request_id'),
      'rejected');
    raise exception 'FAIL: 이미 결정된 신청이 다시 결정됐습니다';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
    null;
  end;
end $$;
reset role;

set local role anon;
do $$
begin
  if public.get_service_request(
       'comp-test-room',
       (select value from comp_ctx where key = 'service_token')
     ) ->> 'status' <> 'approved' then
    raise exception 'FAIL: 승인 상태가 게스트 조회에 반영되지 않았습니다';
  end if;
  -- 발송 큐 RPC는 anon이 호출할 수 없다
  begin
    perform public.claim_due_messages(1);
    raise exception 'FAIL: anon이 claim_due_messages를 호출했습니다';
  exception when insufficient_privilege then
    null;
  end;
end $$;
reset role;

-- ---------------------------------------------------------------------------
-- 발송 큐 claim/complete (service role 전용)
-- ---------------------------------------------------------------------------
-- 예약 생성 때 만들어진 이메일 건을 발송 시각이 지난 상태로 바꾼다
update public.scheduled_messages
set id = '00000000-0000-0000-0000-0000000000f9',
    recipient = 'guest@example.com',
    send_at = now() - interval '1 minute',
    status = 'pending'
where reservation_id =
        (select value::uuid from comp_ctx where key = 'future_reservation_id')
  and template_id = '00000000-0000-0000-0000-0000000000f1';

set local role service_role;
do $$
declare
  v_claimed boolean;
begin
  select exists (
    select 1 from public.claim_due_messages(100)
    where id = '00000000-0000-0000-0000-0000000000f9'
  ) into v_claimed;
  if not v_claimed then
    raise exception 'FAIL: 발송 시각 지난 메시지가 claim되지 않았습니다';
  end if;
  if not public.complete_scheduled_message(
       '00000000-0000-0000-0000-0000000000f9', true, null) then
    raise exception 'FAIL: 발송 완료 기록이 되지 않았습니다';
  end if;
end $$;
reset role;

do $$
begin
  if not exists (
    select 1 from public.scheduled_messages
    where id = '00000000-0000-0000-0000-0000000000f9'
      and status = 'sent' and attempts >= 1
  ) then
    raise exception 'FAIL: 발송 완료 상태가 기록되지 않았습니다';
  end if;
  -- 수신처 없는 SMS 건은 claim되지 않고 pending 유지
  if exists (
    select 1 from public.scheduled_messages
    where reservation_id =
            (select value::uuid from comp_ctx where key = 'future_reservation_id')
      and channel = 'sms' and status <> 'pending'
  ) then
    raise exception 'FAIL: 수신처 없는 메시지가 claim됐습니다';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 정지 운영자: 공개 조회·예약 안내 차단
-- ---------------------------------------------------------------------------
update public.profiles
set suspended_at = now()
where id = '00000000-0000-0000-0000-00000000000a';

-- 폐기되지 않은 구간 안 예약으로 다시 확인한다
update public.reservations set revoked_at = null
where id = '00000000-0000-0000-0000-0000000000a9';

set local role anon;
do $$
declare
  v_guide jsonb;
begin
  if exists (select 1 from public.local_places
             where property_id = '00000000-0000-0000-0000-0000000000a1')
     or exists (select 1 from public.service_items
                where property_id = '00000000-0000-0000-0000-0000000000a1')
     or exists (select 1 from public.content_translations
                where content_id = '00000000-0000-0000-0000-0000000000c1')
     or exists (select 1 from public.properties
                where public_slug = 'comp-test-room') then
    raise exception 'FAIL: 정지 운영자 숙소가 공개 조회에 남아 있습니다';
  end if;
  v_guide := public.get_reservation_guide(
    'comp-test-room', 'comp-active-token-0123456789');
  if v_guide ->> 'status' <> 'invalid'
     or v_guide::text like '%9876%' then
    raise exception 'FAIL: 정지 운영자 예약 안내가 차단되지 않았습니다';
  end if;
end $$;
reset role;

rollback;

select '경쟁사 기능 테스트 통과' as result;
