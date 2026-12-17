-- Stay Concierge LITE 게시판형 운영 화면 보완
-- 적용 순서: 20261217011000 적용 후 이 파일을 적용하고, 그 뒤 앱을 배포한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB에 적용 금지.
--
-- 내용:
-- 1. 주변 장소 추천 숙소당 최대 20곳 (DB 트리거로 강제)
-- 2. 대표사진 최대 5장 (배열 컬럼, 첫 장이 기존 단일 컬럼과 동기화)
--    - 기존 단일 대표사진은 배열 첫 장으로 옮긴다(하위 호환).
--    - cover_image_urls만 anon 조회 허용, 저장 경로는 비공개 유지.
--    - 마스터 수정·회원 탈퇴 경로 정리도 배열 기준으로 맞춘다.

-- ---------------------------------------------------------------------------
-- 1. 주변 장소 최대 20곳
-- ---------------------------------------------------------------------------
create or replace function public.enforce_local_place_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  -- 같은 숙소에 동시 등록이 몰려도 상한을 넘지 않게 숙소 행을 잠근다.
  perform 1 from public.properties where id = new.property_id for update;
  select count(*) into v_count
  from public.local_places
  where property_id = new.property_id;
  if v_count >= 20 then
    raise exception '주변 장소는 숙소당 최대 20곳까지 등록할 수 있어요.';
  end if;
  return new;
end;
$$;

drop trigger if exists local_places_enforce_limit on public.local_places;
create trigger local_places_enforce_limit
  before insert on public.local_places
  for each row execute function public.enforce_local_place_limit();

-- ---------------------------------------------------------------------------
-- 2. 대표사진 최대 5장
-- ---------------------------------------------------------------------------
alter table public.properties
  add column if not exists cover_image_urls text[] not null default '{}',
  add column if not exists cover_image_storage_paths text[] not null default '{}';

-- 기존 단일 대표사진을 배열 첫 장으로 옮긴다.
update public.properties
set cover_image_urls = array[cover_image_url],
    cover_image_storage_paths = array[cover_image_storage_path]
where cover_image_url <> ''
  and cardinality(cover_image_urls) = 0;

alter table public.properties
  drop constraint if exists properties_cover_image_urls_max,
  add constraint properties_cover_image_urls_max
    check (cardinality(cover_image_urls) <= 5),
  drop constraint if exists properties_cover_image_storage_paths_max,
  add constraint properties_cover_image_storage_paths_max
    check (cardinality(cover_image_storage_paths) <= 5);

-- 공개 안내는 사진 주소 목록만 읽는다. 저장 경로는 anon에 열지 않는다.
grant select (cover_image_urls) on public.properties to anon;
revoke select (cover_image_storage_paths) on public.properties from anon;

-- 배열·단일 컬럼·경로 소유권을 한 번에 검증한다.
-- - urls와 storage_paths는 길이가 같아야 한다(외부 URL 사진은 경로가 빈 값).
-- - 첫 장이 cover_image_url / cover_image_storage_path와 같아야 한다.
-- - 업로드 경로는 owner/property/cover 규칙과 주소 짝이 맞아야 한다.
create or replace function public.validate_cover_photo_path()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_index integer;
  v_path text;
  v_parts text[];
begin
  new.cover_image_urls := coalesce(new.cover_image_urls, '{}');
  new.cover_image_storage_paths := coalesce(new.cover_image_storage_paths, '{}');

  -- 배열이 비어 있고 단일 값만 있으면 첫 장으로 승격한다(구버전 클라이언트 호환).
  if cardinality(new.cover_image_urls) = 0
     and coalesce(new.cover_image_url, '') <> '' then
    new.cover_image_urls := array[new.cover_image_url];
    new.cover_image_storage_paths :=
      array[coalesce(new.cover_image_storage_path, '')];
  end if;

  if cardinality(new.cover_image_urls) > 5
     or cardinality(new.cover_image_storage_paths) > 5 then
    raise exception '대표사진은 최대 5장까지 올릴 수 있어요.';
  end if;
  if cardinality(new.cover_image_urls)
     <> cardinality(new.cover_image_storage_paths) then
    raise exception '대표사진 주소와 저장 경로 개수가 맞지 않습니다.';
  end if;

  -- 단일 컬럼은 항상 첫 장과 동기화한다.
  new.cover_image_url := coalesce(new.cover_image_urls[1], '');
  new.cover_image_storage_path := coalesce(new.cover_image_storage_paths[1], '');

  for v_index in 1 .. cardinality(new.cover_image_urls) loop
    if coalesce(trim(new.cover_image_urls[v_index]), '') = '' then
      raise exception '대표사진 주소가 비어 있습니다.';
    end if;
    v_path := coalesce(new.cover_image_storage_paths[v_index], '');
    if v_path = '' then
      continue;
    end if;
    if v_path !~
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/cover/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
    then
      raise exception '대표사진 경로 형식이 올바르지 않습니다.';
    end if;
    v_parts := string_to_array(v_path, '/');
    if v_parts[1] <> new.owner_id::text
       or v_parts[2] <> new.id::text
       or v_parts[3] <> 'cover' then
      raise exception '대표사진 경로가 숙소와 맞지 않습니다.';
    end if;
    if new.cover_image_urls[v_index] not like
         '%/storage/v1/object/public/guide-photos/' || v_path then
      raise exception '대표사진 주소와 저장 경로가 맞지 않습니다.';
    end if;
  end loop;

  return new;
end;
$$;

drop trigger if exists properties_validate_cover_photo_path
  on public.properties;
create trigger properties_validate_cover_photo_path
  before insert or update of
    owner_id, cover_image_url, cover_image_storage_path,
    cover_image_urls, cover_image_storage_paths
  on public.properties
  for each row execute function public.validate_cover_photo_path();

-- ---------------------------------------------------------------------------
-- 3. 마스터 숙소 수정: 대표사진 배열과 어긋나지 않게 한다.
--    마스터가 첫 장 주소를 그대로 두면 배열을 유지하고, 다른 주소로
--    바꾸면 그 주소 한 장으로 교체해 경로 기록을 비운다(파일은 운영자 정리).
-- ---------------------------------------------------------------------------
create or replace function public.master_update_property(
  p_property_id uuid,
  p_name text,
  p_type text,
  p_contact_guide text,
  p_cover_image_url text,
  p_published boolean,
  p_is_active boolean,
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
      is_active = coalesce(p_is_active, is_active)
  where id = p_property_id
  returning * into v_after;
  perform public.write_audit_log(
    'update_property', v_before.owner_id, p_property_id, 'property',
    p_property_id::text, v_reason, to_jsonb(v_before), to_jsonb(v_after)
  );
  return to_jsonb(v_after);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. 회원 탈퇴 시 대표사진 전 장의 경로를 함께 돌려준다.
-- ---------------------------------------------------------------------------
create or replace function public.prepare_account_deletion(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_paths jsonb;
  v_guide_paths jsonb;
  v_property_count integer;
begin
  select role into v_role from public.profiles where id = p_user_id;
  if v_role is null then
    raise exception '계정을 찾을 수 없습니다.';
  end if;
  if v_role = 'master' then
    raise exception '마스터 계정은 탈퇴할 수 없습니다. 권한을 넘긴 뒤 서버에서 처리해 주세요.';
  end if;
  if exists (select 1 from public.audit_logs where actor_id = p_user_id) then
    raise exception '감사 로그 작성 이력이 있는 계정은 탈퇴할 수 없습니다. 운영자에게 문의해 주세요.';
  end if;

  update public.properties
  set published = false, is_active = false
  where owner_id = p_user_id;

  select count(*) into v_property_count
  from public.properties where owner_id = p_user_id;

  select coalesce(jsonb_agg(a.storage_path), '[]'::jsonb) into v_paths
  from public.attachments a
  join public.properties p on p.id = a.property_id
  where p.owner_id = p_user_id;

  select coalesce(jsonb_agg(path), '[]'::jsonb) into v_guide_paths
  from (
    select c.image_storage_path as path
    from public.content_items c
    join public.properties p on p.id = c.property_id
    where p.owner_id = p_user_id
      and c.image_storage_path <> ''
    union all
    select cover_path as path
    from public.properties p
    cross join lateral unnest(p.cover_image_storage_paths) as cover_path
    where p.owner_id = p_user_id
      and cover_path <> ''
  ) guide_paths;

  return jsonb_build_object(
    'storage_paths', v_paths,
    'guide_storage_paths', v_guide_paths,
    'property_count', v_property_count
  );
end;
$$;

revoke execute on function public.prepare_account_deletion(uuid)
  from public, anon, authenticated;
grant execute on function public.prepare_account_deletion(uuid) to service_role;
