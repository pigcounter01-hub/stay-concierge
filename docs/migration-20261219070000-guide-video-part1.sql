-- 20261219070000_guide_video_photo_verify.sql 분할 실행 1/4
-- 원본: supabase/migrations/20261219070000_guide_video_photo_verify.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part4. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part4까지 끝나고 Edge Function verify-photo를 배포하기 전에는 앱을 배포하지 않는다.

begin;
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

commit;
