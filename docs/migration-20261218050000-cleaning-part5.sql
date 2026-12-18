-- 20261218050000_cleaning.sql 분할 실행 5/5: RLS 정책·권한 grant·사진 버킷·탈퇴 함수
-- 원본: supabase/migrations/20261218050000_cleaning.sql (1221줄, 브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part2 → part3 → part4 → part5. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part5까지 끝나기 전에는 앱을 배포하지 않는다(권한 grant가 part5에 있다).

begin;

-- ---------------------------------------------------------------------------
-- 5. RLS·권한
--    운영자는 본인 숙소 데이터만 조회, 쓰기는 RPC로만.
--    담당자 연락처 보호를 위해 관리자(마스터) 조회 정책은 두지 않는다.
-- ---------------------------------------------------------------------------
alter table public.cleaning_checklist_templates enable row level security;
alter table public.cleaning_jobs enable row level security;
alter table public.cleaning_photos enable row level security;
alter table public.cleaning_events enable row level security;
alter table public.cleaning_access_attempts enable row level security;

drop policy if exists cleaning_templates_select_owner
  on public.cleaning_checklist_templates;
create policy cleaning_templates_select_owner
  on public.cleaning_checklist_templates for select
  to authenticated
  using (exists (
    select 1 from public.properties p
    where p.id = property_id and p.owner_id = auth.uid()
  ));

drop policy if exists cleaning_jobs_select_owner on public.cleaning_jobs;
create policy cleaning_jobs_select_owner
  on public.cleaning_jobs for select
  to authenticated
  using (exists (
    select 1 from public.properties p
    where p.id = property_id and p.owner_id = auth.uid()
  ));

drop policy if exists cleaning_photos_select_owner on public.cleaning_photos;
create policy cleaning_photos_select_owner
  on public.cleaning_photos for select
  to authenticated
  using (exists (
    select 1 from public.properties p
    where p.id = property_id and p.owner_id = auth.uid()
  ));

drop policy if exists cleaning_events_select_owner on public.cleaning_events;
create policy cleaning_events_select_owner
  on public.cleaning_events for select
  to authenticated
  using (exists (
    select 1
    from public.cleaning_jobs j
    join public.properties p on p.id = j.property_id
    where j.id = job_id and p.owner_id = auth.uid()
  ));

-- cleaning_access_attempts는 정책 없이 definer 함수만 접근한다.

-- token_hash는 운영자에게도 주지 않는다(컬럼 단위 grant).
revoke all on public.cleaning_checklist_templates from public, anon, authenticated;
revoke all on public.cleaning_jobs from public, anon, authenticated;
revoke all on public.cleaning_photos from public, anon, authenticated;
revoke all on public.cleaning_events from public, anon, authenticated;
revoke all on public.cleaning_access_attempts from public, anon, authenticated;

grant select (property_id, items, created_at, updated_at)
  on public.cleaning_checklist_templates to authenticated;
grant select (
  id, property_id, scheduled_at, assignee_name, assignee_contact,
  instructions, checklist, share_address, share_access, status,
  cleaner_memo, started_at, submitted_at, reviewed_at, review_reason,
  link_issued_at, link_expires_at, link_revoked_at, created_at, updated_at
) on public.cleaning_jobs to authenticated;
grant select (
  id, job_id, property_id, kind, storage_path, file_name,
  content_type, size_bytes, uploaded_at, created_at
) on public.cleaning_photos to authenticated;
grant select (id, job_id, actor_type, event_type, message, created_at)
  on public.cleaning_events to authenticated;

revoke execute on function public.save_cleaning_template(uuid, jsonb) from public, anon;
revoke execute on function public.create_cleaning_job(uuid, timestamptz, text, text, text, jsonb, boolean, boolean) from public, anon;
revoke execute on function public.update_cleaning_job(uuid, timestamptz, text, text, text, boolean, boolean) from public, anon;
revoke execute on function public.issue_cleaning_link(uuid, timestamptz) from public, anon;
revoke execute on function public.revoke_cleaning_link(uuid) from public, anon;
revoke execute on function public.review_cleaning_job(uuid, text, text) from public, anon;
grant execute on function public.save_cleaning_template(uuid, jsonb) to authenticated;
grant execute on function public.create_cleaning_job(uuid, timestamptz, text, text, text, jsonb, boolean, boolean) to authenticated;
grant execute on function public.update_cleaning_job(uuid, timestamptz, text, text, text, boolean, boolean) to authenticated;
grant execute on function public.issue_cleaning_link(uuid, timestamptz) to authenticated;
grant execute on function public.revoke_cleaning_link(uuid) to authenticated;
grant execute on function public.review_cleaning_job(uuid, text, text) to authenticated;

revoke execute on function public.get_cleaning_job(text) from public;
revoke execute on function public.start_cleaning_job(text) from public;
revoke execute on function public.save_cleaning_progress(text, jsonb, text) from public;
revoke execute on function public.submit_cleaning_job(text, jsonb, text) from public;
revoke execute on function public.create_cleaning_photo(text, text, text, text, integer) from public;
revoke execute on function public.confirm_cleaning_photo(text, uuid) from public;
revoke execute on function public.delete_cleaning_photo(text, uuid) from public;
grant execute on function public.get_cleaning_job(text) to anon, authenticated;
grant execute on function public.start_cleaning_job(text) to anon, authenticated;
grant execute on function public.save_cleaning_progress(text, jsonb, text) to anon, authenticated;
grant execute on function public.submit_cleaning_job(text, jsonb, text) to anon, authenticated;
grant execute on function public.create_cleaning_photo(text, text, text, text, integer) to anon, authenticated;
grant execute on function public.confirm_cleaning_photo(text, uuid) to anon, authenticated;
grant execute on function public.delete_cleaning_photo(text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. 비공개 사진 버킷 + 정책 (테이블 직접 참조 금지, 헬퍼만 호출)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'cleaning-photos',
  'cleaning-photos',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

-- 업로드 판정: 발급된 경로이고, 아직 업로드되지 않았고, 업무가 수정 가능한
-- 상태이며 링크가 유효할 때만 true. 반환값은 boolean 하나뿐이다.
create or replace function public.is_cleaning_photo_upload_path(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.cleaning_photos ph
    join public.cleaning_jobs j on j.id = ph.job_id
    join public.properties p on p.id = j.property_id
    where ph.storage_path = p_name
      and ph.uploaded_at is null
      and j.status in ('scheduled', 'in_progress', 'rejected')
      and j.link_revoked_at is null
      and (j.link_expires_at is null or j.link_expires_at > now())
      and not public.is_operator_suspended(p.owner_id)
  );
$$;

revoke execute on function public.is_cleaning_photo_upload_path(text) from public;
grant execute on function public.is_cleaning_photo_upload_path(text)
  to anon, authenticated;

-- 조회(서명 URL) 판정: 숙소 운영자 본인만. 관리자도 열 수 없다.
create or replace function public.can_view_cleaning_photo(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.cleaning_photos ph
    join public.properties p on p.id = ph.property_id
    where ph.storage_path = p_name
      and ph.uploaded_at is not null
      and p.owner_id = auth.uid()
  );
$$;

revoke execute on function public.can_view_cleaning_photo(text) from public;
grant execute on function public.can_view_cleaning_photo(text) to authenticated;

drop policy if exists cleaning_photos_anon_upload_issued_path on storage.objects;
create policy cleaning_photos_anon_upload_issued_path
  on storage.objects for insert
  to anon, authenticated
  with check (
    bucket_id = 'cleaning-photos'
    and public.is_cleaning_photo_upload_path(name)
  );

drop policy if exists cleaning_photos_select_owner on storage.objects;
create policy cleaning_photos_select_owner
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'cleaning-photos'
    and public.can_view_cleaning_photo(name)
  );

-- ---------------------------------------------------------------------------
-- 7. 회원 탈퇴 시 청소 사진 경로도 함께 돌려준다(20261218000000 본문 + 청소).
--    Edge Function(delete-account)이 cleaning_storage_paths를
--    cleaning-photos 버킷에서 지운다.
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

  select coalesce(jsonb_agg(ph.storage_path), '[]'::jsonb) into v_cleaning_paths
  from public.cleaning_photos ph
  join public.properties p on p.id = ph.property_id
  where p.owner_id = p_user_id;

  return jsonb_build_object(
    'storage_paths', v_paths,
    'guide_storage_paths', v_guide_paths,
    'cleaning_storage_paths', v_cleaning_paths,
    'property_count', v_property_count
  );
end;
$$;

revoke execute on function public.prepare_account_deletion(uuid)
  from public, anon, authenticated;
grant execute on function public.prepare_account_deletion(uuid) to service_role;


commit;
