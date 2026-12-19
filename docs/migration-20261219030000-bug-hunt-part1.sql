-- 20261219030000_bug_hunt_fixes.sql 분할 실행 1/2: 공개 정책·오류 로그 제한·숙소 한도
-- 원본: supabase/migrations/20261219030000_bug_hunt_fixes.sql (347줄, 브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part2. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part2까지 끝나기 전에는 PR을 병합하지 않는다.

-- Stay Concierge 버그 헌팅 수정 묶음
-- 적용 순서: 20261219020000까지 적용된 DB에 이 파일을 적용한 뒤 PR을 병합한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- 재실행 안전: drop policy/trigger if exists + create, create or replace,
--   add column/index if not exists. 전체를 한 트랜잭션으로 묶는다.
-- 기존 데이터는 지우거나 고치지 않는다. 검증 트리거는 신규·수정 행에만 걸리고,
-- 숙소 한도를 이미 넘은 운영자는 기존 숙소를 그대로 쓰되 신규 등록만 막힌다.

begin;

-- ---------------------------------------------------------------------------
-- 1. 로그인한 비소유자도 공개 안내를 볼 수 있게 공개 정책을
--    anon 전용에서 anon, authenticated로 넓힌다(판정 기준은 기존과 동일).
-- ---------------------------------------------------------------------------
drop policy if exists properties_select_published_public on public.properties;
create policy properties_select_published_public
  on public.properties for select
  to anon, authenticated
  using (public.is_property_publicly_visible(id));

drop policy if exists content_items_select_public on public.content_items;
create policy content_items_select_public
  on public.content_items for select
  to anon, authenticated
  using (
    visibility = 'public'
    and reviewed_at is not null
    and public.is_property_publicly_visible(property_id)
  );

drop policy if exists local_places_select_public on public.local_places;
create policy local_places_select_public
  on public.local_places for select
  to anon, authenticated
  using (
    is_visible = true
    and public.is_property_publicly_visible(property_id)
  );

drop policy if exists service_items_select_public on public.service_items;
create policy service_items_select_public
  on public.service_items for select
  to anon, authenticated
  using (
    is_active = true
    and public.is_property_publicly_visible(property_id)
  );

drop policy if exists content_translations_select_public on public.content_translations;
create policy content_translations_select_public
  on public.content_translations for select
  to anon, authenticated
  using (exists (
    select 1
    from public.content_items c
    where c.id = content_id
      and c.visibility = 'public'
      and c.reviewed_at is not null
      and public.is_property_publicly_visible(c.property_id)
  ));

-- ---------------------------------------------------------------------------
-- 2. error_logs 익명 무제한 삽입 차단:
--    event_type 허용목록 + IP 해시 기준 시간당 30건 제한.
--    ip_hash는 클라이언트 값을 믿지 않고 서버가 덮어쓴다(원문 IP 미저장).
-- ---------------------------------------------------------------------------
alter table public.error_logs
  add column if not exists ip_hash text;
create index if not exists error_logs_ip_rate_idx
  on public.error_logs (ip_hash, created_at desc);

create or replace function public.guard_error_log_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.event_type not in (
    'window_error', 'unhandled_rejection', 'api_error', 'render_error',
    'guide_photo_cleanup_failed', 'cover_photo_cleanup_failed'
  ) then
    raise exception '허용되지 않은 오류 이벤트입니다.';
  end if;
  new.ip_hash := public.request_ip_hash();
  if (
    select count(*) from public.error_logs
    where ip_hash = new.ip_hash
      and created_at > now() - interval '1 hour'
  ) >= 30 then
    raise exception '오류 로그가 너무 많습니다. 잠시 뒤 다시 시도해 주세요.';
  end if;
  return new;
end;
$$;

drop trigger if exists error_logs_guard_insert on public.error_logs;
create trigger error_logs_guard_insert
  before insert on public.error_logs
  for each row execute function public.guard_error_log_insert();

-- ---------------------------------------------------------------------------
-- 3. 숙소 한도(property_limit) 서버 강제. 기존 초과 숙소는 유지하고
--    신규 등록(복제 포함)만 막는다. 동시 등록 경합은 advisory lock으로 막는다.
-- ---------------------------------------------------------------------------
create or replace function public.enforce_property_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer;
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtext('property_limit:' || new.owner_id::text));
  select property_limit into v_limit
  from public.subscriptions
  where owner_id = new.owner_id;
  v_limit := coalesce(v_limit, 1);
  select count(*) into v_count
  from public.properties
  where owner_id = new.owner_id;
  if v_count >= v_limit then
    raise exception '숙소 한도(%)에 도달해 새 숙소를 만들 수 없습니다. 기존 숙소는 그대로 이용할 수 있습니다.', v_limit;
  end if;
  return new;
end;
$$;

drop trigger if exists properties_enforce_limit on public.properties;
create trigger properties_enforce_limit
  before insert on public.properties
  for each row execute function public.enforce_property_limit();

commit;
