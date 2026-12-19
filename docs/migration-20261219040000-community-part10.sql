-- 20261219040000_community_board.sql 분할 실행 10/13
-- 원본: supabase/migrations/20261219040000_community_board.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part13. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part13까지 끝나기 전에는 PR을 병합하지 않는다. 마지막 조각 전까지 테이블·RPC는 잠긴 상태다.

begin;

create or replace function public.community_list_blocks()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', b.blocked_id,
      'display_name', coalesce(p.display_name, ''),
      'created_at', b.created_at
    ) order by b.created_at desc)
    from public.community_blocks b
    join public.profiles p on p.id = b.blocked_id
    where b.blocker_id = v_uid
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. 사진 RPC + 비공개 버킷 정책
--    발급(create) → 업로드 → 확정(confirm) 순서. 경로는 서버가 정한다.
-- ---------------------------------------------------------------------------
create or replace function public.community_create_photo(
  p_target_type text,
  p_post_id uuid,
  p_kind text,
  p_file_name text,
  p_content_type text,
  p_size_bytes integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
  v_photo_id uuid := gen_random_uuid();
  v_ext text;
  v_path text;
  v_count integer;
begin
  if p_content_type not in ('image/jpeg', 'image/png', 'image/webp') then
    raise exception '사진은 JPEG, PNG, WebP 파일만 올릴 수 있어요.';
  end if;
  if p_size_bytes is null or p_size_bytes not between 1 and 5242880 then
    raise exception '사진은 장당 5MB 이하로 올려 주세요.';
  end if;
  if p_kind not in ('post', 'completion') then
    raise exception '사진 종류가 올바르지 않아요.';
  end if;
  if p_target_type = 'help' then
    if p_kind = 'post' then
      if not exists (
        select 1 from public.community_help_posts
        where id = p_post_id and author_id = v_uid and status = 'open'
          and hidden_at is null
      ) then
        raise exception '모집 중인 내 글에만 사진을 올릴 수 있어요.';
      end if;
    else
      if not exists (
        select 1 from public.community_help_posts
        where id = p_post_id and matched_helper_id = v_uid
          and status = 'matched'
      ) then
        raise exception '매칭된 해결자만 완료 사진을 올릴 수 있어요.';
      end if;
    end if;
    select count(*) into v_count from public.community_photos
    where help_post_id = p_post_id and kind = p_kind;
  elsif p_target_type = 'market' and p_kind = 'post' then
    if not exists (
      select 1 from public.community_market_posts
      where id = p_post_id and author_id = v_uid and status = 'open'
        and hidden_at is null
    ) then
      raise exception '거래 중인 내 글에만 사진을 올릴 수 있어요.';
    end if;
    select count(*) into v_count from public.community_photos
    where market_post_id = p_post_id and kind = 'post';
  else
    raise exception '사진 대상이 올바르지 않아요.';
  end if;
  if v_count >= 5 then
    raise exception '사진은 최대 5장까지 올릴 수 있어요.';
  end if;
  perform pg_advisory_xact_lock(hashtext('community:photo:' || v_uid::text));
  if (
    select count(*) from public.community_photos
    where owner_id = v_uid and created_at > now() - interval '1 hour'
  ) >= 60 then
    raise exception '사진 업로드가 너무 많아요. 잠시 뒤 다시 시도해 주세요.';
  end if;
  v_ext := case p_content_type
    when 'image/jpeg' then 'jpg'
    when 'image/png' then 'png'
    else 'webp' end;
  v_path := v_uid::text || '/' || p_post_id::text || '/'
    || v_photo_id::text || '.' || v_ext;
  insert into public.community_photos (
    id, owner_id, help_post_id, market_post_id, kind,
    storage_path, file_name, content_type, size_bytes)
  values (
    v_photo_id, v_uid,
    case when p_target_type = 'help' then p_post_id end,
    case when p_target_type = 'market' then p_post_id end,
    p_kind, v_path, left(coalesce(p_file_name, ''), 200),
    p_content_type, p_size_bytes);
  return jsonb_build_object('id', v_photo_id, 'storage_path', v_path);
end;
$$;

create or replace function public.community_confirm_photo(p_photo_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
  v_photo public.community_photos;
begin
  select * into v_photo from public.community_photos
  where id = p_photo_id for update;
  if v_photo.id is null or v_photo.owner_id <> v_uid then
    raise exception '사진을 찾을 수 없습니다.';
  end if;
  if v_photo.uploaded_at is not null then
    return;
  end if;
  if not exists (
    select 1 from storage.objects
    where bucket_id = 'community-photos' and name = v_photo.storage_path
  ) then
    raise exception '사진 업로드가 끝나지 않았어요. 다시 시도해 주세요.';
  end if;
  update public.community_photos
  set uploaded_at = now() where id = p_photo_id;
end;
$$;

-- 사진 삭제: 행을 지워 접근을 먼저 끊고 경로를 돌려준다(파일 정리는 클라이언트).
create or replace function public.community_delete_photo(p_photo_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
  v_photo public.community_photos;
  v_deletable boolean;
begin
  select * into v_photo from public.community_photos
  where id = p_photo_id for update;
  if v_photo.id is null or v_photo.owner_id <> v_uid then
    raise exception '사진을 찾을 수 없습니다.';
  end if;
  if v_photo.kind = 'completion' then
    select exists (
      select 1 from public.community_help_posts
      where id = v_photo.help_post_id and status = 'matched'
    ) into v_deletable;
  elsif v_photo.help_post_id is not null then
    select exists (
      select 1 from public.community_help_posts
      where id = v_photo.help_post_id and status = 'open'
    ) into v_deletable;
  else
    select exists (
      select 1 from public.community_market_posts
      where id = v_photo.market_post_id and status = 'open'
    ) into v_deletable;
  end if;
  if not coalesce(v_deletable, false) then
    raise exception '지금 상태에서는 사진을 삭제할 수 없어요.';
  end if;
  delete from public.community_photos where id = p_photo_id;
  return v_photo.storage_path;
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'community-photos',
  'community-photos',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

-- 업로드 판정: 발급된 경로이고 아직 업로드 전이며 본인 소유일 때만.
create or replace function public.is_community_photo_upload_path(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.community_photos ph
    where ph.storage_path = p_name
      and ph.uploaded_at is null
      and ph.owner_id = auth.uid()
      and not public.is_operator_suspended(ph.owner_id)
  );
$$;

commit;
