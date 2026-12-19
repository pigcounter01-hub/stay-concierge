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

-- ---------------------------------------------------------------------------
-- 4. 검수된 안내를 수정하면 재검수 전까지 공개에서 내린다.
--    내용 필드(분류·제목·본문·제품명·링크·사진·영상)가 바뀌면
--    reviewed_at을 무조건 초기화한다. 정렬 순서·공개 여부만 바꾸는
--    발행 동작은 그대로 둔다. 번역 수정도 같은 규칙을 적용한다.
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
    or new.video_url is distinct from old.video_url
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

create or replace function public.reset_review_on_translation_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_content_id uuid := coalesce(new.content_id, old.content_id);
begin
  if tg_op = 'UPDATE'
     and new.title is not distinct from old.title
     and new.body is not distinct from old.body then
    return new;
  end if;
  update public.content_items
  set reviewed_at = null
  where id = v_content_id and reviewed_at is not null;
  return coalesce(new, old);
end;
$$;

drop trigger if exists content_translations_reset_review on public.content_translations;
create trigger content_translations_reset_review
  after insert or update or delete on public.content_translations
  for each row execute function public.reset_review_on_translation_change();

-- ---------------------------------------------------------------------------
-- 5. 입력 검증(신규·수정 행에만 적용, 기존 행은 건드리지 않는다):
--    안내 빈 제목/길이, 숙소 slug 형식·예약어, operator_email 형식,
--    위험 스킴 URL(javascript: 등) 차단.
-- ---------------------------------------------------------------------------
create or replace function public.is_safe_http_url(p_url text)
returns boolean
language sql
immutable
as $$
  select coalesce(p_url, '') = ''
    or (
      char_length(p_url) <= 2048
      and p_url ~ '^https?://[^[:space:][:cntrl:]]+$'
    );
$$;

create or replace function public.validate_property_input()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_url text;
begin
  if tg_op = 'INSERT' or new.public_slug is distinct from old.public_slug then
    if new.public_slug !~ '^[a-z0-9가-힣]+(-[a-z0-9가-힣]+)*$'
       or char_length(new.public_slug) > 80 then
      raise exception '숙소 주소(slug) 형식이 올바르지 않습니다.';
    end if;
    if new.public_slug in ('sample', 'admin', 'g', 'cleaning', 'master-preview') then
      raise exception '사용할 수 없는 숙소 주소(slug)입니다.';
    end if;
  end if;
  if coalesce(new.operator_email, '') <> ''
     and new.operator_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception '운영자 이메일 형식이 올바르지 않습니다.';
  end if;
  if not public.is_safe_http_url(new.cover_image_url)
     or not public.is_safe_http_url(new.review_url) then
    raise exception '링크는 https:// 또는 http:// 주소만 사용할 수 있습니다.';
  end if;
  foreach v_url in array coalesce(new.cover_image_urls, '{}') loop
    if not public.is_safe_http_url(v_url) then
      raise exception '링크는 https:// 또는 http:// 주소만 사용할 수 있습니다.';
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists properties_validate_input on public.properties;
create trigger properties_validate_input
  before insert or update on public.properties
  for each row execute function public.validate_property_input();

create or replace function public.validate_content_input()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if char_length(trim(coalesce(new.title, ''))) not between 1 and 200 then
    raise exception '안내 제목은 1~200자로 입력해 주세요.';
  end if;
  if char_length(trim(coalesce(new.category, ''))) not between 1 and 50 then
    raise exception '안내 분류는 1~50자로 입력해 주세요.';
  end if;
  if char_length(coalesce(new.body, '')) > 10000
     or char_length(coalesce(new.product_name, '')) > 100 then
    raise exception '안내 본문은 10000자, 제품명은 100자 이하로 입력해 주세요.';
  end if;
  if not public.is_safe_http_url(new.link_url)
     or not public.is_safe_http_url(new.image_url)
     or not public.is_safe_http_url(new.video_url) then
    raise exception '링크는 https:// 또는 http:// 주소만 사용할 수 있습니다.';
  end if;
  return new;
end;
$$;

drop trigger if exists content_items_validate_input on public.content_items;
create trigger content_items_validate_input
  before insert or update on public.content_items
  for each row execute function public.validate_content_input();

-- ---------------------------------------------------------------------------
-- 6. 퇴실 임의 항목 차단 + 예약 10년 상한
-- ---------------------------------------------------------------------------
create or replace function public.validate_checkout_items()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_allowed jsonb;
  v_item text;
begin
  select checkout_items into v_allowed
  from public.properties
  where id = new.property_id;
  if v_allowed is null then
    raise exception '숙소를 찾을 수 없습니다.';
  end if;
  if jsonb_typeof(new.checked_items) <> 'array'
     or jsonb_array_length(new.checked_items) not between 1 and 20 then
    raise exception '퇴실 체크 항목을 하나 이상 확인해 주세요.';
  end if;
  if (
    select count(*) from (
      select distinct value from jsonb_array_elements_text(new.checked_items)
    ) d
  ) <> jsonb_array_length(new.checked_items) then
    raise exception '퇴실 체크 항목이 중복됐습니다.';
  end if;
  for v_item in select jsonb_array_elements_text(new.checked_items) loop
    if not (v_allowed @> jsonb_build_array(v_item)) then
      raise exception '숙소에 등록된 퇴실 항목만 선택할 수 있습니다.';
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists checkout_reports_validate_items on public.checkout_reports;
create trigger checkout_reports_validate_items
  before insert on public.checkout_reports
  for each row execute function public.validate_checkout_items();

create or replace function public.validate_reservation_dates()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT'
     or new.checkin_at is distinct from old.checkin_at
     or new.checkout_at is distinct from old.checkout_at then
    if new.checkin_at > now() + interval '10 years'
       or new.checkout_at > now() + interval '10 years' then
      raise exception '예약은 오늘부터 10년 이내 날짜만 등록할 수 있습니다.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists reservations_validate_dates on public.reservations;
create trigger reservations_validate_dates
  before insert or update on public.reservations
  for each row execute function public.validate_reservation_dates();

commit;
