-- 20261219070000_guide_video_photo_verify.sql 분할 실행 2/4
-- 원본: supabase/migrations/20261219070000_guide_video_photo_verify.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part4. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part4까지 끝나고 Edge Function verify-photo를 배포하기 전에는 앱을 배포하지 않는다.

begin;
-- ---------------------------------------------------------------------------
-- 2. 공개 안내 동영상 버킷: 30MB, MP4/WebM만.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'guide-videos',
  'guide-videos',
  true,
  31457280,
  array['video/mp4', 'video/webm']
)
on conflict (id) do update
set public = true,
    file_size_limit = 31457280,
    allowed_mime_types = array['video/mp4', 'video/webm'];

-- 경로 소유권 확인 함수(사진 can_manage_guide_photo와 같은 규칙).
-- p_require_active=true면 정지된 운영자를 막는다(업로드·수정용).
create or replace function public.can_manage_guide_video(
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
        '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|webm)$'
      and (
        not p_require_active
        or not public.is_operator_suspended(p.owner_id)
      )
  );
$$;

revoke execute on function public.can_manage_guide_video(text, boolean, boolean)
  from public, anon;
grant execute on function public.can_manage_guide_video(text, boolean, boolean)
  to authenticated;

-- 조회: 본인 파일 또는 마스터(MFA aal2)만 Storage API로 조회할 수 있다.
-- 공개 안내 재생은 public 버킷 URL을 쓰므로 anon 정책이 필요 없다.
drop policy if exists guide_videos_select_owner_or_master on storage.objects;
create policy guide_videos_select_owner_or_master
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'guide-videos'
    and (
      public.can_manage_guide_video(name, false)
      or public.is_master_aal2()
    )
  );

drop policy if exists guide_videos_insert_owner on storage.objects;
create policy guide_videos_insert_owner
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'guide-videos'
    and public.can_manage_guide_video(name, true)
  );

drop policy if exists guide_videos_update_owner on storage.objects;
create policy guide_videos_update_owner
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'guide-videos'
    and public.can_manage_guide_video(name, true)
  )
  with check (
    bucket_id = 'guide-videos'
    and public.can_manage_guide_video(name, true)
  );

-- 삭제: 안내 행을 먼저 지운 뒤 파일을 정리하므로 content 행 존재를 요구하지 않는다.
-- 본인 숙소 경로 아래 파일만 지울 수 있고, 정지 계정 정리도 허용한다.
drop policy if exists guide_videos_delete_owner on storage.objects;
create policy guide_videos_delete_owner
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'guide-videos'
    and public.can_manage_guide_video(name, false, false)
  );

commit;
