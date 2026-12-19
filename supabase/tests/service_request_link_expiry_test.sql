-- 부가서비스 확인 링크 만료·폐기(20261219020000) 검증 스크립트
-- 실행 조건: 20261219020000_service_request_link_expiry.sql 적용 후 개발 DB에서만 실행.
-- 전체 트랜잭션 롤백으로 데이터가 남지 않는다. 운영 DB에서 실행 금지.
-- 합격 기준: 신청 시 30일 만료 부여, 만료·폐기 후 조회 불가,
--   타 운영자 폐기 차단, 본인 폐기 후 재폐기해도 오류 없음.

begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'svc-link-a@example.invalid'),
  ('00000000-0000-0000-0000-0000000000d2', 'svc-link-b@example.invalid');

insert into public.properties
  (id, owner_id, name, type, public_slug, published, is_active)
values
  ('00000000-0000-0000-0000-0000000000d3',
   '00000000-0000-0000-0000-0000000000d1',
   '링크 만료 숙소', '원룸', 'svc-link-room', true, true);

insert into public.service_items
  (id, property_id, name, price_krw, payment_guide, is_active, sort_order)
values
  ('00000000-0000-0000-0000-0000000000d4',
   '00000000-0000-0000-0000-0000000000d3',
   '추가 침구', 5000, '', true, 1);

create temp table svc_link_ctx (key text primary key, value text);
grant all on svc_link_ctx to anon, authenticated, service_role;

-- 게스트(anon): 신청하면 확인 링크가 30일 만료로 발급된다
set local role anon;
do $$
declare
  v_submitted record;
  v_status jsonb;
begin
  select * into v_submitted from public.submit_service_request(
    'svc-link-room', '00000000-0000-0000-0000-0000000000d4',
    '김손님', '', 'svc-link-idem-1');
  if v_submitted.token is null then
    raise exception 'FAIL: 신청 토큰이 발급되지 않았습니다';
  end if;
  insert into svc_link_ctx values ('request_id', v_submitted.id::text);
  insert into svc_link_ctx values ('token', v_submitted.token);

  v_status := public.get_service_request('svc-link-room', v_submitted.token);
  if v_status is null or v_status ->> 'expires_at' is null then
    raise exception 'FAIL: 확인 링크 만료 시각이 조회에 없습니다: %', v_status;
  end if;
  if (v_status ->> 'expires_at')::timestamptz
       not between now() + interval '29 days' and now() + interval '31 days' then
    raise exception 'FAIL: 만료가 신청 후 30일이 아닙니다: %', v_status ->> 'expires_at';
  end if;
end $$;
reset role;

-- 만료 시각을 과거로 옮기면 같은 토큰으로 조회할 수 없다
update public.service_requests
set expires_at = now() - interval '1 minute'
where id = (select value::uuid from svc_link_ctx where key = 'request_id');

set local role anon;
do $$
begin
  if public.get_service_request(
       'svc-link-room',
       (select value from svc_link_ctx where key = 'token')) is not null then
    raise exception 'FAIL: 만료된 확인 링크로 신청이 조회됐습니다';
  end if;
end $$;
reset role;

update public.service_requests
set expires_at = now() + interval '30 days'
where id = (select value::uuid from svc_link_ctx where key = 'request_id');

-- 타 운영자 B는 폐기할 수 없다
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000d2',
                    'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  begin
    perform public.revoke_service_request(
      (select value::uuid from svc_link_ctx where key = 'request_id'));
    raise exception 'FAIL: 타 운영자가 확인 링크를 폐기했습니다';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
    null;
  end;
end $$;
reset role;

-- 본인 운영자 A가 폐기하면 조회 불가, 다시 폐기해도 오류가 없다
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000d1',
                    'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  v_id uuid := (select value::uuid from svc_link_ctx where key = 'request_id');
begin
  if not public.revoke_service_request(v_id) then
    raise exception 'FAIL: 본인 폐기가 실패했습니다';
  end if;
  if not public.revoke_service_request(v_id) then
    raise exception 'FAIL: 재폐기가 실패했습니다';
  end if;
end $$;
reset role;

set local role anon;
do $$
begin
  if public.get_service_request(
       'svc-link-room',
       (select value from svc_link_ctx where key = 'token')) is not null then
    raise exception 'FAIL: 폐기된 확인 링크로 신청이 조회됐습니다';
  end if;
end $$;
reset role;

select 'service_request_link_expiry_test: PASS' as result;

rollback;
