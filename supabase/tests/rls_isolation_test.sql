-- 운영자 A/B 격리 검증 스크립트
-- 실행 조건: 새 Supabase 프로젝트에 20261217000000_week1_init.sql 적용 후,
-- SQL Editor에서 실행한다. 전체가 트랜잭션으로 롤백되어 데이터가 남지 않는다.
-- auth.users에 테스트 사용자 2명을 먼저 만들어야 하며, 아래 UUID를 실제 값으로 바꾼다.
-- (2026-12-17 기준: 새 프로젝트가 없어 아직 실행하지 못함)

begin;

-- TODO: 실제 테스트 사용자 UUID로 교체
-- \set operator_a '00000000-0000-0000-0000-00000000000a'
-- \set operator_b '00000000-0000-0000-0000-00000000000b'

-- 운영자 A로 숙소 생성
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-00000000000a', 'role', 'authenticated')::text,
  true);
set local role authenticated;

insert into public.properties (owner_id, name, type, public_slug)
values ('00000000-0000-0000-0000-00000000000a', 'A 숙소', '원룸', 'a-test-room');

-- 운영자 B로 전환: A 숙소가 보이면 실패
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-00000000000b', 'role', 'authenticated')::text,
  true);

do $$
begin
  if exists (select 1 from public.properties where public_slug = 'a-test-room') then
    raise exception 'FAIL: 운영자 B가 A 숙소를 조회할 수 있습니다';
  end if;
end $$;

-- B가 A 숙소를 수정하려 하면 0행이어야 한다
do $$
declare
  updated integer;
begin
  update public.properties set name = '탈취' where public_slug = 'a-test-room';
  get diagnostics updated = row_count;
  if updated <> 0 then
    raise exception 'FAIL: 운영자 B가 A 숙소를 수정했습니다';
  end if;
end $$;

-- B가 자기 role을 master로 올리려 하면 실패해야 한다
do $$
begin
  begin
    update public.profiles set role = 'master'
    where id = '00000000-0000-0000-0000-00000000000b';
    raise exception 'FAIL: 역할 상승이 허용됐습니다';
  exception
    when insufficient_privilege or check_violation then
      null; -- RLS with check 위반이 정상
  end;
end $$;

reset role;
rollback;

select 'RLS 격리 테스트 통과' as result;
