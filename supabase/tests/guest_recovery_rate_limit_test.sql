-- 게스트 본인 재발급(접수번호+PIN) + 공유 IP 속도 제한 검증 스크립트
-- 실행 조건: 20261219060000_guest_recovery_rate_limit.sql 적용 후
--   개발 DB에서 실행. 전체 트랜잭션 롤백으로 데이터가 남지 않는다.
-- 주의: 운영 DB에서 실행하지 않는다.

begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'rec-a@example.invalid');

insert into public.properties
  (id, owner_id, name, type, public_slug, published, is_active, max_guests)
values
  ('00000000-0000-0000-0000-0000000000a1',
   '00000000-0000-0000-0000-00000000000a',
   'A 숙소', '원룸', 'rec-test-room', true, true, 2),
  ('00000000-0000-0000-0000-0000000000a2',
   '00000000-0000-0000-0000-00000000000a',
   '기기 숙소', '원룸', 'rec-device-room', true, true, 2),
  ('00000000-0000-0000-0000-0000000000a3',
   '00000000-0000-0000-0000-00000000000a',
   'IP 숙소', '원룸', 'rec-ip-room', true, true, 2),
  ('00000000-0000-0000-0000-0000000000a4',
   '00000000-0000-0000-0000-00000000000a',
   '본문 숙소', '원룸', 'rec-body-room', true, true, 2),
  ('00000000-0000-0000-0000-0000000000a5',
   '00000000-0000-0000-0000-00000000000a',
   '전체 숙소', '원룸', 'rec-prop-room', true, true, 2),
  ('00000000-0000-0000-0000-0000000000a6',
   '00000000-0000-0000-0000-00000000000a',
   '큰 숙소', '원룸', 'rec-big-room', true, true, 20);

select set_config('request.headers',
  '{"x-forwarded-for": "203.0.113.10"}', true);

-- 1. v2 접수: 접수번호·토큰 발급, PIN 해시 별도 저장
set local role anon;
do $$
declare
  v record;
begin
  select * into v from public.submit_guest_request_v2(
    'rec-test-room', '시설', '온수가 안 나와요', 'rec-idem-key-1',
    '739201', 'device-key-00000001');
  if v.already_exists or v.token !~ '^[0-9a-f]{64}$'
      or v.receipt_code !~ '^[0-9A-HJKMNP-TV-Z]{10}$' then
    raise exception 'FAIL: v2 접수가 토큰·접수번호를 발급하지 않았습니다';
  end if;
  -- 멱등 중복: 토큰 없이 같은 접수번호만 반환
  select * into v from public.submit_guest_request_v2(
    'rec-test-room', '시설', '온수가 안 나와요', 'rec-idem-key-1',
    '739201', 'device-key-00000001');
  if not v.already_exists or v.token is not null
      or v.receipt_code is null then
    raise exception 'FAIL: 멱등 중복이 접수번호를 돌려주지 않았습니다';
  end if;
end $$;

-- 2. 약한 PIN·형식 오류 거부
do $$
declare
  v_pin text;
begin
  foreach v_pin in array array['123456', '654321', '121212', '123123',
                               '123321', '012345', '111111', '12345']
  loop
    begin
      perform public.submit_guest_request_v2(
        'rec-test-room', '기타', '문의', 'rec-weak-' || v_pin,
        v_pin, 'device-key-00000002');
      raise exception 'FAIL: 약한 PIN %이 접수됐습니다', v_pin;
    exception when raise_exception then
      if sqlerrm like 'FAIL:%' then raise; end if;
    end;
  end loop;
end $$;
reset role;

do $$
begin
  if not exists (
    select 1 from public.guest_request_recovery
    where pin_hash like '$2a$10$%'
  ) then
    raise exception 'FAIL: PIN이 bcrypt(cost 10)로 저장되지 않았습니다';
  end if;
  if exists (
    select 1 from public.guest_requests
    where receipt_code is not null
      and (client_key_hash is null or body_hash is null or ip_hash is null)
  ) then
    raise exception 'FAIL: 기기·본문·IP 해시가 저장되지 않았습니다';
  end if;
end $$;

-- 알려진 접수번호 픽스처 (PIN 739201)
insert into public.guest_requests
  (id, property_id, type, body, token_hash, receipt_code)
values
  ('00000000-0000-0000-0000-0000000000b1',
   '00000000-0000-0000-0000-0000000000a1', '기타', '픽스처',
   encode(extensions.digest('known-old-token', 'sha256'), 'hex'),
   '0BCD2345EF'),
  ('00000000-0000-0000-0000-0000000000b2',
   '00000000-0000-0000-0000-0000000000a1', '기타', '폐기 픽스처',
   encode(extensions.digest('revoked-token', 'sha256'), 'hex'),
   '1BCD2345EF'),
  ('00000000-0000-0000-0000-0000000000b3',
   '00000000-0000-0000-0000-0000000000a1', '기타', '만료 유예 픽스처',
   encode(extensions.digest('grace-token', 'sha256'), 'hex'),
   '2BCD2345EF'),
  ('00000000-0000-0000-0000-0000000000b4',
   '00000000-0000-0000-0000-0000000000a1', '기타', '만료 초과 픽스처',
   encode(extensions.digest('expired-token', 'sha256'), 'hex'),
   '3BCD2345EF'),
  ('00000000-0000-0000-0000-0000000000b5',
   '00000000-0000-0000-0000-0000000000a1', '기타', '성공 제한 픽스처',
   encode(extensions.digest('success-token', 'sha256'), 'hex'),
   '4BCD2345EF'),
  ('00000000-0000-0000-0000-0000000000b6',
   '00000000-0000-0000-0000-0000000000a1', '기타', '실패 제한 픽스처',
   encode(extensions.digest('failure-token', 'sha256'), 'hex'),
   '5BCD2345EF');
update public.guest_requests set revoked_at = now()
  where id = '00000000-0000-0000-0000-0000000000b2';
update public.guest_requests
  set created_at = now() - interval '36 days',
      expires_at = now() - interval '6 days'
  where id = '00000000-0000-0000-0000-0000000000b3';
update public.guest_requests
  set created_at = now() - interval '38 days',
      expires_at = now() - interval '8 days'
  where id = '00000000-0000-0000-0000-0000000000b4';
insert into public.guest_request_recovery (request_id, pin_hash)
select id, extensions.crypt('739201', extensions.gen_salt('bf', 4))
from public.guest_requests
where id::text like '00000000-0000-0000-0000-0000000000b%';

-- 3. 재발급: 틀린 PIN·없는 접수번호는 토큰 null, 맞으면 옛 토큰 무효
select set_config('request.headers',
  '{"x-forwarded-for": "203.0.113.20"}', true);
set local role anon;
do $$
declare
  v record;
begin
  select * into v from public.reissue_guest_request_token(
    'rec-test-room', '0BCD2345EF', '739202');
  if v.token is not null then
    raise exception 'FAIL: 틀린 PIN으로 재발급됐습니다';
  end if;
  select * into v from public.reissue_guest_request_token(
    'rec-test-room', 'ZZZZZZZZZZ', '739201');
  if v.token is not null then
    raise exception 'FAIL: 없는 접수번호로 재발급됐습니다';
  end if;
  -- 소문자·하이픈·O(→0) 입력 정규화
  select * into v from public.reissue_guest_request_token(
    'rec-test-room', 'obcd-2345-ef', '739201');
  if v.token is null or v.expires_at <= now() then
    raise exception 'FAIL: 올바른 접수번호+PIN 재발급이 실패했습니다';
  end if;
  if public.get_guest_request('known-old-token') is not null then
    raise exception 'FAIL: 옛 토큰이 무효가 되지 않았습니다';
  end if;
  if public.get_guest_request(v.token) is null then
    raise exception 'FAIL: 새 토큰으로 조회되지 않습니다';
  end if;
  -- 폐기·만료 초과 거부, 만료 6일 유예 허용
  select * into v from public.reissue_guest_request_token(
    'rec-test-room', '1BCD2345EF', '739201');
  if v.token is not null then
    raise exception 'FAIL: 폐기된 요청이 재발급됐습니다';
  end if;
  select * into v from public.reissue_guest_request_token(
    'rec-test-room', '3BCD2345EF', '739201');
  if v.token is not null then
    raise exception 'FAIL: 만료 유예를 지난 요청이 재발급됐습니다';
  end if;
  select * into v from public.reissue_guest_request_token(
    'rec-test-room', '2BCD2345EF', '739201');
  if v.token is null then
    raise exception 'FAIL: 만료 유예 안 재발급이 실패했습니다';
  end if;
end $$;
reset role;

do $$
begin
  if not exists (
    select 1 from public.guest_request_recovery
    where request_id = '00000000-0000-0000-0000-0000000000b1'
      and reissue_count = 1 and last_reissued_at is not null
  ) then
    raise exception 'FAIL: 재발급 횟수가 기록되지 않았습니다';
  end if;
  if not exists (
    select 1 from public.request_events
    where request_id = '00000000-0000-0000-0000-0000000000b1'
      and actor_type = 'guest' and message like '%재발급%'
  ) then
    raise exception 'FAIL: 재발급 이벤트가 기록되지 않았습니다';
  end if;
end $$;

-- 4. 실패 제한: 접수번호당 시간당 5회 실패 후 맞는 PIN도 쿨다운
select set_config('request.headers',
  '{"x-forwarded-for": "203.0.113.30"}', true);
set local role anon;
do $$
declare
  v record;
  i integer;
begin
  for i in 1..5 loop
    select * into v from public.reissue_guest_request_token(
      'rec-test-room', '5BCD2345EF', '739202');
    if v.token is not null then
      raise exception 'FAIL: 틀린 PIN으로 재발급됐습니다';
    end if;
  end loop;
  select * into v from public.reissue_guest_request_token(
    'rec-test-room', '5BCD2345EF', '739201');
  if v.token is not null then
    raise exception 'FAIL: 실패 쿨다운 중 재발급됐습니다';
  end if;
end $$;

-- 5. 성공 제한: 하루 3회까지만
select set_config('request.headers',
  '{"x-forwarded-for": "203.0.113.40"}', true);
do $$
declare
  v record;
  i integer;
begin
  for i in 1..3 loop
    select * into v from public.reissue_guest_request_token(
      'rec-test-room', '4BCD2345EF', '739201');
    if v.token is null then
      raise exception 'FAIL: 성공 제한 안 재발급이 실패했습니다';
    end if;
  end loop;
  select * into v from public.reissue_guest_request_token(
    'rec-test-room', '4BCD2345EF', '739201');
  if v.token is not null then
    raise exception 'FAIL: 하루 성공 3회를 넘겨 재발급됐습니다';
  end if;
end $$;

-- 6. IP 제한: 숙소+IP 시간당 실패·차단 10회
select set_config('request.headers',
  '{"x-forwarded-for": "203.0.113.50"}', true);
do $$
declare
  v record;
  i integer;
begin
  for i in 1..10 loop
    select * into v from public.reissue_guest_request_token(
      'rec-test-room', 'ZZZZZZZZZ' || i::text, '739201');
    if v.token is not null then
      raise exception 'FAIL: 없는 접수번호로 재발급됐습니다';
    end if;
  end loop;
  select * into v from public.reissue_guest_request_token(
    'rec-test-room', '0BCD2345EF', '739201');
  if v.token is not null then
    raise exception 'FAIL: IP 실패 제한을 넘겨 재발급됐습니다';
  end if;
end $$;
reset role;

-- 7. 속도 제한 버킷 (직접 행을 채워 경계 확인)
insert into public.guest_requests
  (property_id, type, body, token_hash, client_key_hash)
select '00000000-0000-0000-0000-0000000000a2', '기타', '채움 ' || i,
  encode(extensions.digest('device-fill-' || i, 'sha256'), 'hex'),
  encode(extensions.digest('device-key-fill-0001', 'sha256'), 'hex')
from generate_series(1, 5) i;
insert into public.guest_requests
  (property_id, type, body, token_hash, ip_hash)
select '00000000-0000-0000-0000-0000000000a3', '기타', '채움 ' || i,
  encode(extensions.digest('ip-fill-' || i, 'sha256'), 'hex'),
  encode(extensions.digest('203.0.113.60', 'sha256'), 'hex')
from generate_series(1, 20) i;
insert into public.guest_requests
  (property_id, type, body, token_hash, body_hash)
select '00000000-0000-0000-0000-0000000000a4', '기타', '같은 본문',
  encode(extensions.digest('body-fill-' || i, 'sha256'), 'hex'),
  encode(extensions.digest('같은 본문', 'sha256'), 'hex')
from generate_series(1, 3) i;
insert into public.guest_requests
  (property_id, type, body, token_hash)
select '00000000-0000-0000-0000-0000000000a5', '기타', '채움 ' || i,
  encode(extensions.digest('prop-fill-' || i, 'sha256'), 'hex')
from generate_series(1, 30) i;
insert into public.guest_requests
  (property_id, type, body, token_hash)
select '00000000-0000-0000-0000-0000000000a6', '기타', '채움 ' || i,
  encode(extensions.digest('big-fill-' || i, 'sha256'), 'hex')
from generate_series(1, 30) i;

select set_config('request.headers',
  '{"x-forwarded-for": "203.0.113.60"}', true);
set local role anon;
do $$
declare
  v_case record;
begin
  for v_case in
    select * from (values
      ('rec-device-room', '다른 본문 1', 'device-key-fill-0001'),
      ('rec-ip-room', '다른 본문 2', 'device-key-other-001'),
      ('rec-body-room', '같은  본문', 'device-key-other-002'),
      ('rec-prop-room', '다른 본문 3', 'device-key-other-003')
    ) as t(slug, body, client_key)
  loop
    begin
      perform public.submit_guest_request_v2(
        v_case.slug, '기타', v_case.body,
        'rec-rate-' || v_case.slug, '739201', v_case.client_key);
      raise exception 'FAIL: 속도 제한 버킷 %가 막지 않았습니다', v_case.slug;
    exception when raise_exception then
      if sqlerrm like 'FAIL:%' then raise; end if;
      if sqlerrm not like '%너무 많%' then raise; end if;
    end;
  end loop;
  -- 큰 숙소(max_guests 20)는 전체 한도가 120이라 30건 뒤에도 접수된다
  perform public.submit_guest_request_v2(
    'rec-big-room', '기타', '큰 숙소 문의', 'rec-big-key-0001',
    '739201', 'device-key-other-004');
end $$;

-- IP를 모르면 IP 버킷을 건너뛴다 (unknown 해시 20건이 있어도 접수)
reset role;
insert into public.guest_requests
  (property_id, type, body, token_hash, ip_hash)
select '00000000-0000-0000-0000-0000000000a3', '기타', 'unknown 채움 ' || i,
  encode(extensions.digest('unknown-fill-' || i, 'sha256'), 'hex'),
  encode(extensions.digest('unknown', 'sha256'), 'hex')
from generate_series(1, 5) i;
select set_config('request.headers', '', true);
set local role anon;
do $$
begin
  perform public.submit_guest_request_v2(
    'rec-ip-room', '기타', 'IP 모름 문의', 'rec-unknown-key-01',
    '739201', 'device-key-other-005');
end $$;
reset role;

-- 8. 운영자·anon 노출 차단 + export 제외
set local role anon;
do $$
begin
  begin
    perform 1 from public.guest_request_recovery limit 1;
    raise exception 'FAIL: anon이 PIN 해시 테이블을 조회했습니다';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.guest_recovery_attempts limit 1;
    raise exception 'FAIL: anon이 시도 기록을 조회했습니다';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-00000000000a',
                    'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  v_export jsonb;
  v_row public.guest_requests%rowtype;
begin
  begin
    perform receipt_code from public.guest_requests limit 1;
    raise exception 'FAIL: 운영자가 접수번호 컬럼을 조회했습니다';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.guest_request_recovery limit 1;
    raise exception 'FAIL: 운영자가 PIN 해시 테이블을 조회했습니다';
  exception when insufficient_privilege then null;
  end;
  -- 표시용 컬럼은 그대로 조회된다
  perform id, body, status from public.guest_requests limit 1;

  v_export := public.export_my_data();
  if v_export::text like '%receipt_code%'
      or v_export::text like '%client_key_hash%'
      or v_export::text like '%body_hash%'
      or v_export::text like '%pin_hash%' then
    raise exception 'FAIL: export에 접수번호·해시가 포함됐습니다';
  end if;

  select * into v_row from public.update_guest_request(
    '00000000-0000-0000-0000-0000000000b1', 'in_progress', '확인 중');
  if v_row.receipt_code is not null or v_row.token_hash is not null
      or v_row.client_key_hash is not null
      or v_row.body_hash is not null
      or v_row.idempotency_key is not null then
    raise exception 'FAIL: 상태 변경 반환값에 비밀 컬럼이 남았습니다';
  end if;
end $$;
reset role;

rollback;

select '게스트 재발급·속도 제한 테스트 통과' as result;
