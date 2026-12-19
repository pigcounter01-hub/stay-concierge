-- 20261219040000_community_board.sql 분할 실행 7/13
-- 원본: supabase/migrations/20261219040000_community_board.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part13. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part13까지 끝나기 전에는 PR을 병합하지 않는다. 마지막 조각 전까지 테이블·RPC는 잠긴 상태다.

begin;

create or replace function public.community_report_completion(
  p_post_id uuid,
  p_note text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
  v_post public.community_help_posts;
begin
  if char_length(coalesce(p_note, '')) > 1000 then
    raise exception '내용이 너무 길어요. 줄여서 입력해 주세요.';
  end if;
  select * into v_post from public.community_help_posts
  where id = p_post_id for update;
  if v_post.id is null then
    raise exception '글을 찾을 수 없습니다.';
  end if;
  if v_post.status <> 'matched' or v_post.matched_helper_id <> v_uid then
    raise exception '매칭된 해결자만 완료 보고를 할 수 있어요.';
  end if;
  if v_post.completion_reported_at is not null then
    raise exception '이미 완료 보고를 했어요.';
  end if;
  update public.community_help_posts
  set completion_reported_at = now(),
      completion_note = trim(coalesce(p_note, ''))
  where id = p_post_id;
end;
$$;

create or replace function public.community_confirm_completion(p_post_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
  v_post public.community_help_posts;
begin
  select * into v_post from public.community_help_posts
  where id = p_post_id for update;
  if v_post.id is null or v_post.author_id <> v_uid then
    raise exception '글을 찾을 수 없습니다.';
  end if;
  if v_post.status <> 'matched' or v_post.completion_reported_at is null then
    raise exception '완료 보고를 받은 뒤에 확인할 수 있어요.';
  end if;
  update public.community_help_posts
  set status = 'completed', completed_at = now()
  where id = p_post_id;
end;
$$;

-- 취소: 요청자는 완료 전까지, 매칭된 해결자는 매칭 뒤 완료 전까지.
create or replace function public.community_cancel_help(
  p_post_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
  v_post public.community_help_posts;
begin
  if char_length(trim(coalesce(p_reason, ''))) not between 2 and 500 then
    raise exception '취소 사유를 2자 이상 입력해 주세요.';
  end if;
  select * into v_post from public.community_help_posts
  where id = p_post_id for update;
  if v_post.id is null then
    raise exception '글을 찾을 수 없습니다.';
  end if;
  if v_post.status in ('completed', 'cancelled') then
    raise exception '이미 끝난 글이에요.';
  end if;
  if v_post.author_id <> v_uid
     and not (v_post.status = 'matched' and v_post.matched_helper_id = v_uid) then
    raise exception '취소할 권한이 없어요.';
  end if;
  update public.community_help_posts
  set status = 'cancelled',
      cancelled_at = now(),
      cancelled_by = v_uid,
      cancel_reason = trim(p_reason)
  where id = p_post_id;
  update public.community_help_applications
  set status = 'rejected'
  where post_id = p_post_id and status = 'pending';
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. 물품 거래 쓰기 RPC (등록·수정·문의·확정·완료·취소)
-- ---------------------------------------------------------------------------
create or replace function public.community_validate_market_input(
  p_kind text,
  p_category text,
  p_condition text,
  p_title text,
  p_description text,
  p_price_krw integer,
  p_exchange_want text,
  p_region text,
  p_exact_address text,
  p_contact_phone text
)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_kind not in ('sale', 'exchange', 'free') then
    raise exception '거래 종류를 선택해 주세요.';
  end if;
  if p_category not in (
    'bedding', 'appliance', 'furniture', 'supplies',
    'cleaning_supplies', 'interior', 'other') then
    raise exception '종류를 선택해 주세요.';
  end if;
  if p_condition not in ('new', 'like_new', 'used') then
    raise exception '물품 상태를 선택해 주세요.';
  end if;
  if char_length(trim(coalesce(p_title, ''))) not between 2 and 100 then
    raise exception '제목은 2~100자로 입력해 주세요.';
  end if;
  if char_length(coalesce(p_description, '')) > 2000 then
    raise exception '설명은 2000자 이하로 입력해 주세요.';
  end if;
  if p_kind = 'sale'
     and (p_price_krw is null or p_price_krw not between 100 and 100000000) then
    raise exception '가격을 올바르게 입력해 주세요.';
  end if;
  if p_kind = 'exchange'
     and char_length(trim(coalesce(p_exchange_want, ''))) not between 1 and 200 then
    raise exception '교환 희망 물품을 입력해 주세요.';
  end if;
  if char_length(trim(coalesce(p_region, ''))) not between 1 and 80 then
    raise exception '지역은 1~80자로 입력해 주세요.';
  end if;
  if char_length(trim(coalesce(p_exact_address, ''))) not between 2 and 300 then
    raise exception '정확한 주소를 입력해 주세요. 거래 확정 후에만 공개돼요.';
  end if;
  if not public.community_valid_phone(p_contact_phone) then
    raise exception '연락처를 올바르게 입력해 주세요.';
  end if;
end;
$$;

create or replace function public.community_create_market(
  p_property_id uuid,
  p_kind text,
  p_category text,
  p_condition text,
  p_title text,
  p_description text,
  p_price_krw integer,
  p_exchange_want text,
  p_region text,
  p_exact_address text,
  p_contact_phone text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
  v_id uuid;
begin
  perform public.community_assert_own_published_property(v_uid, p_property_id);
  perform public.community_validate_market_input(
    p_kind, p_category, p_condition, p_title, p_description,
    p_price_krw, p_exchange_want, p_region, p_exact_address, p_contact_phone);
  perform pg_advisory_xact_lock(hashtext('community:market-post:' || v_uid::text));
  if (
    select count(*) from public.community_market_posts
    where author_id = v_uid and created_at > now() - interval '1 day'
  ) >= 20 then
    raise exception '물품 글은 하루 20개까지 올릴 수 있어요.';
  end if;
  insert into public.community_market_posts (
    author_id, property_id, kind, category, condition, title, description,
    price_krw, exchange_want, region, exact_address, contact_phone)
  values (
    v_uid, p_property_id, p_kind, p_category, p_condition,
    trim(p_title), trim(coalesce(p_description, '')),
    case when p_kind = 'sale' then p_price_krw else null end,
    case when p_kind = 'exchange' then trim(p_exchange_want) else '' end,
    trim(p_region), trim(p_exact_address), trim(p_contact_phone))
  returning id into v_id;
  return v_id;
end;
$$;

commit;
