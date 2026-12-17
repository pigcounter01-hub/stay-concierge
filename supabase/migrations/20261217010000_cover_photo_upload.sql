-- Stay Concierge LITE 숙소 대표사진 직접 업로드
-- 적용 순서: 20261217009000 적용 후 이 파일을 적용하고, 그 뒤 앱을 배포한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB에 적용 금지.
--
-- 보안 판단:
-- - 대표사진은 안내 사진과 같은 공개 버킷 guide-photos를 쓴다.
--   공개 안내 상단에 로그인 없이 보여야 하므로 파일 URL을 아는 사람은
--   발행 여부와 무관하게 사진을 볼 수 있다. 경로는 UUID 조합이라
--   추측은 어렵지만, 민감한 사진은 올리지 않는 전제다.
-- - 경로 규칙은 owner_id/property_id/cover/file_id.ext 로,
--   안내 사진(owner/property/content/file)과 세 번째 구간으로 구분한다.
-- - 업로드·수정·삭제는 본인 숙소만 가능하고, 정지된 운영자는
--   새 업로드·수정을 할 수 없지만 삭제 정리는 할 수 있다.
-- - 비활성화는 되돌릴 수 있는 상태라 파일을 지우지 않는다.
--   공개 안내는 is_active=false인 숙소를 보여주지 않으므로 노출은 막힌다.
--   파일 정리는 교체·삭제·회원 탈퇴 때 한다.

-- 1. 업로드 파일 경로를 숙소 행에 기록한다.
--    외부 URL 대표사진은 빈 값이며, 교체·삭제 정리 대상이 아니다.
alter table public.properties
  add column if not exists cover_image_storage_path text not null default ''
    check (
      cover_image_storage_path = ''
      or cover_image_storage_path ~
        '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/cover/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
    );

-- cover_image_storage_path는 공개 조회에 필요 없으므로 anon 권한을 주지 않는다.
revoke select (cover_image_storage_path) on public.properties from anon;

-- 경로가 실제 소유자·숙소와 어긋난 행을 막는다.
-- 다른 운영자 파일을 자기 숙소 대표사진에 연결해 삭제 정리를
-- 악용하는 경우를 차단한다.
create or replace function public.validate_cover_photo_path()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_parts text[];
begin
  if coalesce(new.cover_image_storage_path, '') = '' then
    return new;
  end if;

  v_parts := string_to_array(new.cover_image_storage_path, '/');
  if array_length(v_parts, 1) <> 4
     or v_parts[1] <> new.owner_id::text
     or v_parts[2] <> new.id::text
     or v_parts[3] <> 'cover' then
    raise exception '대표사진 경로가 숙소와 맞지 않습니다.';
  end if;

  if new.cover_image_url not like
       '%/storage/v1/object/public/guide-photos/' || new.cover_image_storage_path then
    raise exception '대표사진 주소와 저장 경로가 맞지 않습니다.';
  end if;

  return new;
end;
$$;

drop trigger if exists properties_validate_cover_photo_path
  on public.properties;
create trigger properties_validate_cover_photo_path
  before insert or update of owner_id, cover_image_url, cover_image_storage_path
  on public.properties
  for each row execute function public.validate_cover_photo_path();

-- 2. 버킷 설정은 안내 사진과 동일하게 유지한다(멱등).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'guide-photos',
  'guide-photos',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = true,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

-- 3. 경로 소유권 확인 함수를 대표사진 경로까지 넓힌다.
--    기존 안내 사진 경로 판정은 그대로 두고 cover 구간을 추가한다.
--    p_require_content는 안내 사진에만 적용된다.
create or replace function public.can_manage_guide_photo(
  p_name text,
  p_require_active boolean default true,
  p_require_content boolean default true
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.properties p
    where auth.uid() is not null
      and (storage.foldername(p_name))[1] = auth.uid()::text
      and (storage.foldername(p_name))[2] = p.id::text
      and p.owner_id = auth.uid()
      and (
        not p_require_active
        or not public.is_operator_suspended(p.owner_id)
      )
      and (
        -- 숙소 대표사진: owner/property/cover/file.ext
        p_name ~
          '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/cover/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
        or (
          -- 안내 사진: owner/property/content/file.ext
          p_name ~
            '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
          and (
            not p_require_content
            or exists (
              select 1
              from public.content_items c
              where c.property_id = p.id
                and (storage.foldername(p_name))[3] = c.id::text
            )
          )
        )
      )
  );
$$;

revoke execute on function public.can_manage_guide_photo(text, boolean, boolean)
  from public, anon;
grant execute on function public.can_manage_guide_photo(text, boolean, boolean)
  to authenticated;

-- Storage 정책(guide_photos_select/insert/update/delete)은
-- can_manage_guide_photo를 호출하므로 그대로 대표사진에도 적용된다.

-- 4. 마스터 숙소 수정이 대표사진 경로와 어긋나지 않게 한다.
--    마스터가 cover_image_url을 업로드 주소와 다르게 바꾸면
--    저장 경로 기록을 비워, 운영자 교체·삭제 정리가 엉뚱한 파일을
--    지우지 않게 한다. 파일 자체는 운영자가 정리할 수 있게 남긴다.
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
  update public.properties
  set name = trim(p_name),
      type = p_type,
      contact_guide = coalesce(p_contact_guide, ''),
      cover_image_url = coalesce(p_cover_image_url, ''),
      cover_image_storage_path = case
        when v_before.cover_image_storage_path <> ''
         and coalesce(p_cover_image_url, '') like
             '%/storage/v1/object/public/guide-photos/' || v_before.cover_image_storage_path
        then v_before.cover_image_storage_path
        else ''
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

-- 5. 회원 탈퇴 시 대표사진도 함께 지울 수 있게 경로 목록을 넓힌다.
--    guide_storage_paths에 안내 사진과 대표사진을 함께 담는다.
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
    select p.cover_image_storage_path as path
    from public.properties p
    where p.owner_id = p_user_id
      and p.cover_image_storage_path <> ''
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
