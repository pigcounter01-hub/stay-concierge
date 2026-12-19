-- 20261219040000_community_board.sql 분할 실행 8/13
-- 원본: supabase/migrations/20261219040000_community_board.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part13. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part13까지 끝나기 전에는 PR을 병합하지 않는다. 마지막 조각 전까지 테이블·RPC는 잠긴 상태다.

begin;

create or replace function public.community_update_market(
  p_post_id uuid,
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
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
  v_post public.community_market_posts;
begin
  select * into v_post from public.community_market_posts
  where id = p_post_id for update;
  if v_post.id is null or v_post.author_id <> v_uid then
    raise exception '글을 찾을 수 없습니다.';
  end if;
  if v_post.status <> 'open' or v_post.hidden_at is not null then
    raise exception '거래 중인 글만 수정할 수 있어요.';
  end if;
  perform public.community_assert_own_published_property(v_uid, p_property_id);
  perform public.community_validate_market_input(
    p_kind, p_category, p_condition, p_title, p_description,
    p_price_krw, p_exchange_want, p_region, p_exact_address, p_contact_phone);
  update public.community_market_posts
  set property_id = p_property_id,
      kind = p_kind,
      category = p_category,
      condition = p_condition,
      title = trim(p_title),
      description = trim(coalesce(p_description, '')),
      price_krw = case when p_kind = 'sale' then p_price_krw else null end,
      exchange_want = case
        when p_kind = 'exchange' then trim(p_exchange_want) else '' end,
      region = trim(p_region),
      exact_address = trim(p_exact_address),
      contact_phone = trim(p_contact_phone)
  where id = p_post_id;
end;
$$;

create or replace function public.community_inquire_market(
  p_post_id uuid,
  p_message text,
  p_offer_text text,
  p_contact_phone text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
  v_post public.community_market_posts;
  v_id uuid;
begin
  if char_length(trim(coalesce(p_message, ''))) not between 1 and 500 then
    raise exception '문의 내용을 입력해 주세요.';
  end if;
  if char_length(coalesce(p_offer_text, '')) > 200 then
    raise exception '교환 제안은 200자 이하로 입력해 주세요.';
  end if;
  if not public.community_valid_phone(p_contact_phone) then
    raise exception '연락처를 올바르게 입력해 주세요.';
  end if;
  select * into v_post from public.community_market_posts
  where id = p_post_id for update;
  if v_post.id is null or v_post.hidden_at is not null then
    raise exception '글을 찾을 수 없습니다.';
  end if;
  if v_post.author_id = v_uid then
    raise exception '내 글에는 문의할 수 없어요.';
  end if;
  if public.community_blocked_pair(v_post.author_id, v_uid) then
    raise exception '글을 찾을 수 없습니다.';
  end if;
  if v_post.status <> 'open' then
    raise exception '거래가 끝난 글이에요.';
  end if;
  perform pg_advisory_xact_lock(hashtext('community:inquire:' || v_uid::text));
  if exists (
    select 1 from public.community_market_inquiries
    where post_id = p_post_id and inquirer_id = v_uid
      and status <> 'withdrawn'
  ) then
    raise exception '이미 문의한 글이에요.';
  end if;
  if (
    select count(*) from public.community_market_inquiries
    where inquirer_id = v_uid and created_at > now() - interval '1 hour'
  ) >= 30 then
    raise exception '문의가 너무 많아요. 잠시 뒤 다시 시도해 주세요.';
  end if;
  insert into public.community_market_inquiries (
    post_id, inquirer_id, message, offer_text, contact_phone)
  values (p_post_id, v_uid, trim(p_message),
    trim(coalesce(p_offer_text, '')), trim(p_contact_phone))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.community_withdraw_inquiry(p_inquiry_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
  v_inq public.community_market_inquiries;
begin
  select * into v_inq from public.community_market_inquiries
  where id = p_inquiry_id for update;
  if v_inq.id is null or v_inq.inquirer_id <> v_uid then
    raise exception '문의를 찾을 수 없습니다.';
  end if;
  if v_inq.status <> 'pending' then
    raise exception '대기 중인 문의만 취소할 수 있어요.';
  end if;
  update public.community_market_inquiries
  set status = 'withdrawn' where id = p_inquiry_id;
end;
$$;

-- 거래 확정: 판매자가 문의를 선택하면 주소·연락처가 서로 공개된다.
create or replace function public.community_accept_inquiry(
  p_inquiry_id uuid,
  p_delivery_method text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
  v_inq public.community_market_inquiries;
  v_post public.community_market_posts;
begin
  if p_delivery_method not in ('direct', 'parcel') then
    raise exception '거래 방식을 선택해 주세요.';
  end if;
  select * into v_inq from public.community_market_inquiries
  where id = p_inquiry_id;
  if v_inq.id is null then
    raise exception '문의를 찾을 수 없습니다.';
  end if;
  select * into v_post from public.community_market_posts
  where id = v_inq.post_id for update;
  if v_post.author_id <> v_uid then
    raise exception '판매자만 거래를 확정할 수 있어요.';
  end if;
  if v_post.status <> 'open' or v_post.hidden_at is not null then
    raise exception '거래 중인 글만 확정할 수 있어요.';
  end if;
  if v_inq.status <> 'pending' then
    raise exception '대기 중인 문의만 선택할 수 있어요.';
  end if;
  if public.is_operator_suspended(v_inq.inquirer_id)
     or not public.community_is_verified(v_inq.inquirer_id) then
    raise exception '문의자가 현재 인증 상태가 아니에요.';
  end if;
  update public.community_market_posts
  set status = 'reserved',
      buyer_id = v_inq.inquirer_id,
      delivery_method = p_delivery_method,
      reserved_at = now()
  where id = v_post.id;
  update public.community_market_inquiries
  set status = 'accepted' where id = p_inquiry_id;
  update public.community_market_inquiries
  set status = 'rejected'
  where post_id = v_post.id and id <> p_inquiry_id and status = 'pending';
end;
$$;

create or replace function public.community_complete_market(p_post_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
  v_post public.community_market_posts;
begin
  select * into v_post from public.community_market_posts
  where id = p_post_id for update;
  if v_post.id is null then
    raise exception '글을 찾을 수 없습니다.';
  end if;
  if v_post.status <> 'reserved' then
    raise exception '거래 확정 뒤에만 완료할 수 있어요.';
  end if;
  if v_post.author_id <> v_uid and v_post.buyer_id <> v_uid then
    raise exception '거래 당사자만 완료할 수 있어요.';
  end if;
  update public.community_market_posts
  set status = 'completed', completed_at = now()
  where id = p_post_id;
end;
$$;

commit;
