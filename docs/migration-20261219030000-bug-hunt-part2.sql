-- 20261219030000_bug_hunt_fixes.sql 분할 실행 2/2: 재검수·입력 검증·퇴실 항목·예약 상한
-- 원본: supabase/migrations/20261219030000_bug_hunt_fixes.sql (347줄, 브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part2. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part2까지 끝나기 전에는 PR을 병합하지 않는다.

begin;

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
