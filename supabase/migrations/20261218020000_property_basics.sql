-- Stay Concierge 숙소 기본 정보 확장
-- 근거: docs/property-basics-research.md (Airbnb·삼삼엠투·가이드북 서비스 분석)
-- 주소·연락처는 기본 비공개다. anon에는 새 컬럼 권한을 주지 않고,
-- 공개 조회 RPC가 운영자가 공개를 켠 값만 골라 돌려준다.
-- 층/호수(unit_info)는 공개 여부와 무관하게 공개 안내에 나가지 않는다.
-- 재실행 안전: 앞부분이 이미 적용된 상태에서도 파일 전체를 다시 실행할 수 있다.
-- (add column if not exists, drop/create, create or replace, revoke/grant 반복 가능)
-- 관리자 목록 반환 컬럼 주의: 인증 이메일은 operator_email,
-- 숙소 연락 이메일은 contact_email로 구분한다(같은 이름 중복 시 42P13 오류).

begin;

alter table public.properties
  add column if not exists operator_name text not null default ''
    check (char_length(operator_name) <= 40),
  add column if not exists address_area text not null default ''
    check (char_length(address_area) <= 120),
  add column if not exists address_detail text not null default ''
    check (char_length(address_detail) <= 120),
  add column if not exists unit_info text not null default ''
    check (char_length(unit_info) <= 40),
  add column if not exists operator_phone text not null default ''
    check (char_length(operator_phone) <= 30),
  add column if not exists operator_email text not null default ''
    check (char_length(operator_email) <= 120),
  add column if not exists check_in_time text not null default ''
    check (check_in_time = '' or check_in_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  add column if not exists check_out_time text not null default ''
    check (check_out_time = '' or check_out_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  add column if not exists max_guests integer
    check (max_guests is null or max_guests between 1 and 50),
  add column if not exists show_address_public boolean not null default false,
  add column if not exists show_contact_public boolean not null default false;

-- 비공개 기본 정보는 anon 조회 금지 (실수로 부여됐어도 회수한다).
revoke select (
  operator_name, address_area, address_detail, unit_info,
  operator_phone, operator_email, check_in_time, check_out_time,
  max_guests, show_address_public, show_contact_public
) on public.properties from anon;

-- ---------------------------------------------------------------------------
-- 공개 기본 정보 조회: 발행·활성·미정지 숙소만, 공개 선택된 값만 반환.
-- 체크인/체크아웃 시간과 최대 인원은 안내 정보라 공개한다.
-- ---------------------------------------------------------------------------
create or replace function public.get_public_property_basics(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  select jsonb_build_object(
    'operator_name', case when p.show_contact_public then p.operator_name else '' end,
    'address', case
      when p.show_address_public
        then trim(p.address_area || ' ' || p.address_detail)
      else ''
    end,
    'operator_phone', case when p.show_contact_public then p.operator_phone else '' end,
    'operator_email', case when p.show_contact_public then p.operator_email else '' end,
    'check_in_time', p.check_in_time,
    'check_out_time', p.check_out_time,
    'max_guests', p.max_guests
  )
  into v_result
  from public.properties p
  join public.profiles pr on pr.id = p.owner_id
  where p.public_slug = p_slug
    and p.published = true
    and p.is_active = true
    and pr.suspended_at is null;
  return v_result;
end;
$$;

revoke execute on function public.get_public_property_basics(text) from public;
grant execute on function public.get_public_property_basics(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 관리자 전체 숙소 목록: 기본 정보 컬럼 추가 (반환 타입 변경이라 재생성)
-- ---------------------------------------------------------------------------
drop function if exists public.master_list_properties(text, integer);
create function public.master_list_properties(
  p_search text default '',
  p_limit integer default 200
)
returns table (
  id uuid,
  owner_id uuid,
  operator_email text,
  name text,
  type text,
  public_slug text,
  contact_guide text,
  cover_image_url text,
  cover_image_storage_path text,
  cover_image_urls text[],
  cover_image_storage_paths text[],
  published boolean,
  is_active boolean,
  checkout_items jsonb,
  review_url text,
  operator_name text,
  address_area text,
  address_detail text,
  unit_info text,
  operator_phone text,
  contact_email text,
  check_in_time text,
  check_out_time text,
  max_guests integer,
  show_address_public boolean,
  show_contact_public boolean,
  created_at timestamptz,
  unprocessed_requests bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.require_master_aal2();
  return query
  select
    p.id,
    p.owner_id,
    coalesce(u.email, ''),
    p.name,
    p.type,
    p.public_slug,
    p.contact_guide,
    p.cover_image_url,
    p.cover_image_storage_path,
    p.cover_image_urls,
    p.cover_image_storage_paths,
    p.published,
    p.is_active,
    p.checkout_items,
    p.review_url,
    p.operator_name,
    p.address_area,
    p.address_detail,
    p.unit_info,
    p.operator_phone,
    p.operator_email,
    p.check_in_time,
    p.check_out_time,
    p.max_guests,
    p.show_address_public,
    p.show_contact_public,
    p.created_at,
    (select count(*) from public.guest_requests r
      where r.property_id = p.id and r.status <> 'completed')
  from public.properties p
  left join auth.users u on u.id = p.owner_id
  where coalesce(trim(p_search), '') = ''
    or p.name ilike '%' || trim(p_search) || '%'
    or coalesce(u.email, '') ilike '%' || trim(p_search) || '%'
    or p.public_slug ilike '%' || trim(p_search) || '%'
    or p.operator_name ilike '%' || trim(p_search) || '%'
    or p.address_area ilike '%' || trim(p_search) || '%'
  order by p.created_at desc
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
end;
$$;

revoke execute on function public.master_list_properties(text, integer) from public, anon;
grant execute on function public.master_list_properties(text, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 관리자 운영자 상세: 숙소 목록에 기본 정보 포함
-- ---------------------------------------------------------------------------
create or replace function public.master_get_operator(
  p_operator_id uuid,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  perform public.require_master_aal2();
  select jsonb_build_object(
    'operator', jsonb_build_object(
      'id', pr.id,
      'email', coalesce(u.email, ''),
      'display_name', pr.display_name,
      'role', pr.role,
      'created_at', pr.created_at
    ),
    'subscription', case when s.id is null then null else jsonb_build_object(
      'status', s.status,
      'expires_at', s.expires_at,
      'property_limit', s.property_limit,
      'updated_at', s.updated_at
    ) end,
    'settings', case when os.owner_id is null then null else jsonb_build_object(
      'notification_email', os.notification_email,
      'email_notifications_enabled', os.email_notifications_enabled
    ) end,
    'properties', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'name', p.name,
        'type', p.type,
        'public_slug', p.public_slug,
        'contact_guide', p.contact_guide,
        'cover_image_url', p.cover_image_url,
        'cover_image_storage_path', p.cover_image_storage_path,
        'cover_image_urls', p.cover_image_urls,
        'cover_image_storage_paths', p.cover_image_storage_paths,
        'published', p.published,
        'is_active', p.is_active,
        'checkout_items', p.checkout_items,
        'review_url', p.review_url,
        'operator_name', p.operator_name,
        'address_area', p.address_area,
        'address_detail', p.address_detail,
        'unit_info', p.unit_info,
        'operator_phone', p.operator_phone,
        'operator_email', p.operator_email,
        'check_in_time', p.check_in_time,
        'check_out_time', p.check_out_time,
        'max_guests', p.max_guests,
        'show_address_public', p.show_address_public,
        'show_contact_public', p.show_contact_public,
        'created_at', p.created_at,
        'unprocessed_requests', (
          select count(*) from public.guest_requests r
          where r.property_id = p.id and r.status <> 'completed'
        )
      ) order by p.created_at)
      from public.properties p
      where p.owner_id = pr.id
    ), '[]'::jsonb)
  )
  into v_result
  from public.profiles pr
  left join auth.users u on u.id = pr.id
  left join public.subscriptions s on s.owner_id = pr.id
  left join public.operator_settings os on os.owner_id = pr.id
  where pr.id = p_operator_id;
  if v_result is null then
    raise exception '운영자를 찾을 수 없습니다.';
  end if;
  perform public.write_audit_log(
    'view_operator', p_operator_id, null, 'operator',
    p_operator_id::text, trim(coalesce(p_reason, '')), null, null
  );
  return v_result;
end;
$$;

revoke execute on function public.master_get_operator(uuid, text) from public, anon;
grant execute on function public.master_get_operator(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 관리자 숙소 수정: 기본 정보까지 함께 수정 (기존 시그니처 교체)
-- ---------------------------------------------------------------------------
drop function if exists public.master_update_property(
  uuid, text, text, text, text, boolean, boolean, text
);
drop function if exists public.master_update_property(
  uuid, text, text, text, text, boolean, boolean,
  text, text, text, text, text, text, text, text, integer, boolean, boolean, text
);
create function public.master_update_property(
  p_property_id uuid,
  p_name text,
  p_type text,
  p_contact_guide text,
  p_cover_image_url text,
  p_published boolean,
  p_is_active boolean,
  p_operator_name text,
  p_address_area text,
  p_address_detail text,
  p_unit_info text,
  p_operator_phone text,
  p_operator_email text,
  p_check_in_time text,
  p_check_out_time text,
  p_max_guests integer,
  p_show_address_public boolean,
  p_show_contact_public boolean,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text := public.require_reason(p_reason);
  v_before public.properties%rowtype;
  v_after public.properties%rowtype;
  v_keep_photos boolean;
begin
  perform public.require_master_aal2();
  if char_length(trim(coalesce(p_name, ''))) not between 1 and 60 then
    raise exception '숙소명은 1~60자로 입력해 주세요.';
  end if;
  if p_type not in ('원룸', '오피스텔', '투룸', '레지던스') then
    raise exception '숙소 유형이 올바르지 않습니다.';
  end if;
  if char_length(coalesce(p_operator_name, '')) > 40
    or char_length(coalesce(p_address_area, '')) > 120
    or char_length(coalesce(p_address_detail, '')) > 120
    or char_length(coalesce(p_unit_info, '')) > 40
    or char_length(coalesce(p_operator_phone, '')) > 30
    or char_length(coalesce(p_operator_email, '')) > 120 then
    raise exception '기본 정보 길이가 허용 범위를 넘었습니다.';
  end if;
  if coalesce(p_check_in_time, '') <> ''
    and p_check_in_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    raise exception '체크인 시간 형식이 올바르지 않습니다.';
  end if;
  if coalesce(p_check_out_time, '') <> ''
    and p_check_out_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    raise exception '체크아웃 시간 형식이 올바르지 않습니다.';
  end if;
  if p_max_guests is not null and p_max_guests not between 1 and 50 then
    raise exception '최대 인원은 1~50명으로 입력해 주세요.';
  end if;
  select * into v_before from public.properties where id = p_property_id for update;
  if not found then
    raise exception '숙소를 찾을 수 없습니다.';
  end if;
  v_keep_photos :=
    coalesce(p_cover_image_url, '') = coalesce(v_before.cover_image_urls[1], '');
  update public.properties
  set name = trim(p_name),
      type = p_type,
      contact_guide = coalesce(p_contact_guide, ''),
      cover_image_url = coalesce(p_cover_image_url, ''),
      cover_image_storage_path = case
        when v_keep_photos then v_before.cover_image_storage_path
        else ''
      end,
      cover_image_urls = case
        when v_keep_photos then v_before.cover_image_urls
        when coalesce(p_cover_image_url, '') = '' then '{}'::text[]
        else array[p_cover_image_url]
      end,
      cover_image_storage_paths = case
        when v_keep_photos then v_before.cover_image_storage_paths
        when coalesce(p_cover_image_url, '') = '' then '{}'::text[]
        else array['']
      end,
      published = coalesce(p_published, published),
      is_active = coalesce(p_is_active, is_active),
      operator_name = coalesce(p_operator_name, ''),
      address_area = coalesce(p_address_area, ''),
      address_detail = coalesce(p_address_detail, ''),
      unit_info = coalesce(p_unit_info, ''),
      operator_phone = coalesce(p_operator_phone, ''),
      operator_email = coalesce(p_operator_email, ''),
      check_in_time = coalesce(p_check_in_time, ''),
      check_out_time = coalesce(p_check_out_time, ''),
      max_guests = p_max_guests,
      show_address_public = coalesce(p_show_address_public, false),
      show_contact_public = coalesce(p_show_contact_public, false)
  where id = p_property_id
  returning * into v_after;
  perform public.write_audit_log(
    'update_property', v_before.owner_id, p_property_id, 'property',
    p_property_id::text, v_reason, to_jsonb(v_before), to_jsonb(v_after)
  );
  return to_jsonb(v_after);
end;
$$;

revoke execute on function public.master_update_property(
  uuid, text, text, text, text, boolean, boolean,
  text, text, text, text, text, text, text, text, integer, boolean, boolean, text
) from public, anon;
grant execute on function public.master_update_property(
  uuid, text, text, text, text, boolean, boolean,
  text, text, text, text, text, text, text, text, integer, boolean, boolean, text
) to authenticated;

commit;
