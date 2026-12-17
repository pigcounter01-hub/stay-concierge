-- 3주차 요청 RPC/RLS 검증 스크립트
-- 실행 조건: 20261217003000_week3_requests.sql 적용 후 SQL Editor에서 실행.
-- 전체 트랜잭션 롤백으로 데이터가 남지 않는다.
-- 주의: SQL Editor에서는 request.headers가 없어 IP 해시는 'unknown' 기준으로 동작한다.

begin;

-- 테스트 운영자 2명 (가입 트리거가 profiles/subscriptions 생성)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'req-a@example.invalid'),
  ('00000000-0000-0000-0000-00000000000b', 'req-b@example.invalid');

insert into public.properties (id, owner_id, name, type, public_slug, published, is_active)
values ('00000000-0000-0000-0000-0000000000a1',
        '00000000-0000-0000-0000-00000000000a',
        'A 숙소', '원룸', 'req-test-room', true, true);

-- 공개 접수 (anon 역할로 RPC 호출)
set local role anon;
select request_id, already_exists
from public.submit_guest_request('req-test-room', '시설', '온수가 안 나와요', 'test-idem-key-1');

-- 같은 멱등 키 재제출: 새 요청 없이 already_exists=true, 토큰 재발급 없음
do $$
declare
  v record;
begin
  select * into v
  from public.submit_guest_request('req-test-room', '시설', '온수가 안 나와요', 'test-idem-key-1');
  if not v.already_exists or v.token is not null then
    raise exception 'FAIL: 중복 제출이 새 요청을 만들거나 토큰을 재발급했습니다';
  end if;
end $$;

-- 잘못된 토큰 조회는 null
do $$
begin
  if public.get_guest_request(repeat('0', 64)) is not null then
    raise exception 'FAIL: 잘못된 토큰으로 요청이 조회됐습니다';
  end if;
end $$;

-- anon 직접 테이블 접근 차단
do $$
begin
  begin
    perform 1 from public.guest_requests limit 1;
    raise exception 'FAIL: anon이 guest_requests를 직접 조회했습니다';
  exception when insufficient_privilege then
    null;
  end;
end $$;

reset role;

-- 운영자 B는 A 요청을 볼 수 없다
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-00000000000b', 'role', 'authenticated')::text,
  true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.guest_requests) then
    raise exception 'FAIL: 운영자 B가 A 요청을 조회했습니다';
  end if;
end $$;

-- 운영자 B의 상태 변경 시도 차단
do $$
begin
  begin
    perform public.update_guest_request(
      (select id from public.guest_requests limit 1), 'completed', '');
    raise exception 'FAIL: 운영자 B가 A 요청 상태를 바꿨습니다';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
    null; -- '요청을 찾을 수 없습니다'가 정상
  end;
end $$;

reset role;

-- 운영자 A는 상태 전이 가능, 완료 후 되돌리기 차단
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-00000000000a', 'role', 'authenticated')::text,
  true);
set local role authenticated;
select (public.update_guest_request(id, 'in_progress', '확인 중입니다')).status
from public.guest_requests limit 1;
select (public.update_guest_request(id, 'completed', '조치했어요')).status
from public.guest_requests limit 1;
do $$
begin
  begin
    perform public.update_guest_request(
      (select id from public.guest_requests limit 1), 'received', '');
    raise exception 'FAIL: 완료된 요청이 되돌려졌습니다';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
    null;
  end;
end $$;

reset role;
rollback;

select '요청 RPC/RLS 테스트 통과' as result;
