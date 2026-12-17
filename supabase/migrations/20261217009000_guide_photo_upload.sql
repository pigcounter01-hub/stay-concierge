-- Stay Concierge LITE 안내 사진 직접 업로드
-- 적용 순서: 20261217008000 적용 후 이 파일을 적용하고, 그 뒤 앱을 배포한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB에 적용 금지.
--
-- 보안 판단:
-- - guide-photos는 공개 안내에서 로그인 없이 보여야 해서 public 버킷이다.
--   즉 파일 URL을 아는 사람은 안내 발행·검수 여부와 무관하게 사진을 볼 수 있다.
--   경로는 UUID 조합이라 추측은 어렵지만, 민감한 사진은 올리지 않는 전제다.
-- - anon select 정책은 만들지 않는다. 공개 URL로 개별 파일은 열리지만
--   Storage API로 버킷 목록을 열람하는 경로는 열지 않는다.
-- - 업로드·수정·삭제는 authenticated 본인만 가능하고, 경로의
--   owner_id/property_id/content_id가 실제 소유 관계와 맞아야 한다.
-- - 정지된 운영자는 새 업로드·수정을 할 수 없지만, 정리는 할 수 있게 삭제는 허용한다.

-- 1. 업로드 파일 경로를 안내 행에 기록한다.
--    외부 URL 사진은 빈 값이며, 교체·삭제 정리 대상이 아니다.
alter table public.content_items
  add column if not exists image_storage_path text not null default ''
    check (
      image_storage_path = ''
      or image_storage_path ~
        '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
    );

-- image_storage_path는 공개 조회에 필요 없으므로 anon 권한을 주지 않는다.
revoke select (image_storage_path) on public.content_items from anon;

-- 경로가 실제 소유자·숙소·안내와 어긋난 행을 막는다.
-- 다른 운영자 파일을 자기 안내에 연결해 삭제 정리를 악용하는 경우를 차단한다.
create or replace function public.validate_guide_photo_path()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_id uuid;
  v_parts text[];
begin
  if coalesce(new.image_storage_path, '') = '' then
    return new;
  end if;

  select owner_id into v_owner_id
  from public.properties
  where id = new.property_id;

  v_parts := string_to_array(new.image_storage_path, '/');
  if v_owner_id is null
     or array_length(v_parts, 1) <> 4
     or v_parts[1] <> v_owner_id::text
     or v_parts[2] <> new.property_id::text
     or v_parts[3] <> new.id::text then
    raise exception '안내 사진 경로가 숙소·안내와 맞지 않습니다.';
  end if;

  if new.image_url not like
       '%/storage/v1/object/public/guide-photos/' || new.image_storage_path then
    raise exception '안내 사진 주소와 저장 경로가 맞지 않습니다.';
  end if;

  return new;
end;
$$;

drop trigger if exists content_items_validate_guide_photo_path
  on public.content_items;
create trigger content_items_validate_guide_photo_path
  before insert or update of property_id, image_url, image_storage_path
  on public.content_items
  for each row execute function public.validate_guide_photo_path();

-- 2. 공개 안내 사진 버킷: 압축 후 5MB, JPEG/PNG/WebP만.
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

-- 3. 경로 소유권 확인 함수.
--    p_require_active=true면 정지된 운영자를 막는다(업로드·수정용).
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
    left join public.content_items c
      on c.property_id = p.id
     and (storage.foldername(p_name))[3] = c.id::text
    where auth.uid() is not null
      and (storage.foldername(p_name))[1] = auth.uid()::text
      and (storage.foldername(p_name))[2] = p.id::text
      and (not p_require_content or c.id is not null)
      and p.owner_id = auth.uid()
      and p_name ~
        '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
      and (
        not p_require_active
        or not public.is_operator_suspended(p.owner_id)
      )
  );
$$;

revoke execute on function public.can_manage_guide_photo(text, boolean, boolean)
  from public, anon;
grant execute on function public.can_manage_guide_photo(text, boolean, boolean)
  to authenticated;

-- 조회: 본인 파일 또는 마스터(MFA aal2)만 Storage API로 조회할 수 있다.
-- 공개 안내 표시는 public 버킷 URL을 쓰므로 anon 정책이 필요 없다.
drop policy if exists guide_photos_select_owner_or_master on storage.objects;
create policy guide_photos_select_owner_or_master
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'guide-photos'
    and (
      public.can_manage_guide_photo(name, false)
      or public.is_master_aal2()
    )
  );

drop policy if exists guide_photos_insert_owner on storage.objects;
create policy guide_photos_insert_owner
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'guide-photos'
    and public.can_manage_guide_photo(name, true)
  );

drop policy if exists guide_photos_update_owner on storage.objects;
create policy guide_photos_update_owner
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'guide-photos'
    and public.can_manage_guide_photo(name, true)
  )
  with check (
    bucket_id = 'guide-photos'
    and public.can_manage_guide_photo(name, true)
  );

-- 삭제: 안내 행을 먼저 지운 뒤 파일을 정리하므로 content 행 존재를 요구하지 않는다.
-- 본인 숙소 경로 아래 파일만 지울 수 있고, 정지 계정 정리도 허용한다.
drop policy if exists guide_photos_delete_owner on storage.objects;
create policy guide_photos_delete_owner
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'guide-photos'
    and public.can_manage_guide_photo(name, false, false)
  );

-- 4. 회원 탈퇴 시 안내 사진도 함께 지울 수 있게 경로 목록을 넓힌다.
--    기존 storage_paths(request-photos)는 그대로 두고 guide_storage_paths를 더한다.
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

  select coalesce(jsonb_agg(c.image_storage_path), '[]'::jsonb) into v_guide_paths
  from public.content_items c
  join public.properties p on p.id = c.property_id
  where p.owner_id = p_user_id
    and c.image_storage_path <> '';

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
