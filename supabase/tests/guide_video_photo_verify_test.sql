-- 안내 동영상 업로드 검증: 버킷·정책·경로 검증·검수 초기화·탈퇴 경로 목록
-- 실행 조건: 20261219070000_guide_video_photo_verify.sql 적용 후 개발 DB에서만 실행.
-- 전체 트랜잭션 롤백으로 데이터가 남지 않는다.
-- 실제 Storage 업로드/공개 URL 재생과 verify-photo Edge Function 호출은
-- 라이브 검증이 따로 필요하다.

begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'guide-video-a@example.invalid', '{}'::jsonb),
  ('00000000-0000-0000-0000-0000000000e2', 'guide-video-b@example.invalid', '{}'::jsonb);

insert into public.properties (id, owner_id, name, type, public_slug, published, is_active)
values
  ('00000000-0000-0000-0000-0000000000f1',
   '00000000-0000-0000-0000-0000000000e1',
   '동영상 테스트 숙소 A', '원룸', 'guide-video-a', true, true),
  ('00000000-0000-0000-0000-0000000000f2',
   '00000000-0000-0000-0000-0000000000e2',
   '동영상 테스트 숙소 B', '원룸', 'guide-video-b', true, true);

insert into public.content_items (id, property_id, category, title, body, visibility, reviewed_at)
values
  ('00000000-0000-0000-0000-0000000000a1',
   '00000000-0000-0000-0000-0000000000f1',
   '냉난방', '난방 안내', '설명', 'public', now()),
  ('00000000-0000-0000-0000-0000000000a2',
   '00000000-0000-0000-0000-0000000000f2',
   '냉난방', '난방 안내', '설명', 'public', now());

-- 버킷은 공개 읽기, 30MB, MP4/WebM만
do $$
declare
  v record;
begin
  select public, file_size_limit, allowed_mime_types into v
  from storage.buckets
  where id = 'guide-videos';
  if v is null or not v.public or v.file_size_limit <> 31457280
     or v.allowed_mime_types <> array['video/mp4', 'video/webm'] then
    raise exception 'FAIL: guide-videos 버킷 설정이 맞지 않습니다: %', v;
  end if;

  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname like 'guide_videos_%'
      and roles::text like '%anon%'
  ) then
    raise exception 'FAIL: anon에게 guide-videos Storage 정책이 열려 있습니다.';
  end if;

  if has_column_privilege('anon', 'public.content_items', 'video_storage_path', 'select') then
    raise exception 'FAIL: anon이 video_storage_path를 조회할 수 있습니다.';
  end if;
end $$;

-- 올바른 경로는 저장되고, 동영상 변경은 검수를 초기화한다.
update public.content_items
set video_storage_path =
      '00000000-0000-0000-0000-0000000000e1/00000000-0000-0000-0000-0000000000f1/00000000-0000-0000-0000-0000000000a1/00000000-0000-0000-0000-0000000000b1.mp4',
    video_url =
      'https://example.supabase.co/storage/v1/object/public/guide-videos/00000000-0000-0000-0000-0000000000e1/00000000-0000-0000-0000-0000000000f1/00000000-0000-0000-0000-0000000000a1/00000000-0000-0000-0000-0000000000b1.mp4'
where id = '00000000-0000-0000-0000-0000000000a1';

do $$
begin
  if exists (
    select 1 from public.content_items
    where id = '00000000-0000-0000-0000-0000000000a1'
      and reviewed_at is not null
  ) then
    raise exception 'FAIL: 동영상 변경 후에도 검수 상태가 남았습니다.';
  end if;
end $$;

-- 다른 운영자 경로는 트리거가 막는다.
do $$
begin
  begin
    update public.content_items
    set video_storage_path =
          '00000000-0000-0000-0000-0000000000e2/00000000-0000-0000-0000-0000000000f2/00000000-0000-0000-0000-0000000000a2/00000000-0000-0000-0000-0000000000b2.mp4',
        video_url =
          'https://example.supabase.co/storage/v1/object/public/guide-videos/00000000-0000-0000-0000-0000000000e2/00000000-0000-0000-0000-0000000000f2/00000000-0000-0000-0000-0000000000a2/00000000-0000-0000-0000-0000000000b2.mp4'
    where id = '00000000-0000-0000-0000-0000000000a1';
    raise exception 'FAIL: 다른 운영자 동영상 경로가 저장됐습니다.';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end $$;

-- 경로 소유권 함수: 본인만 업로드 가능, 타 운영자는 불가.
select set_config(
  'request.jwt.claims',
  json_build_object(
    'sub', '00000000-0000-0000-0000-0000000000e1',
    'role', 'authenticated',
    'aal', 'aal1'
  )::text,
  true
);
set local role authenticated;
do $$
begin
  if not public.can_manage_guide_video(
    '00000000-0000-0000-0000-0000000000e1/00000000-0000-0000-0000-0000000000f1/00000000-0000-0000-0000-0000000000a1/00000000-0000-0000-0000-0000000000b1.mp4',
    true,
    true
  ) then
    raise exception 'FAIL: 본인 안내 동영상 경로가 거부됐습니다.';
  end if;
  if public.can_manage_guide_video(
    '00000000-0000-0000-0000-0000000000e2/00000000-0000-0000-0000-0000000000f2/00000000-0000-0000-0000-0000000000a2/00000000-0000-0000-0000-0000000000b2.mp4',
    true,
    true
  ) then
    raise exception 'FAIL: 타 운영자 안내 동영상 경로가 허용됐습니다.';
  end if;
end $$;
reset role;

-- 정지된 운영자는 업로드 경로가 막히지만 삭제 정리 경로는 열린다.
update public.profiles
set suspended_at = now(), suspension_reason = '테스트'
where id = '00000000-0000-0000-0000-0000000000e1';

select set_config(
  'request.jwt.claims',
  json_build_object(
    'sub', '00000000-0000-0000-0000-0000000000e1',
    'role', 'authenticated',
    'aal', 'aal1'
  )::text,
  true
);
set local role authenticated;
do $$
declare
  v_path text :=
    '00000000-0000-0000-0000-0000000000e1/00000000-0000-0000-0000-0000000000f1/00000000-0000-0000-0000-0000000000a1/00000000-0000-0000-0000-0000000000b1.mp4';
begin
  if public.can_manage_guide_video(v_path, true, true) then
    raise exception 'FAIL: 정지 운영자의 동영상 업로드가 허용됐습니다.';
  end if;
  if not public.can_manage_guide_video(v_path, false, false) then
    raise exception 'FAIL: 정지 운영자의 동영상 정리가 막혔습니다.';
  end if;
end $$;
reset role;

update public.profiles
set suspended_at = null, suspension_reason = ''
where id = '00000000-0000-0000-0000-0000000000e1';

-- 탈퇴 준비 결과에 안내 동영상 경로가 포함돼야 한다.
set local role service_role;
do $$
declare
  v_prepared jsonb;
begin
  v_prepared := public.prepare_account_deletion(
    '00000000-0000-0000-0000-0000000000e1'
  );
  if v_prepared -> 'guide_video_storage_paths' <>
     '["00000000-0000-0000-0000-0000000000e1/00000000-0000-0000-0000-0000000000f1/00000000-0000-0000-0000-0000000000a1/00000000-0000-0000-0000-0000000000b1.mp4"]'::jsonb then
    raise exception 'FAIL: 탈퇴 안내 동영상 경로가 맞지 않습니다: %', v_prepared;
  end if;
end $$;
reset role;

rollback;

select '안내 동영상 업로드 검증 통과' as result;
