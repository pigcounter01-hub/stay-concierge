-- 커뮤니티 자격 완화: 발행 숙소 → 등록 + 기본정보 완료 숙소.
-- 사용자가 숙소 등록을 마쳤는데도 발행 전이라 커뮤니티에서 막히던 문제 수정.
-- 기본정보(운영자 이름·주소 지역·핸드폰)가 있어야 거래 상대 확인이 되므로 그 조건은 유지한다.
begin;

create or replace function public.community_is_verified(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user_id is not null
    and exists (
      select 1 from public.profiles
      where id = p_user_id and suspended_at is null
    )
    and exists (
      select 1 from public.properties
      where owner_id = p_user_id
        and is_active = true
        and btrim(coalesce(operator_name, '')) <> ''
        and btrim(coalesce(address_area, '')) <> ''
        and btrim(coalesce(operator_phone, '')) <> ''
    );
$$;

create or replace function public.community_assert_verified()
returns uuid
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
  if public.is_operator_suspended(v_uid) then
    raise exception '정지된 계정은 커뮤니티를 이용할 수 없습니다.';
  end if;
  if not public.community_is_verified(v_uid) then
    raise exception '숙소를 등록하고 기본 정보(운영자 이름·주소·핸드폰)를 입력한 운영자만 이용할 수 있습니다.';
  end if;
  return v_uid;
end;
$$;

-- 기본 지역·주소·연락처는 자격을 갖춘 숙소 기준으로 채운다(발행 여부 무관).
create or replace function public.community_my_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_property public.properties;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;
  select * into v_property
  from public.properties
  where owner_id = v_uid
    and is_active = true
    and btrim(coalesce(operator_name, '')) <> ''
    and btrim(coalesce(address_area, '')) <> ''
    and btrim(coalesce(operator_phone, '')) <> ''
  order by published desc, created_at
  limit 1;
  return jsonb_build_object(
    'verified', public.community_is_verified(v_uid),
    'suspended', public.is_operator_suspended(v_uid),
    'published_property_count', (
      select count(*) from public.properties
      where owner_id = v_uid and published = true and is_active = true),
    'display_name', coalesce(
      (select display_name from public.profiles where id = v_uid), ''),
    'default_region', coalesce(v_property.address_area, ''),
    'default_address', trim(
      coalesce(v_property.address_detail, '')
      || ' ' || coalesce(v_property.unit_info, '')),
    'default_phone', coalesce(v_property.operator_phone, ''),
    'rating_average', (
      select round(avg(rating)::numeric, 1)
      from public.community_reviews where reviewee_id = v_uid),
    'rating_count', (
      select count(*) from public.community_reviews
      where reviewee_id = v_uid),
    'completed_count',
      (select count(*) from public.community_help_posts
        where status = 'completed'
          and (author_id = v_uid or matched_helper_id = v_uid))
      + (select count(*) from public.community_market_posts
        where status = 'completed'
          and (author_id = v_uid or buyer_id = v_uid))
  );
end;
$$;

commit;
