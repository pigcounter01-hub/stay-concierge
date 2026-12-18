-- 숙소 기본 정보 검증
-- 실행 조건: 20261218020000_property_basics.sql 적용 후 개발 DB에서만 실행.
-- 전체 트랜잭션 롤백으로 데이터가 남지 않는다.

begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000f1', 'basics-operator@example.invalid', '{}'::jsonb);

insert into public.properties (
  id, owner_id, name, type, public_slug, published, is_active,
  operator_name, address_area, address_detail, unit_info,
  operator_phone, operator_email, check_in_time, check_out_time, max_guests,
  show_address_public, show_contact_public
) values (
  '00000000-0000-0000-0000-0000000000f2',
  '00000000-0000-0000-0000-0000000000f1',
  '기본정보 테스트 숙소', '원룸', 'basics-test', true, true,
  '김운영', '서울특별시 마포구 연남동', '연남로 12길 3', '3층 302호',
  '010-1234-5678', 'host@example.invalid', '15:00', '11:00', 2,
  false, false
);

do $$
declare
  v_basics jsonb;
begin
  -- 기본 비공개: 주소·연락처는 가려지고 시간·인원만 공개된다.
  v_basics := public.get_public_property_basics('basics-test');
  if v_basics is null then
    raise exception 'FAIL: 공개 기본 정보가 비어 있습니다.';
  end if;
  if v_basics->>'address' <> '' or v_basics->>'operator_phone' <> ''
    or v_basics->>'operator_name' <> '' then
    raise exception 'FAIL: 비공개 주소·연락처가 공개 조회에 새어 나갑니다: %', v_basics;
  end if;
  if v_basics->>'check_in_time' <> '15:00'
    or (v_basics->>'max_guests')::integer <> 2 then
    raise exception 'FAIL: 체크인 시간·최대 인원이 공개되지 않습니다: %', v_basics;
  end if;

  -- 공개를 켜면 주소·연락처가 나가되 층/호수는 빠진다.
  update public.properties
  set show_address_public = true, show_contact_public = true
  where id = '00000000-0000-0000-0000-0000000000f2';
  v_basics := public.get_public_property_basics('basics-test');
  if v_basics->>'address' <> '서울특별시 마포구 연남동 연남로 12길 3' then
    raise exception 'FAIL: 공개 주소가 올바르지 않습니다: %', v_basics;
  end if;
  if v_basics::text like '%302호%' then
    raise exception 'FAIL: 층/호수가 공개 조회에 포함됐습니다: %', v_basics;
  end if;
  if v_basics->>'operator_phone' <> '010-1234-5678' then
    raise exception 'FAIL: 공개 연락처가 올바르지 않습니다: %', v_basics;
  end if;

  -- 미발행 숙소는 공개 조회에서 빠진다.
  update public.properties set published = false
  where id = '00000000-0000-0000-0000-0000000000f2';
  if public.get_public_property_basics('basics-test') is not null then
    raise exception 'FAIL: 미발행 숙소 기본 정보가 공개됩니다.';
  end if;
end;
$$;

-- anon은 비공개 컬럼을 직접 조회할 수 없어야 한다.
set local role anon;
do $$
begin
  begin
    perform operator_phone from public.properties limit 1;
    raise exception 'FAIL: anon이 operator_phone을 조회할 수 있습니다.';
  exception
    when insufficient_privilege then
      null; -- 기대한 차단
  end;
end;
$$;
reset role;

rollback;

select 'property_basics_test 통과' as result;
