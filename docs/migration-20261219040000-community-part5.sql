-- 20261219040000_community_board.sql 분할 실행 5/13
-- 원본: supabase/migrations/20261219040000_community_board.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part13. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part13까지 끝나기 전에는 PR을 병합하지 않는다. 마지막 조각 전까지 테이블·RPC는 잠긴 상태다.

begin;

-- 물품 상세. 연락처는 거래 확정 뒤 당사자·관리자에게만 실린다.
create or replace function public.community_get_market(p_post_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_viewer();
  v_master boolean := public.is_master_aal2();
  v_post public.community_market_posts;
  v_participant boolean;
  v_visible_contact boolean;
  v_buyer_phone text;
begin
  select * into v_post
  from public.community_market_posts where id = p_post_id;
  if v_post.id is null then
    raise exception '글을 찾을 수 없습니다.';
  end if;
  v_participant := v_post.author_id = v_uid or v_post.buyer_id = v_uid;
  if v_post.hidden_at is not null and not v_participant and not v_master then
    raise exception '글을 찾을 수 없습니다.';
  end if;
  if not v_participant and not v_master
     and public.community_blocked_pair(v_post.author_id, v_uid) then
    raise exception '글을 찾을 수 없습니다.';
  end if;
  v_visible_contact := public.community_contact_visible(
    v_post.status, v_post.completed_at);
  select contact_phone into v_buyer_phone
  from public.community_market_inquiries
  where post_id = v_post.id and status = 'accepted'
  limit 1;
  return jsonb_build_object(
    'post', public.community_market_json(v_post, v_uid),
    'inquiries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id,
        'inquirer', public.community_author_json(i.inquirer_id),
        'message', i.message,
        'offer_text', i.offer_text,
        'status', i.status,
        'created_at', i.created_at
      ) order by i.created_at)
      from public.community_market_inquiries i
      where i.post_id = v_post.id
        and i.status <> 'withdrawn'
        and (v_post.author_id = v_uid or v_master or i.inquirer_id = v_uid)
    ), '[]'::jsonb),
    'reviews', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id,
        'reviewer_id', r.reviewer_id,
        'reviewee_id', r.reviewee_id,
        'rating', r.rating,
        'comment', r.comment,
        'created_at', r.created_at
      ) order by r.created_at)
      from public.community_reviews r
      where r.market_post_id = v_post.id
    ), '[]'::jsonb),
    'photos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', ph.id,
        'kind', ph.kind,
        'storage_path', ph.storage_path,
        'file_name', ph.file_name,
        'created_at', ph.created_at
      ) order by ph.created_at)
      from public.community_photos ph
      where ph.market_post_id = v_post.id
        and ph.uploaded_at is not null
    ), '[]'::jsonb),
    'seller_contact', case
      when v_post.author_id = v_uid or v_master
        or (v_post.buyer_id = v_uid and v_visible_contact)
      then jsonb_build_object(
        'name', coalesce(
          (select display_name from public.profiles
           where id = v_post.author_id), ''),
        'phone', v_post.contact_phone,
        'address', v_post.exact_address)
      else null end,
    'buyer_contact', case
      when v_post.buyer_id is not null
        and (v_post.buyer_id = v_uid or v_master
          or (v_post.author_id = v_uid and v_visible_contact))
      then jsonb_build_object(
        'name', coalesce(
          (select display_name from public.profiles
           where id = v_post.buyer_id), ''),
        'phone', coalesce(v_buyer_phone, ''),
        'address', coalesce(
          public.community_default_address(v_post.buyer_id), ''))
      else null end
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. 긴급 도움 쓰기 RPC (등록·수정·지원·매칭·완료·취소)
-- ---------------------------------------------------------------------------
create or replace function public.community_assert_own_published_property(
  p_uid uuid,
  p_property_id uuid
)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.properties
    where id = p_property_id and owner_id = p_uid
      and published = true and is_active = true
  ) then
    raise exception '발행된 본인 숙소를 기준으로 선택해 주세요.';
  end if;
end;
$$;

create or replace function public.community_validate_help_input(
  p_category text,
  p_region text,
  p_description text,
  p_reward_krw integer,
  p_deadline_at timestamptz,
  p_exact_address text,
  p_contact_phone text,
  p_keep_deadline boolean default false
)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_category not in (
    'doorlock', 'hvac', 'plumbing', 'electric',
    'cleaning_cover', 'key_delivery', 'guest_care', 'other') then
    raise exception '종류를 선택해 주세요.';
  end if;
  if char_length(trim(coalesce(p_region, ''))) not between 1 and 80 then
    raise exception '지역은 1~80자로 입력해 주세요.';
  end if;
  if char_length(trim(coalesce(p_description, ''))) not between 5 and 2000 then
    raise exception '설명은 5~2000자로 입력해 주세요.';
  end if;
  if p_reward_krw is null or p_reward_krw not between 10000 and 300000 then
    raise exception '사례금은 1만~30만 원 사이로 입력해 주세요.';
  end if;
  if not p_keep_deadline then
    if p_deadline_at is null or p_deadline_at <= now() then
      raise exception '마감 시간은 지금보다 뒤여야 해요.';
    end if;
    if p_deadline_at > now() + interval '7 days' then
      raise exception '마감은 7일 이내로 정해 주세요.';
    end if;
  end if;
  if char_length(trim(coalesce(p_exact_address, ''))) not between 2 and 300 then
    raise exception '정확한 주소를 입력해 주세요. 매칭 후에만 공개돼요.';
  end if;
  if not public.community_valid_phone(p_contact_phone) then
    raise exception '연락처를 올바르게 입력해 주세요.';
  end if;
end;
$$;

create or replace function public.community_create_help(
  p_property_id uuid,
  p_category text,
  p_region text,
  p_description text,
  p_reward_krw integer,
  p_deadline_at timestamptz,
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
  perform public.community_validate_help_input(
    p_category, p_region, p_description, p_reward_krw,
    p_deadline_at, p_exact_address, p_contact_phone);
  perform pg_advisory_xact_lock(hashtext('community:help-post:' || v_uid::text));
  if (
    select count(*) from public.community_help_posts
    where author_id = v_uid and created_at > now() - interval '1 hour'
  ) >= 5 then
    raise exception '긴급 도움 글은 시간당 5개까지 올릴 수 있어요.';
  end if;
  insert into public.community_help_posts (
    author_id, property_id, category, region, description,
    reward_krw, deadline_at, exact_address, contact_phone)
  values (
    v_uid, p_property_id, p_category, trim(p_region), trim(p_description),
    p_reward_krw, p_deadline_at, trim(p_exact_address), trim(p_contact_phone))
  returning id into v_id;
  return v_id;
end;
$$;

commit;
