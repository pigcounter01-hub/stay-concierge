-- Stay Concierge 안내 동영상 직접 업로드 + 사진 파일 검사 강화
-- 적용 순서: 20261219060000_guest_recovery_rate_limit.sql까지 적용된 DB에
--   이 마이그레이션을 적용하고, Edge Function verify-photo를 배포한 뒤
--   앱을 배포한다. 앱이 content_items.video_storage_path를 조회하고
--   안내 사진 업로드 후 verify-photo를 호출하므로, 순서가 바뀌면
--   안내 조회·사진 업로드가 실패한다(docs/photo-verification.md).
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- 재실행 안전: add column if not exists, create or replace,
--   drop policy/trigger if exists, revoke/grant 반복 가능.
--   전체를 한 트랜잭션으로 묶어 부분 적용을 막는다.
-- docs 분할본은 part 순서대로 실행하며 각 조각이 독립 트랜잭션이다.
--
-- 보안 판단(안내 사진 20261217009000과 같은 기준):
-- - guide-videos는 공개 안내에서 로그인 없이 재생돼야 해서 public 버킷이다.
--   파일 URL을 아는 사람은 안내 발행·검수 여부와 무관하게 볼 수 있다.
--   경로는 UUID 조합이라 추측은 어렵지만, 민감한 동영상은 올리지 않는 전제다.
-- - 동영상은 사진과 달리 재인코딩하지 않아 메타데이터(촬영 위치 등)가
--   그대로 남는다. 앱 폼에서 경고하고, 타입·30MB·길이 120초·매직바이트를
--   클라이언트에서 검사한다. 버킷 제한(30MB, mp4/webm)이 서버 방어선이다.
-- - anon select 정책은 만들지 않는다. 공개 URL로 개별 파일은 열리지만
--   Storage API로 버킷 목록을 열람하는 경로는 열지 않는다.
-- - 업로드·수정·삭제는 authenticated 본인만 가능하고, 경로의
--   owner_id/property_id/content_id가 실제 소유 관계와 맞아야 한다.
-- - 정지된 운영자는 새 업로드·수정을 할 수 없지만, 정리는 할 수 있게 삭제는 허용한다.

begin;

-- === PART 1 ===
-- ---------------------------------------------------------------------------
-- 1. 업로드 파일 경로를 안내 행에 기록한다.
--    외부 URL 동영상은 빈 값이며, 교체·삭제 정리 대상이 아니다.
-- ---------------------------------------------------------------------------
alter table public.content_items
  add column if not exists video_storage_path text not null default '';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'content_items_video_storage_path_format'
      and conrelid = 'public.content_items'::regclass
  ) then
    alter table public.content_items
      add constraint content_items_video_storage_path_format
      check (
        video_storage_path = ''
        or video_storage_path ~
          '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|webm)$'
      );
  end if;
end $$;

-- video_storage_path는 공개 조회에 필요 없으므로 anon 권한을 주지 않는다.
revoke select (video_storage_path) on public.content_items from anon;

-- 경로가 실제 소유자·숙소·안내와 어긋난 행을 막는다.
-- 다른 운영자 파일을 자기 안내에 연결해 삭제 정리를 악용하는 경우를 차단한다.
create or replace function public.validate_guide_video_path()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_id uuid;
  v_parts text[];
begin
  if coalesce(new.video_storage_path, '') = '' then
    return new;
  end if;

  select owner_id into v_owner_id
  from public.properties
  where id = new.property_id;

  v_parts := string_to_array(new.video_storage_path, '/');
  if v_owner_id is null
     or array_length(v_parts, 1) <> 4
     or v_parts[1] <> v_owner_id::text
     or v_parts[2] <> new.property_id::text
     or v_parts[3] <> new.id::text then
    raise exception '안내 동영상 경로가 숙소·안내와 맞지 않습니다.';
  end if;

  if new.video_url not like
       '%/storage/v1/object/public/guide-videos/' || new.video_storage_path then
    raise exception '안내 동영상 주소와 저장 경로가 맞지 않습니다.';
  end if;

  return new;
end;
$$;

drop trigger if exists content_items_validate_guide_video_path
  on public.content_items;
create trigger content_items_validate_guide_video_path
  before insert or update of property_id, video_url, video_storage_path
  on public.content_items
  for each row execute function public.validate_guide_video_path();

-- === PART 2 ===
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

-- === PART 3 ===
-- ---------------------------------------------------------------------------
-- 3. 검수 초기화: 동영상 파일이 바뀌어도 재검수 전까지 공개에서 내린다.
--    본문은 20261219030000 원본에 image_storage_path·video_storage_path
--    변경 감지만 추가한 것이다.
-- ---------------------------------------------------------------------------
create or replace function public.reset_review_on_content_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.reviewed_at is not null and (
    new.category is distinct from old.category
    or new.title is distinct from old.title
    or new.body is distinct from old.body
    or new.product_name is distinct from old.product_name
    or new.link_url is distinct from old.link_url
    or new.image_url is distinct from old.image_url
    or new.image_storage_path is distinct from old.image_storage_path
    or new.video_url is distinct from old.video_url
    or new.video_storage_path is distinct from old.video_storage_path
  ) then
    new.reviewed_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists content_items_reset_review on public.content_items;
create trigger content_items_reset_review
  before update on public.content_items
  for each row execute function public.reset_review_on_content_change();

-- ---------------------------------------------------------------------------
-- 4. 회원 탈퇴 시 안내 동영상 경로도 함께 돌려준다.
--    본문은 20261218050000 원본에 guide_video_storage_paths만 추가한 것이다.
--    Edge Function(delete-account)이 guide-videos 버킷에서 지운다.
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
  v_guide_video_paths jsonb;
  v_cleaning_paths jsonb;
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

  select coalesce(jsonb_agg(c.video_storage_path), '[]'::jsonb)
    into v_guide_video_paths
  from public.content_items c
  join public.properties p on p.id = c.property_id
  where p.owner_id = p_user_id
    and c.video_storage_path <> '';

  select coalesce(jsonb_agg(ph.storage_path), '[]'::jsonb) into v_cleaning_paths
  from public.cleaning_photos ph
  join public.properties p on p.id = ph.property_id
  where p.owner_id = p_user_id;

  return jsonb_build_object(
    'storage_paths', v_paths,
    'guide_storage_paths', v_guide_paths,
    'guide_video_storage_paths', v_guide_video_paths,
    'cleaning_storage_paths', v_cleaning_paths,
    'property_count', v_property_count
  );
end;
$$;

revoke execute on function public.prepare_account_deletion(uuid)
  from public, anon, authenticated;
grant execute on function public.prepare_account_deletion(uuid) to service_role;

-- === PART 4 ===
-- ---------------------------------------------------------------------------
-- 5. 내 데이터 내보내기: content_items에서 video_storage_path도 뺀다.
--    본문은 20261219060000 원본에서 제외 목록만 바꾼 것이다.
-- ---------------------------------------------------------------------------
create or replace function public.export_my_data()
returns jsonb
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
  if not exists (select 1 from public.profiles where id = v_uid) then
    raise exception '계정을 찾을 수 없습니다.';
  end if;
  return jsonb_build_object(
    'exported_at', now(),
    'profile', (
      select jsonb_build_object(
        'id', id, 'role', role, 'display_name', display_name,
        'terms_version', terms_version,
        'terms_agreed_at', terms_agreed_at,
        'privacy_version', privacy_version,
        'privacy_agreed_at', privacy_agreed_at,
        'suspended_at', suspended_at,
        'created_at', created_at)
      from public.profiles where id = v_uid),
    'subscription', (
      select jsonb_build_object(
        'status', status, 'expires_at', expires_at,
        'property_limit', property_limit, 'created_at', created_at)
      from public.subscriptions where owner_id = v_uid),
    'properties', coalesce((
      select jsonb_agg(
        to_jsonb(p) - 'wifi_password' - 'door_code' - 'access_guide'
          - 'cover_image_storage_path' - 'cover_image_storage_paths'
        order by p.created_at)
      from public.properties p where p.owner_id = v_uid), '[]'::jsonb),
    'content_items', coalesce((
      select jsonb_agg(to_jsonb(c) - 'image_storage_path' - 'video_storage_path'
               order by c.property_id, c.sort_order)
      from (
        select ci.* from public.content_items ci
        join public.properties p on p.id = ci.property_id
        where p.owner_id = v_uid
        order by ci.created_at desc limit 500
      ) c), '[]'::jsonb),
    'guest_requests', coalesce((
      select jsonb_agg(to_jsonb(r) - 'token_hash' - 'ip_hash'
               - 'receipt_code' - 'client_key_hash' - 'body_hash'
               - 'idempotency_key'
               order by r.created_at desc)
      from (
        select gr.* from public.guest_requests gr
        join public.properties p on p.id = gr.property_id
        where p.owner_id = v_uid
        order by gr.created_at desc limit 500
      ) r), '[]'::jsonb),
    'service_requests', coalesce((
      select jsonb_agg(to_jsonb(r) - 'token_hash' - 'ip_hash'
               - 'idempotency_key' order by r.created_at desc)
      from (
        select sr.* from public.service_requests sr
        join public.properties p on p.id = sr.property_id
        where p.owner_id = v_uid
        order by sr.created_at desc limit 500
      ) r), '[]'::jsonb),
    'cleaning_jobs', coalesce((
      select jsonb_agg(to_jsonb(j) - 'token_hash'
               order by j.scheduled_at desc)
      from (
        select cj.* from public.cleaning_jobs cj
        join public.properties p on p.id = cj.property_id
        where p.owner_id = v_uid
        order by cj.scheduled_at desc limit 500
      ) j), '[]'::jsonb),
    'community', jsonb_build_object(
      'help_posts', coalesce((
        select jsonb_agg(to_jsonb(h) order by h.created_at desc)
        from (
          select * from public.community_help_posts
          where author_id = v_uid
          order by created_at desc limit 500
        ) h), '[]'::jsonb),
      'market_posts', coalesce((
        select jsonb_agg(to_jsonb(m) order by m.created_at desc)
        from (
          select * from public.community_market_posts
          where author_id = v_uid
          order by created_at desc limit 500
        ) m), '[]'::jsonb),
      'help_applications', coalesce((
        select jsonb_agg(to_jsonb(a) order by a.created_at desc)
        from (
          select * from public.community_help_applications
          where applicant_id = v_uid
          order by created_at desc limit 500
        ) a), '[]'::jsonb),
      'market_inquiries', coalesce((
        select jsonb_agg(to_jsonb(i) order by i.created_at desc)
        from (
          select * from public.community_market_inquiries
          where inquirer_id = v_uid
          order by created_at desc limit 500
        ) i), '[]'::jsonb),
      'reviews_written', coalesce((
        select jsonb_agg(to_jsonb(r) order by r.created_at desc)
        from (
          select * from public.community_reviews
          where reviewer_id = v_uid
          order by created_at desc limit 500
        ) r), '[]'::jsonb),
      'reviews_received', coalesce((
        select jsonb_agg(to_jsonb(r) order by r.created_at desc)
        from (
          select * from public.community_reviews
          where reviewee_id = v_uid and visible_at <= now()
          order by created_at desc limit 500
        ) r), '[]'::jsonb),
      'reports_made', coalesce((
        select jsonb_agg(to_jsonb(r) order by r.created_at desc)
        from (
          select * from public.community_reports
          where reporter_id = v_uid
          order by created_at desc limit 500
        ) r), '[]'::jsonb),
      'noshow_reports_made', coalesce((
        select jsonb_agg(to_jsonb(n) order by n.created_at desc)
        from (
          select * from public.community_noshow_reports
          where reporter_id = v_uid
          order by created_at desc limit 500
        ) n), '[]'::jsonb),
      'noshow_received_count', (
        select count(*) from public.community_noshow_reports
        where reported_id = v_uid),
      'blocked_user_ids', coalesce((
        select jsonb_agg(blocked_id order by created_at)
        from public.community_blocks
        where blocker_id = v_uid), '[]'::jsonb)
    )
  );
end;
$$;

revoke execute on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

commit;
