-- 지점 구조 + 커뮤니티 등록 수정(20261219090000) 검증 스크립트
-- 실행 조건: 20261219090000 적용 후 개발 DB에서만 실행. 운영 DB 실행 금지.
-- 합격 기준: 기본 지점 자동 배정, 남의 지점 차단, 지점 삭제 시 기본 지점 이동,
--   미발행+기본정보 완료 숙소로 긴급 도움 글 등록 가능, anon 권한 없음.

begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'brn-a@example.invalid'),
  ('00000000-0000-0000-0000-0000000000d2', 'brn-b@example.invalid');

-- A: 미발행이지만 기본정보 완료 숙소. 지점을 안 고르면 기본 지점 자동 배정.
insert into public.properties
  (id, owner_id, name, type, public_slug, published, is_active,
   operator_name, address_area, operator_phone)
values
  ('00000000-0000-0000-0000-0000000000d3',
   '00000000-0000-0000-0000-0000000000d1',
   '지점 테스트 A', '원룸', 'brn-test-a', false, true,
   '테스트 운영자', '서울 마포구 연남동', '010-1111-1111');

do $$
declare
  v_branch uuid;
  v_post uuid;
begin
  select branch_id into v_branch from public.properties
  where id = '00000000-0000-0000-0000-0000000000d3';
  if v_branch is null then
    raise exception 'FAIL: 기본 지점이 자동 배정되지 않음';
  end if;
  if not exists (
    select 1 from public.branches
    where id = v_branch and is_default
      and owner_id = '00000000-0000-0000-0000-0000000000d1'
  ) then
    raise exception 'FAIL: 자동 배정된 지점이 기본 지점이 아님';
  end if;

  -- 남의 지점 배정 차단
  insert into public.branches (id, owner_id, name, sort_order, is_default)
  values ('00000000-0000-0000-0000-0000000000d4',
          '00000000-0000-0000-0000-0000000000d2', 'B 지점', 0, true);
  begin
    update public.properties
    set branch_id = '00000000-0000-0000-0000-0000000000d4'
    where id = '00000000-0000-0000-0000-0000000000d3';
    raise exception 'FAIL: 남의 지점 배정이 막히지 않음';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;

  -- 미발행 숙소로도 긴급 도움 글 등록 가능 (이번 버그 수정)
  perform set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000d1',
                      'role', 'authenticated')::text, true);
  v_post := public.community_create_help(
    '00000000-0000-0000-0000-0000000000d3', 'doorlock',
    '서울 마포구 연남동', '도어락이 안 열려요. 현장 확인 부탁드립니다.',
    50000, now() + interval '1 hour', '연남로 1길 1 101호', '010-1111-1111');
  if v_post is null then
    raise exception 'FAIL: 미발행 숙소 긴급 도움 글 등록 실패';
  end if;

  -- 지점 삭제 시 숙소는 새 기본 지점으로 이동한다
  delete from public.branches where id = v_branch;
  if not exists (
    select 1 from public.properties p
    join public.branches b on b.id = p.branch_id
    where p.id = '00000000-0000-0000-0000-0000000000d3'
      and b.is_default and b.id <> v_branch
  ) then
    raise exception 'FAIL: 지점 삭제 후 숙소가 기본 지점으로 이동하지 않음';
  end if;

  -- anon은 branches에 권한이 없어야 한다
  if has_table_privilege('anon', 'public.branches', 'select')
     or has_column_privilege('anon', 'public.properties', 'branch_id', 'select')
  then
    raise exception 'FAIL: anon에 지점 권한이 있음';
  end if;
end;
$$;

rollback;
