-- 20261219040000_community_board.sql 분할 실행 3/13
-- 원본: supabase/migrations/20261219040000_community_board.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part13. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part13까지 끝나기 전에는 PR을 병합하지 않는다. 마지막 조각 전까지 테이블·RPC는 잠긴 상태다.

begin;

-- 글 JSON. exact_address/contact_phone은 절대 포함하지 않는다.
create or replace function public.community_help_json(
  p_post public.community_help_posts,
  p_viewer uuid
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', p_post.id,
    'author', public.community_author_json(p_post.author_id),
    'is_mine', p_post.author_id = p_viewer,
    'property_id', p_post.property_id,
    'category', p_post.category,
    'region', p_post.region,
    'description', p_post.description,
    'reward_krw', p_post.reward_krw,
    'deadline_at', p_post.deadline_at,
    'status', p_post.status,
    'matched_helper_id', p_post.matched_helper_id,
    'matched_at', p_post.matched_at,
    'completion_reported_at', p_post.completion_reported_at,
    'completion_note', p_post.completion_note,
    'completed_at', p_post.completed_at,
    'cancelled_at', p_post.cancelled_at,
    'cancel_reason', p_post.cancel_reason,
    'application_count', (
      select count(*) from public.community_help_applications
      where post_id = p_post.id and status <> 'withdrawn'),
    'my_application_status', (
      select status from public.community_help_applications
      where post_id = p_post.id and applicant_id = p_viewer
        and status <> 'withdrawn'
      order by created_at desc limit 1),
    'photo_count', (
      select count(*) from public.community_photos
      where help_post_id = p_post.id and uploaded_at is not null),
    'hidden', p_post.hidden_at is not null,
    'created_at', p_post.created_at,
    'updated_at', p_post.updated_at
  );
$$;

create or replace function public.community_market_json(
  p_post public.community_market_posts,
  p_viewer uuid
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', p_post.id,
    'author', public.community_author_json(p_post.author_id),
    'is_mine', p_post.author_id = p_viewer,
    'property_id', p_post.property_id,
    'kind', p_post.kind,
    'category', p_post.category,
    'condition', p_post.condition,
    'title', p_post.title,
    'description', p_post.description,
    'price_krw', p_post.price_krw,
    'exchange_want', p_post.exchange_want,
    'region', p_post.region,
    'status', p_post.status,
    'buyer_id', p_post.buyer_id,
    'delivery_method', p_post.delivery_method,
    'reserved_at', p_post.reserved_at,
    'completed_at', p_post.completed_at,
    'cancelled_at', p_post.cancelled_at,
    'cancel_reason', p_post.cancel_reason,
    'inquiry_count', (
      select count(*) from public.community_market_inquiries
      where post_id = p_post.id and status <> 'withdrawn'),
    'my_inquiry_status', (
      select status from public.community_market_inquiries
      where post_id = p_post.id and inquirer_id = p_viewer
        and status <> 'withdrawn'
      order by created_at desc limit 1),
    'photo_count', (
      select count(*) from public.community_photos
      where market_post_id = p_post.id and uploaded_at is not null),
    'hidden', p_post.hidden_at is not null,
    'created_at', p_post.created_at,
    'updated_at', p_post.updated_at
  );
$$;

-- 상대 연락처 카드용 기본 주소(발행 숙소 기준). 당사자 공개 시에만 호출한다.
create or replace function public.community_default_address(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select trim(coalesce(address_detail, '') || ' ' || coalesce(unit_info, ''))
  from public.properties
  where owner_id = p_user_id and published = true and is_active = true
  order by created_at
  limit 1;
$$;

-- ---------------------------------------------------------------------------
-- 4. 내 상태·목록·상세 조회 RPC
-- ---------------------------------------------------------------------------
create or replace function public.community_my_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_property public.properties;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;
  select * into v_property
  from public.properties
  where owner_id = v_uid and published = true and is_active = true
  order by created_at
  limit 1;
  return jsonb_build_object(
    'verified', public.community_is_verified(v_uid),
    'suspended', public.is_operator_suspended(v_uid),
    'published_property_count', (
      select count(*) from public.properties
      where owner_id = v_uid and published = true and is_active = true),
    'display_name', coalesce(
      (select display_name from public.profiles where id = v_uid), ''),
    'default_region', coalesce(v_property.address_area, ''),
    'default_address', trim(
      coalesce(v_property.address_detail, '')
      || ' ' || coalesce(v_property.unit_info, '')),
    'default_phone', coalesce(v_property.operator_phone, ''),
    'rating_average', (
      select round(avg(rating)::numeric, 1)
      from public.community_reviews where reviewee_id = v_uid),
    'rating_count', (
      select count(*) from public.community_reviews
      where reviewee_id = v_uid),
    'completed_count',
      (select count(*) from public.community_help_posts
        where status = 'completed'
          and (author_id = v_uid or matched_helper_id = v_uid))
      + (select count(*) from public.community_market_posts
        where status = 'completed'
          and (author_id = v_uid or buyer_id = v_uid))
  );
end;
$$;

-- 긴급 도움 목록: 모집 중(마감 전) + 내 글 + 참여 중 글. 내 지역 우선.
create or replace function public.community_list_help(
  p_limit integer default 200
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_viewer();
  v_master boolean := public.is_master_aal2();
begin
  return coalesce((
    select jsonb_agg(item order by item_sort)
    from (
      select
        public.community_help_json(h, v_uid) as item,
        (case when h.region in (
           select address_area from public.properties
           where owner_id = v_uid and published = true and is_active = true
             and address_area <> '')
         then 0 else 1 end)::text
        || '|' || h.deadline_at::text as item_sort
      from public.community_help_posts h
      where (h.hidden_at is null or h.author_id = v_uid or v_master)
        and (
          h.author_id = v_uid
          or v_master
          or not public.community_blocked_pair(h.author_id, v_uid)
        )
        and (
          (h.status = 'open' and h.deadline_at > now())
          or h.author_id = v_uid
          or h.matched_helper_id = v_uid
          or v_master
          or exists (
            select 1 from public.community_help_applications a
            where a.post_id = h.id and a.applicant_id = v_uid
              and a.status <> 'withdrawn')
        )
      order by item_sort
      limit least(greatest(coalesce(p_limit, 200), 1), 200)
    ) listed
  ), '[]'::jsonb);
end;
$$;

commit;
