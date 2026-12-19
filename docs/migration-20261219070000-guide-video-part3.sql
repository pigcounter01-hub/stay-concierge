-- 20261219070000_guide_video_photo_verify.sql 분할 실행 3/4
-- 원본: supabase/migrations/20261219070000_guide_video_photo_verify.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part4. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part4까지 끝나고 Edge Function verify-photo를 배포하기 전에는 앱을 배포하지 않는다.

begin;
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

commit;
