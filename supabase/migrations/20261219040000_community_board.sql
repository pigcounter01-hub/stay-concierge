-- Stay Concierge 운영자 커뮤니티 게시판 (긴급 도움 + 물품 거래)
-- 기획: operator-community-planning-2026-12-19.md
-- 적용 순서: 20261219030000까지 적용된 DB에 이 파일을 적용한 뒤 PR을 병합한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- 재실행 안전: create table/index if not exists, create or replace,
--   drop policy if exists + create, revoke/grant 반복 가능.
--   전체를 한 트랜잭션으로 묶는다. docs 분할본은 part 순서대로 실행하며,
--   마지막 part(권한 부여) 전까지 테이블·RPC는 잠긴 상태다.
--
-- 보안 원칙:
-- - 게스트(anon) 권한 없음. 인증 운영자(발행 숙소 1개 이상, 미정지)만 이용.
-- - 주소·연락처 컬럼은 클라이언트에 grant하지 않는다. 매칭/거래 확정 뒤
--   당사자에게만 상세 RPC 응답으로 공개하고, 완료 7일 뒤 다시 가린다.
-- - 쓰기는 전부 security definer RPC가 상태 전이·검증·rate limit을 강제한다.
-- - 돈은 1단계 직접 송금이라 금액은 기록만 하고 보관하지 않는다.
-- - 사진은 비공개 버킷 + 서명 URL. 완료 사진은 당사자·관리자만 본다.

begin;

-- === PART 1 ===
-- ---------------------------------------------------------------------------
-- 1. 긴급 도움·물품 글과 지원·문의 테이블
-- ---------------------------------------------------------------------------
create table if not exists public.community_help_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles (id) on delete cascade,
  property_id uuid references public.properties (id) on delete set null,
  category text not null check (category in (
    'doorlock', 'hvac', 'plumbing', 'electric',
    'cleaning_cover', 'key_delivery', 'guest_care', 'other')),
  region text not null check (char_length(trim(region)) between 1 and 80),
  description text not null
    check (char_length(trim(description)) between 5 and 2000),
  reward_krw integer not null check (reward_krw between 10000 and 300000),
  deadline_at timestamptz not null,
  -- 비공개: 클라이언트 grant 금지, RPC로만 당사자에게 공개
  exact_address text not null default ''
    check (char_length(trim(exact_address)) between 2 and 300),
  contact_phone text not null default ''
    check (char_length(trim(contact_phone)) between 9 and 30),
  status text not null default 'open'
    check (status in ('open', 'matched', 'completed', 'cancelled')),
  matched_helper_id uuid references public.profiles (id) on delete set null,
  matched_at timestamptz,
  completion_reported_at timestamptz,
  completion_note text not null default ''
    check (char_length(completion_note) <= 1000),
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles (id) on delete set null,
  cancel_reason text not null default ''
    check (char_length(cancel_reason) <= 500),
  hidden_at timestamptz,
  hidden_reason text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists community_help_status_idx
  on public.community_help_posts (status, deadline_at);
create index if not exists community_help_author_idx
  on public.community_help_posts (author_id, created_at desc);
create index if not exists community_help_helper_idx
  on public.community_help_posts (matched_helper_id, created_at desc);

create table if not exists public.community_help_applications (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null
    references public.community_help_posts (id) on delete cascade,
  applicant_id uuid not null references public.profiles (id) on delete cascade,
  eta_minutes integer not null check (eta_minutes between 5 and 1440),
  message text not null default '' check (char_length(message) <= 500),
  -- 비공개: 매칭 뒤 요청자에게만 RPC로 공개
  contact_phone text not null default ''
    check (char_length(trim(contact_phone)) between 9 and 30),
  status text not null default 'pending'
    check (status in ('pending', 'selected', 'rejected', 'withdrawn')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- 중복 지원 금지(취소한 지원은 다시 지원 가능)
create unique index if not exists community_help_app_unique_idx
  on public.community_help_applications (post_id, applicant_id)
  where status <> 'withdrawn';
create index if not exists community_help_app_post_idx
  on public.community_help_applications (post_id, created_at);
create index if not exists community_help_app_applicant_idx
  on public.community_help_applications (applicant_id, created_at desc);

create table if not exists public.community_market_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles (id) on delete cascade,
  property_id uuid references public.properties (id) on delete set null,
  kind text not null check (kind in ('sale', 'exchange', 'free')),
  category text not null check (category in (
    'bedding', 'appliance', 'furniture', 'supplies',
    'cleaning_supplies', 'interior', 'other')),
  condition text not null check (condition in ('new', 'like_new', 'used')),
  title text not null check (char_length(trim(title)) between 2 and 100),
  description text not null default ''
    check (char_length(description) <= 2000),
  price_krw integer check (price_krw is null or price_krw between 100 and 100000000),
  exchange_want text not null default ''
    check (char_length(exchange_want) <= 200),
  region text not null check (char_length(trim(region)) between 1 and 80),
  -- 비공개: 클라이언트 grant 금지, RPC로만 당사자에게 공개
  exact_address text not null default ''
    check (char_length(trim(exact_address)) between 2 and 300),
  contact_phone text not null default ''
    check (char_length(trim(contact_phone)) between 9 and 30),
  status text not null default 'open'
    check (status in ('open', 'reserved', 'completed', 'cancelled')),
  buyer_id uuid references public.profiles (id) on delete set null,
  delivery_method text check (delivery_method in ('direct', 'parcel')),
  reserved_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles (id) on delete set null,
  cancel_reason text not null default ''
    check (char_length(cancel_reason) <= 500),
  hidden_at timestamptz,
  hidden_reason text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (kind = 'sale' and price_krw is not null)
    or (kind <> 'sale' and price_krw is null)
  ),
  check (kind <> 'exchange' or char_length(trim(exchange_want)) >= 1)
);
create index if not exists community_market_status_idx
  on public.community_market_posts (status, created_at desc);
create index if not exists community_market_author_idx
  on public.community_market_posts (author_id, created_at desc);
create index if not exists community_market_buyer_idx
  on public.community_market_posts (buyer_id, created_at desc);

create table if not exists public.community_market_inquiries (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null
    references public.community_market_posts (id) on delete cascade,
  inquirer_id uuid not null references public.profiles (id) on delete cascade,
  message text not null check (char_length(trim(message)) between 1 and 500),
  offer_text text not null default '' check (char_length(offer_text) <= 200),
  -- 비공개: 거래 확정 뒤 판매자에게만 RPC로 공개
  contact_phone text not null default ''
    check (char_length(trim(contact_phone)) between 9 and 30),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'rejected', 'withdrawn')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists community_market_inq_unique_idx
  on public.community_market_inquiries (post_id, inquirer_id)
  where status <> 'withdrawn';
create index if not exists community_market_inq_post_idx
  on public.community_market_inquiries (post_id, created_at);
create index if not exists community_market_inq_inquirer_idx
  on public.community_market_inquiries (inquirer_id, created_at desc);

-- RLS를 켜고 직접 접근은 잠근다. 정책·컬럼 grant는 마지막 part에서 연다.
alter table public.community_help_posts enable row level security;
alter table public.community_help_applications enable row level security;
alter table public.community_market_posts enable row level security;
alter table public.community_market_inquiries enable row level security;
revoke all on public.community_help_posts from public, anon, authenticated;
revoke all on public.community_help_applications from public, anon, authenticated;
revoke all on public.community_market_posts from public, anon, authenticated;
revoke all on public.community_market_inquiries from public, anon, authenticated;

drop trigger if exists community_help_posts_set_updated_at
  on public.community_help_posts;
create trigger community_help_posts_set_updated_at
  before update on public.community_help_posts
  for each row execute function public.set_updated_at();
drop trigger if exists community_help_applications_set_updated_at
  on public.community_help_applications;
create trigger community_help_applications_set_updated_at
  before update on public.community_help_applications
  for each row execute function public.set_updated_at();
drop trigger if exists community_market_posts_set_updated_at
  on public.community_market_posts;
create trigger community_market_posts_set_updated_at
  before update on public.community_market_posts
  for each row execute function public.set_updated_at();
drop trigger if exists community_market_inquiries_set_updated_at
  on public.community_market_inquiries;
create trigger community_market_inquiries_set_updated_at
  before update on public.community_market_inquiries
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. 후기·신고·차단·사진 테이블
-- ---------------------------------------------------------------------------
create table if not exists public.community_reviews (
  id uuid primary key default gen_random_uuid(),
  help_post_id uuid
    references public.community_help_posts (id) on delete cascade,
  market_post_id uuid
    references public.community_market_posts (id) on delete cascade,
  reviewer_id uuid not null references public.profiles (id) on delete cascade,
  reviewee_id uuid not null references public.profiles (id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 500),
  created_at timestamptz not null default now(),
  check ((help_post_id is null) <> (market_post_id is null)),
  check (reviewer_id <> reviewee_id)
);
-- 후기 중복 금지(글당 작성자 1개)
create unique index if not exists community_reviews_help_unique_idx
  on public.community_reviews (help_post_id, reviewer_id)
  where help_post_id is not null;
create unique index if not exists community_reviews_market_unique_idx
  on public.community_reviews (market_post_id, reviewer_id)
  where market_post_id is not null;
create index if not exists community_reviews_reviewee_idx
  on public.community_reviews (reviewee_id, created_at desc);

create table if not exists public.community_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  target_type text not null check (target_type in ('help', 'market')),
  target_id uuid not null,
  reason text not null check (reason in (
    'spam', 'fraud', 'prohibited_item', 'abuse', 'privacy', 'other')),
  detail text not null default '' check (char_length(detail) <= 1000),
  status text not null default 'open'
    check (status in ('open', 'resolved', 'dismissed')),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id) on delete set null,
  resolution_reason text not null default '',
  created_at timestamptz not null default now(),
  unique (reporter_id, target_type, target_id)
);
create index if not exists community_reports_status_idx
  on public.community_reports (status, created_at desc);

-- === PART 2 ===
create table if not exists public.community_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table if not exists public.community_photos (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  help_post_id uuid
    references public.community_help_posts (id) on delete cascade,
  market_post_id uuid
    references public.community_market_posts (id) on delete cascade,
  kind text not null default 'post' check (kind in ('post', 'completion')),
  storage_path text not null unique,
  file_name text not null default '' check (char_length(file_name) <= 200),
  content_type text not null
    check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer not null check (size_bytes between 1 and 5242880),
  uploaded_at timestamptz,
  created_at timestamptz not null default now(),
  check ((help_post_id is null) <> (market_post_id is null)),
  check (kind = 'post' or help_post_id is not null)
);
create index if not exists community_photos_help_idx
  on public.community_photos (help_post_id, created_at);
create index if not exists community_photos_market_idx
  on public.community_photos (market_post_id, created_at);
create index if not exists community_photos_owner_idx
  on public.community_photos (owner_id, created_at desc);

alter table public.community_reviews enable row level security;
alter table public.community_reports enable row level security;
alter table public.community_blocks enable row level security;
alter table public.community_photos enable row level security;
revoke all on public.community_reviews from public, anon, authenticated;
revoke all on public.community_reports from public, anon, authenticated;
revoke all on public.community_blocks from public, anon, authenticated;
revoke all on public.community_photos from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. 내부 헬퍼 (클라이언트 직접 호출 금지, 마지막 part에서 revoke)
-- ---------------------------------------------------------------------------
-- 인증 운영자: 정지되지 않았고 발행·활성 숙소가 1개 이상.
create or replace function public.community_is_verified(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user_id is not null
    and exists (
      select 1 from public.profiles
      where id = p_user_id and suspended_at is null
    )
    and exists (
      select 1 from public.properties
      where owner_id = p_user_id and published = true and is_active = true
    );
$$;

-- 쓰기 주체 확인. 정지 운영자는 여기서 막힌다.
create or replace function public.community_assert_verified()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if public.is_operator_suspended(v_uid) then
    raise exception '정지된 계정은 커뮤니티를 이용할 수 없습니다.';
  end if;
  if not public.community_is_verified(v_uid) then
    raise exception '숙소를 1개 이상 발행한 인증 운영자만 이용할 수 있습니다.';
  end if;
  return v_uid;
end;
$$;

-- 조회 주체 확인. 관리자는 MFA(aal2) 세션으로 전체를 본다.
create or replace function public.community_assert_viewer()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if public.is_master_aal2() then
    return v_uid;
  end if;
  return public.community_assert_verified();
end;
$$;

create or replace function public.community_blocked_pair(
  p_a uuid,
  p_b uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.community_blocks
    where (blocker_id = p_a and blocked_id = p_b)
       or (blocker_id = p_b and blocked_id = p_a)
  );
$$;

-- 연락처 공개 기간: 매칭/확정 중이거나 완료 후 7일 이내.
create or replace function public.community_contact_visible(
  p_status text,
  p_completed_at timestamptz
)
returns boolean
language sql
stable
as $$
  select p_status in ('matched', 'reserved')
    or (
      p_status = 'completed'
      and p_completed_at is not null
      and p_completed_at > now() - interval '7 days'
    );
$$;

-- 전화번호 형식: 숫자 9~15자리.
create or replace function public.community_valid_phone(p_phone text)
returns boolean
language sql
immutable
as $$
  select char_length(trim(coalesce(p_phone, ''))) between 9 and 30
    and char_length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'))
      between 9 and 15;
$$;

-- 작성자 신뢰 정보(평점·후기 수·완료 건수). 연락처는 포함하지 않는다.
create or replace function public.community_author_json(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', p_user_id,
    'display_name', coalesce(
      (select display_name from public.profiles where id = p_user_id), ''),
    'rating_average', (
      select round(avg(rating)::numeric, 1)
      from public.community_reviews where reviewee_id = p_user_id),
    'rating_count', (
      select count(*) from public.community_reviews
      where reviewee_id = p_user_id),
    'completed_count',
      (select count(*) from public.community_help_posts
        where status = 'completed'
          and (author_id = p_user_id or matched_helper_id = p_user_id))
      + (select count(*) from public.community_market_posts
        where status = 'completed'
          and (author_id = p_user_id or buyer_id = p_user_id))
  );
$$;

-- === PART 3 ===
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

-- === PART 4 ===
create or replace function public.community_list_market(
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
        public.community_market_json(m, v_uid) as item,
        (case when m.region in (
           select address_area from public.properties
           where owner_id = v_uid and published = true and is_active = true
             and address_area <> '')
         then 0 else 1 end)::text
        || '|' || (extract(epoch from m.created_at) * -1)::text as item_sort
      from public.community_market_posts m
      where (m.hidden_at is null or m.author_id = v_uid or v_master)
        and (
          m.author_id = v_uid
          or v_master
          or not public.community_blocked_pair(m.author_id, v_uid)
        )
        and (
          m.status = 'open'
          or m.author_id = v_uid
          or m.buyer_id = v_uid
          or v_master
          or exists (
            select 1 from public.community_market_inquiries i
            where i.post_id = m.id and i.inquirer_id = v_uid
              and i.status <> 'withdrawn')
        )
      order by item_sort
      limit least(greatest(coalesce(p_limit, 200), 1), 200)
    ) listed
  ), '[]'::jsonb);
end;
$$;

-- 긴급 도움 상세. 연락처는 매칭 뒤 당사자·관리자에게만 실린다.
create or replace function public.community_get_help(p_post_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_viewer();
  v_master boolean := public.is_master_aal2();
  v_post public.community_help_posts;
  v_participant boolean;
  v_visible_contact boolean;
  v_helper_phone text;
begin
  select * into v_post
  from public.community_help_posts where id = p_post_id;
  if v_post.id is null then
    raise exception '글을 찾을 수 없습니다.';
  end if;
  v_participant := v_post.author_id = v_uid
    or v_post.matched_helper_id = v_uid;
  if v_post.hidden_at is not null and not v_participant and not v_master then
    raise exception '글을 찾을 수 없습니다.';
  end if;
  if not v_participant and not v_master
     and public.community_blocked_pair(v_post.author_id, v_uid) then
    raise exception '글을 찾을 수 없습니다.';
  end if;
  v_visible_contact := public.community_contact_visible(
    v_post.status, v_post.completed_at);
  select contact_phone into v_helper_phone
  from public.community_help_applications
  where post_id = v_post.id and status = 'selected'
  limit 1;
  return jsonb_build_object(
    'post', public.community_help_json(v_post, v_uid),
    'applications', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id,
        'applicant', public.community_author_json(a.applicant_id),
        'eta_minutes', a.eta_minutes,
        'message', a.message,
        'status', a.status,
        'created_at', a.created_at
      ) order by a.created_at)
      from public.community_help_applications a
      where a.post_id = v_post.id
        and a.status <> 'withdrawn'
        and (v_post.author_id = v_uid or v_master or a.applicant_id = v_uid)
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
      where r.help_post_id = v_post.id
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
      where ph.help_post_id = v_post.id
        and ph.uploaded_at is not null
        and (ph.kind = 'post' or v_participant or v_master)
    ), '[]'::jsonb),
    'requester_contact', case
      when v_post.author_id = v_uid or v_master
        or (v_post.matched_helper_id = v_uid and v_visible_contact)
      then jsonb_build_object(
        'name', coalesce(
          (select display_name from public.profiles
           where id = v_post.author_id), ''),
        'phone', v_post.contact_phone,
        'address', v_post.exact_address)
      else null end,
    'helper_contact', case
      when v_post.matched_helper_id is not null
        and (v_post.matched_helper_id = v_uid or v_master
          or (v_post.author_id = v_uid and v_visible_contact))
      then jsonb_build_object(
        'name', coalesce(
          (select display_name from public.profiles
           where id = v_post.matched_helper_id), ''),
        'phone', coalesce(v_helper_phone, ''),
        'address', coalesce(
          public.community_default_address(v_post.matched_helper_id), ''))
      else null end
  );
end;
$$;

-- === PART 5 ===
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

-- === PART 6 ===
-- 수정은 모집 중일 때만. 마감을 그대로 두면 지난 마감도 유지할 수 있다.
create or replace function public.community_update_help(
  p_post_id uuid,
  p_property_id uuid,
  p_category text,
  p_region text,
  p_description text,
  p_reward_krw integer,
  p_deadline_at timestamptz,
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
  v_post public.community_help_posts;
begin
  select * into v_post from public.community_help_posts
  where id = p_post_id for update;
  if v_post.id is null or v_post.author_id <> v_uid then
    raise exception '글을 찾을 수 없습니다.';
  end if;
  if v_post.status <> 'open' or v_post.hidden_at is not null then
    raise exception '모집 중인 글만 수정할 수 있어요.';
  end if;
  perform public.community_assert_own_published_property(v_uid, p_property_id);
  perform public.community_validate_help_input(
    p_category, p_region, p_description, p_reward_krw,
    p_deadline_at, p_exact_address, p_contact_phone,
    p_deadline_at is not distinct from v_post.deadline_at);
  update public.community_help_posts
  set property_id = p_property_id,
      category = p_category,
      region = trim(p_region),
      description = trim(p_description),
      reward_krw = p_reward_krw,
      deadline_at = p_deadline_at,
      exact_address = trim(p_exact_address),
      contact_phone = trim(p_contact_phone)
  where id = p_post_id;
end;
$$;

create or replace function public.community_apply_help(
  p_post_id uuid,
  p_eta_minutes integer,
  p_message text,
  p_contact_phone text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
  v_post public.community_help_posts;
  v_id uuid;
begin
  if p_eta_minutes is null or p_eta_minutes not between 5 and 1440 then
    raise exception '도착 예상은 5~1440분 사이로 입력해 주세요.';
  end if;
  if char_length(coalesce(p_message, '')) > 500 then
    raise exception '내용이 너무 길어요. 줄여서 입력해 주세요.';
  end if;
  if not public.community_valid_phone(p_contact_phone) then
    raise exception '연락처를 올바르게 입력해 주세요.';
  end if;
  select * into v_post from public.community_help_posts
  where id = p_post_id for update;
  if v_post.id is null or v_post.hidden_at is not null then
    raise exception '글을 찾을 수 없습니다.';
  end if;
  if v_post.author_id = v_uid then
    raise exception '내 글에는 지원할 수 없어요.';
  end if;
  if public.community_blocked_pair(v_post.author_id, v_uid) then
    raise exception '글을 찾을 수 없습니다.';
  end if;
  if v_post.status <> 'open' then
    raise exception '모집이 끝난 글이에요.';
  end if;
  if v_post.deadline_at <= now() then
    raise exception '마감이 지난 글이에요.';
  end if;
  perform pg_advisory_xact_lock(hashtext('community:apply:' || v_uid::text));
  if exists (
    select 1 from public.community_help_applications
    where post_id = p_post_id and applicant_id = v_uid
      and status <> 'withdrawn'
  ) then
    raise exception '이미 지원한 글이에요.';
  end if;
  if (
    select count(*) from public.community_help_applications
    where applicant_id = v_uid and created_at > now() - interval '1 hour'
  ) >= 30 then
    raise exception '지원이 너무 많아요. 잠시 뒤 다시 시도해 주세요.';
  end if;
  insert into public.community_help_applications (
    post_id, applicant_id, eta_minutes, message, contact_phone)
  values (p_post_id, v_uid, p_eta_minutes,
    trim(coalesce(p_message, '')), trim(p_contact_phone))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.community_withdraw_application(
  p_application_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
  v_app public.community_help_applications;
begin
  select * into v_app from public.community_help_applications
  where id = p_application_id for update;
  if v_app.id is null or v_app.applicant_id <> v_uid then
    raise exception '지원을 찾을 수 없습니다.';
  end if;
  if v_app.status <> 'pending' then
    raise exception '대기 중인 지원만 취소할 수 있어요.';
  end if;
  update public.community_help_applications
  set status = 'withdrawn' where id = p_application_id;
end;
$$;

-- 매칭: 요청자가 지원자를 선택하면 주소·연락처가 서로 공개된다.
create or replace function public.community_select_application(
  p_application_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
  v_app public.community_help_applications;
  v_post public.community_help_posts;
begin
  select * into v_app from public.community_help_applications
  where id = p_application_id;
  if v_app.id is null then
    raise exception '지원을 찾을 수 없습니다.';
  end if;
  select * into v_post from public.community_help_posts
  where id = v_app.post_id for update;
  if v_post.author_id <> v_uid then
    raise exception '요청자만 매칭할 수 있어요.';
  end if;
  if v_post.status <> 'open' or v_post.hidden_at is not null then
    raise exception '모집 중인 글만 매칭할 수 있어요.';
  end if;
  if v_post.deadline_at <= now() then
    raise exception '마감이 지난 글이에요. 마감을 늘린 뒤 매칭해 주세요.';
  end if;
  if v_app.status <> 'pending' then
    raise exception '대기 중인 지원만 선택할 수 있어요.';
  end if;
  if public.is_operator_suspended(v_app.applicant_id)
     or not public.community_is_verified(v_app.applicant_id) then
    raise exception '지원자가 현재 인증 상태가 아니에요.';
  end if;
  update public.community_help_posts
  set status = 'matched',
      matched_helper_id = v_app.applicant_id,
      matched_at = now()
  where id = v_post.id;
  update public.community_help_applications
  set status = 'selected' where id = p_application_id;
  update public.community_help_applications
  set status = 'rejected'
  where post_id = v_post.id and id <> p_application_id
    and status = 'pending';
end;
$$;

-- === PART 7 ===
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

-- === PART 8 ===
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

-- === PART 9 ===
-- 취소: 판매자 취소는 글을 닫고, 구매자 취소는 글을 다시 연다.
create or replace function public.community_cancel_market(
  p_post_id uuid,
  p_reason text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
  v_post public.community_market_posts;
begin
  if char_length(trim(coalesce(p_reason, ''))) not between 2 and 500 then
    raise exception '취소 사유를 2자 이상 입력해 주세요.';
  end if;
  select * into v_post from public.community_market_posts
  where id = p_post_id for update;
  if v_post.id is null then
    raise exception '글을 찾을 수 없습니다.';
  end if;
  if v_post.status in ('completed', 'cancelled') then
    raise exception '이미 끝난 글이에요.';
  end if;
  if v_post.author_id = v_uid then
    update public.community_market_posts
    set status = 'cancelled',
        cancelled_at = now(),
        cancelled_by = v_uid,
        cancel_reason = trim(p_reason)
    where id = p_post_id;
    update public.community_market_inquiries
    set status = 'rejected'
    where post_id = p_post_id and status = 'pending';
    return 'cancelled';
  end if;
  if v_post.status = 'reserved' and v_post.buyer_id = v_uid then
    update public.community_market_posts
    set status = 'open',
        buyer_id = null,
        delivery_method = null,
        reserved_at = null,
        cancel_reason = trim(p_reason)
    where id = p_post_id;
    update public.community_market_inquiries
    set status = 'withdrawn'
    where post_id = p_post_id and inquirer_id = v_uid
      and status = 'accepted';
    return 'reopened';
  end if;
  raise exception '취소할 권한이 없어요.';
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. 후기·신고·차단 RPC
-- ---------------------------------------------------------------------------
create or replace function public.community_review(
  p_context text,
  p_post_id uuid,
  p_rating integer,
  p_comment text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
  v_reviewee uuid;
  v_completed boolean;
begin
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception '평점을 선택해 주세요.';
  end if;
  if char_length(coalesce(p_comment, '')) > 500 then
    raise exception '내용이 너무 길어요. 줄여서 입력해 주세요.';
  end if;
  if p_context = 'help' then
    select
      case when author_id = v_uid then matched_helper_id else author_id end,
      status = 'completed'
        and (author_id = v_uid or matched_helper_id = v_uid)
    into v_reviewee, v_completed
    from public.community_help_posts where id = p_post_id;
  elsif p_context = 'market' then
    select
      case when author_id = v_uid then buyer_id else author_id end,
      status = 'completed'
        and (author_id = v_uid or buyer_id = v_uid)
    into v_reviewee, v_completed
    from public.community_market_posts where id = p_post_id;
  else
    raise exception '후기 대상이 올바르지 않아요.';
  end if;
  if v_reviewee is null or not coalesce(v_completed, false) then
    raise exception '완료된 거래의 당사자만 후기를 남길 수 있어요.';
  end if;
  if exists (
    select 1 from public.community_reviews
    where reviewer_id = v_uid
      and ((p_context = 'help' and help_post_id = p_post_id)
        or (p_context = 'market' and market_post_id = p_post_id))
  ) then
    raise exception '이미 후기를 남겼어요.';
  end if;
  insert into public.community_reviews (
    help_post_id, market_post_id, reviewer_id, reviewee_id, rating, comment)
  values (
    case when p_context = 'help' then p_post_id end,
    case when p_context = 'market' then p_post_id end,
    v_uid, v_reviewee, p_rating, trim(coalesce(p_comment, '')));
end;
$$;

create or replace function public.community_report(
  p_target_type text,
  p_target_id uuid,
  p_reason text,
  p_detail text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
  v_author uuid;
begin
  if p_reason not in (
    'spam', 'fraud', 'prohibited_item', 'abuse', 'privacy', 'other') then
    raise exception '신고 사유를 선택해 주세요.';
  end if;
  if char_length(coalesce(p_detail, '')) > 1000 then
    raise exception '내용이 너무 길어요. 줄여서 입력해 주세요.';
  end if;
  if p_target_type = 'help' then
    select author_id into v_author
    from public.community_help_posts where id = p_target_id;
  elsif p_target_type = 'market' then
    select author_id into v_author
    from public.community_market_posts where id = p_target_id;
  else
    raise exception '신고 대상이 올바르지 않아요.';
  end if;
  if v_author is null then
    raise exception '글을 찾을 수 없습니다.';
  end if;
  if v_author = v_uid then
    raise exception '내 글은 신고할 수 없어요.';
  end if;
  perform pg_advisory_xact_lock(hashtext('community:report:' || v_uid::text));
  if exists (
    select 1 from public.community_reports
    where reporter_id = v_uid and target_type = p_target_type
      and target_id = p_target_id
  ) then
    raise exception '이미 신고한 글이에요.';
  end if;
  if (
    select count(*) from public.community_reports
    where reporter_id = v_uid and created_at > now() - interval '1 day'
  ) >= 20 then
    raise exception '신고가 너무 많아요. 잠시 뒤 다시 시도해 주세요.';
  end if;
  insert into public.community_reports (
    reporter_id, target_type, target_id, reason, detail)
  values (v_uid, p_target_type, p_target_id, p_reason,
    trim(coalesce(p_detail, '')));
end;
$$;

create or replace function public.community_block(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
begin
  if p_user_id = v_uid then
    raise exception '자기 자신은 차단할 수 없어요.';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception '운영자를 찾을 수 없습니다.';
  end if;
  insert into public.community_blocks (blocker_id, blocked_id)
  values (v_uid, p_user_id)
  on conflict do nothing;
end;
$$;

create or replace function public.community_unblock(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_verified();
begin
  delete from public.community_blocks
  where blocker_id = v_uid and blocked_id = p_user_id;
end;
$$;

-- === PART 10 ===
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

-- === PART 11 ===
-- 조회(서명 URL) 판정: 글 사진은 인증 운영자, 완료 사진은 당사자·관리자만.
create or replace function public.can_view_community_photo(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.community_photos ph
    left join public.community_help_posts h on h.id = ph.help_post_id
    left join public.community_market_posts m on m.id = ph.market_post_id
    where ph.storage_path = p_name
      and ph.uploaded_at is not null
      and (
        ph.owner_id = auth.uid()
        or public.is_master_aal2()
        or (
          ph.kind = 'post'
          and public.community_is_verified(auth.uid())
          and coalesce(h.hidden_at, m.hidden_at) is null
          and not public.community_blocked_pair(
            coalesce(h.author_id, m.author_id), auth.uid())
        )
        or (
          ph.kind = 'completion'
          and h.id is not null
          and (h.author_id = auth.uid() or h.matched_helper_id = auth.uid())
        )
      )
  );
$$;

drop policy if exists community_photos_upload_issued_path on storage.objects;
create policy community_photos_upload_issued_path
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'community-photos'
    and public.is_community_photo_upload_path(name)
  );

drop policy if exists community_photos_select_viewer on storage.objects;
create policy community_photos_select_viewer
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'community-photos'
    and public.can_view_community_photo(name)
  );

drop policy if exists community_photos_delete_owner on storage.objects;
create policy community_photos_delete_owner
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'community-photos'
    and split_part(name, '/', 1) = auth.uid()::text
  );

-- ---------------------------------------------------------------------------
-- 9. 관리자 RPC (전체 글·신고, 숨김/처리) + 감사 로그
-- ---------------------------------------------------------------------------
alter table public.audit_logs
  drop constraint if exists audit_logs_action_check;
alter table public.audit_logs
  add constraint audit_logs_action_check check (action in (
    'view_operator', 'view_property', 'update_property', 'update_content',
    'subscription_change', 'notification_retry',
    'operator_suspend', 'operator_unsuspend', 'log_purge',
    'view_community', 'moderate_community'
  ));

create or replace function public.master_community_overview()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  perform public.require_master_aal2();
  insert into public.audit_logs (
    actor_id, action, target_type, target_id, reason)
  values (v_uid, 'view_community', 'community', '', '');
  return jsonb_build_object(
    'stats', jsonb_build_object(
      'open_help_count', (
        select count(*) from public.community_help_posts
        where status = 'open' and deadline_at > now()
          and hidden_at is null),
      'open_market_count', (
        select count(*) from public.community_market_posts
        where status = 'open' and hidden_at is null),
      'open_report_count', (
        select count(*) from public.community_reports where status = 'open'),
      'completed_count',
        (select count(*) from public.community_help_posts
          where status = 'completed')
        + (select count(*) from public.community_market_posts
          where status = 'completed')
    ),
    'help_posts', coalesce((
      select jsonb_agg(public.community_help_json(h, v_uid)
        order by h.created_at desc)
      from (
        select * from public.community_help_posts
        order by created_at desc limit 200
      ) h
    ), '[]'::jsonb),
    'market_posts', coalesce((
      select jsonb_agg(public.community_market_json(m, v_uid)
        order by m.created_at desc)
      from (
        select * from public.community_market_posts
        order by created_at desc limit 200
      ) m
    ), '[]'::jsonb),
    'reports', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id,
        'target_type', r.target_type,
        'target_id', r.target_id,
        'target_title', coalesce(
          (select left(description, 80) from public.community_help_posts
           where id = r.target_id),
          (select title from public.community_market_posts
           where id = r.target_id),
          ''),
        'reporter_name', coalesce(
          (select display_name from public.profiles
           where id = r.reporter_id), ''),
        'reason', r.reason,
        'detail', r.detail,
        'status', r.status,
        'created_at', r.created_at
      ) order by r.created_at desc)
      from (
        select * from public.community_reports
        order by created_at desc limit 200
      ) r
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.master_community_moderate(
  p_action text,
  p_target_type text,
  p_target_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := trim(coalesce(p_reason, ''));
begin
  perform public.require_master_aal2();
  if p_target_type not in ('help', 'market') then
    raise exception '대상이 올바르지 않아요.';
  end if;
  if p_action = 'hide' then
    if char_length(v_reason) < 2 then
      raise exception '숨김 사유를 2자 이상 입력해 주세요.';
    end if;
    if p_target_type = 'help' then
      update public.community_help_posts
      set hidden_at = now(), hidden_reason = v_reason
      where id = p_target_id;
    else
      update public.community_market_posts
      set hidden_at = now(), hidden_reason = v_reason
      where id = p_target_id;
    end if;
    if not found then
      raise exception '글을 찾을 수 없습니다.';
    end if;
  elsif p_action = 'unhide' then
    if p_target_type = 'help' then
      update public.community_help_posts
      set hidden_at = null, hidden_reason = ''
      where id = p_target_id;
    else
      update public.community_market_posts
      set hidden_at = null, hidden_reason = ''
      where id = p_target_id;
    end if;
    if not found then
      raise exception '글을 찾을 수 없습니다.';
    end if;
  elsif p_action in ('resolve_report', 'dismiss_report') then
    update public.community_reports
    set status = case
          when p_action = 'resolve_report' then 'resolved' else 'dismissed' end,
        resolved_at = now(),
        resolved_by = v_uid,
        resolution_reason = v_reason
    where id = p_target_id and target_type = p_target_type;
    if not found then
      raise exception '신고를 찾을 수 없습니다.';
    end if;
  else
    raise exception '처리 종류가 올바르지 않아요.';
  end if;
  insert into public.audit_logs (
    actor_id, action, target_type, target_id, reason)
  values (v_uid, 'moderate_community', p_target_type,
    p_target_id::text, p_action || ': ' || v_reason);
end;
$$;

-- === PART 12 ===
-- ---------------------------------------------------------------------------
-- 10. 권한 부여 (마지막 단계에서만 연다)
--     - anon 권한 없음. 내부 헬퍼는 클라이언트 직접 호출 금지.
--     - 주소·연락처 컬럼은 grant하지 않는다(RPC로만 공개).
--     - 직접 조회는 비공개 컬럼을 뺀 컬럼 grant + RLS 정책으로 이중 방어.
-- ---------------------------------------------------------------------------
-- RLS 정책이 호출하는 boolean 판정 헬퍼만 authenticated에 연다.
revoke execute on function public.community_is_verified(uuid)
  from public, anon;
grant execute on function public.community_is_verified(uuid)
  to authenticated;
revoke execute on function public.community_assert_verified()
  from public, anon, authenticated;
revoke execute on function public.community_assert_viewer()
  from public, anon, authenticated;
revoke execute on function public.community_blocked_pair(uuid, uuid)
  from public, anon;
grant execute on function public.community_blocked_pair(uuid, uuid)
  to authenticated;
revoke execute on function public.community_contact_visible(text, timestamptz)
  from public, anon, authenticated;
revoke execute on function public.community_valid_phone(text)
  from public, anon, authenticated;
revoke execute on function public.community_author_json(uuid)
  from public, anon, authenticated;
revoke execute on function public.community_help_json(
  public.community_help_posts, uuid) from public, anon, authenticated;
revoke execute on function public.community_market_json(
  public.community_market_posts, uuid) from public, anon, authenticated;
revoke execute on function public.community_default_address(uuid)
  from public, anon, authenticated;
revoke execute on function public.community_assert_own_published_property(
  uuid, uuid) from public, anon, authenticated;
revoke execute on function public.community_validate_help_input(
  text, text, text, integer, timestamptz, text, text, boolean)
  from public, anon, authenticated;
revoke execute on function public.community_validate_market_input(
  text, text, text, text, text, integer, text, text, text, text)
  from public, anon, authenticated;

-- Storage 정책이 호출하는 판정 함수만 authenticated에 연다.
revoke execute on function public.is_community_photo_upload_path(text)
  from public, anon;
revoke execute on function public.can_view_community_photo(text)
  from public, anon;
grant execute on function public.is_community_photo_upload_path(text)
  to authenticated;
grant execute on function public.can_view_community_photo(text)
  to authenticated;

-- 운영자 RPC: authenticated만 실행 가능하고 내부에서 인증을 다시 확인한다.
revoke execute on function public.community_my_status() from public, anon;
revoke execute on function public.community_list_help(integer) from public, anon;
revoke execute on function public.community_list_market(integer) from public, anon;
revoke execute on function public.community_get_help(uuid) from public, anon;
revoke execute on function public.community_get_market(uuid) from public, anon;
revoke execute on function public.community_create_help(
  uuid, text, text, text, integer, timestamptz, text, text) from public, anon;
revoke execute on function public.community_update_help(
  uuid, uuid, text, text, text, integer, timestamptz, text, text)
  from public, anon;
revoke execute on function public.community_apply_help(
  uuid, integer, text, text) from public, anon;
revoke execute on function public.community_withdraw_application(uuid)
  from public, anon;
revoke execute on function public.community_select_application(uuid)
  from public, anon;
revoke execute on function public.community_report_completion(uuid, text)
  from public, anon;
revoke execute on function public.community_confirm_completion(uuid)
  from public, anon;
revoke execute on function public.community_cancel_help(uuid, text)
  from public, anon;
revoke execute on function public.community_create_market(
  uuid, text, text, text, text, text, integer, text, text, text, text)
  from public, anon;
revoke execute on function public.community_update_market(
  uuid, uuid, text, text, text, text, text, integer, text, text, text, text)
  from public, anon;
revoke execute on function public.community_inquire_market(
  uuid, text, text, text) from public, anon;
revoke execute on function public.community_withdraw_inquiry(uuid)
  from public, anon;
revoke execute on function public.community_accept_inquiry(uuid, text)
  from public, anon;
revoke execute on function public.community_complete_market(uuid)
  from public, anon;
revoke execute on function public.community_cancel_market(uuid, text)
  from public, anon;
revoke execute on function public.community_review(text, uuid, integer, text)
  from public, anon;
revoke execute on function public.community_report(text, uuid, text, text)
  from public, anon;
revoke execute on function public.community_block(uuid) from public, anon;
revoke execute on function public.community_unblock(uuid) from public, anon;
revoke execute on function public.community_list_blocks() from public, anon;
revoke execute on function public.community_create_photo(
  text, uuid, text, text, text, integer) from public, anon;
revoke execute on function public.community_confirm_photo(uuid)
  from public, anon;
revoke execute on function public.community_delete_photo(uuid)
  from public, anon;
revoke execute on function public.master_community_overview() from public, anon;
revoke execute on function public.master_community_moderate(
  text, text, uuid, text) from public, anon;

grant execute on function public.community_my_status() to authenticated;
grant execute on function public.community_list_help(integer) to authenticated;
grant execute on function public.community_list_market(integer) to authenticated;
grant execute on function public.community_get_help(uuid) to authenticated;
grant execute on function public.community_get_market(uuid) to authenticated;
grant execute on function public.community_create_help(
  uuid, text, text, text, integer, timestamptz, text, text) to authenticated;
grant execute on function public.community_update_help(
  uuid, uuid, text, text, text, integer, timestamptz, text, text)
  to authenticated;
grant execute on function public.community_apply_help(
  uuid, integer, text, text) to authenticated;
grant execute on function public.community_withdraw_application(uuid)
  to authenticated;
grant execute on function public.community_select_application(uuid)
  to authenticated;
grant execute on function public.community_report_completion(uuid, text)
  to authenticated;
grant execute on function public.community_confirm_completion(uuid)
  to authenticated;
grant execute on function public.community_cancel_help(uuid, text)
  to authenticated;
grant execute on function public.community_create_market(
  uuid, text, text, text, text, text, integer, text, text, text, text)
  to authenticated;
grant execute on function public.community_update_market(
  uuid, uuid, text, text, text, text, text, integer, text, text, text, text)
  to authenticated;
grant execute on function public.community_inquire_market(
  uuid, text, text, text) to authenticated;
grant execute on function public.community_withdraw_inquiry(uuid)
  to authenticated;
grant execute on function public.community_accept_inquiry(uuid, text)
  to authenticated;
grant execute on function public.community_complete_market(uuid)
  to authenticated;
grant execute on function public.community_cancel_market(uuid, text)
  to authenticated;
grant execute on function public.community_review(text, uuid, integer, text)
  to authenticated;
grant execute on function public.community_report(text, uuid, text, text)
  to authenticated;
grant execute on function public.community_block(uuid) to authenticated;
grant execute on function public.community_unblock(uuid) to authenticated;
grant execute on function public.community_list_blocks() to authenticated;
grant execute on function public.community_create_photo(
  text, uuid, text, text, text, integer) to authenticated;
grant execute on function public.community_confirm_photo(uuid)
  to authenticated;
grant execute on function public.community_delete_photo(uuid)
  to authenticated;
grant execute on function public.master_community_overview() to authenticated;
grant execute on function public.master_community_moderate(
  text, text, uuid, text) to authenticated;

-- 직접 조회 이중 방어: 비공개 컬럼(exact_address/contact_phone) 제외 grant.
grant select (
  id, author_id, property_id, category, region, description, reward_krw,
  deadline_at, status, matched_helper_id, matched_at,
  completion_reported_at, completion_note, completed_at, cancelled_at,
  cancelled_by, cancel_reason, hidden_at, created_at, updated_at
) on public.community_help_posts to authenticated;
grant select (
  id, post_id, applicant_id, eta_minutes, message, status,
  created_at, updated_at
) on public.community_help_applications to authenticated;
grant select (
  id, author_id, property_id, kind, category, condition, title, description,
  price_krw, exchange_want, region, status, buyer_id, delivery_method,
  reserved_at, completed_at, cancelled_at, cancelled_by, cancel_reason,
  hidden_at, created_at, updated_at
) on public.community_market_posts to authenticated;
grant select (
  id, post_id, inquirer_id, message, offer_text, status,
  created_at, updated_at
) on public.community_market_inquiries to authenticated;
grant select (
  id, help_post_id, market_post_id, reviewer_id, reviewee_id, rating,
  comment, created_at
) on public.community_reviews to authenticated;
grant select (blocker_id, blocked_id, created_at)
  on public.community_blocks to authenticated;
grant select (
  id, owner_id, help_post_id, market_post_id, kind, storage_path,
  file_name, content_type, size_bytes, uploaded_at, created_at
) on public.community_photos to authenticated;
-- community_reports는 직접 조회 grant 없음(관리자 RPC만).

drop policy if exists community_help_select_verified
  on public.community_help_posts;
create policy community_help_select_verified
  on public.community_help_posts for select
  to authenticated
  using (
    public.is_master_aal2()
    or (
      public.community_is_verified(auth.uid())
      and (hidden_at is null or author_id = auth.uid())
      and (author_id = auth.uid()
        or not public.community_blocked_pair(author_id, auth.uid()))
    )
  );

-- === PART 13 ===
drop policy if exists community_market_select_verified
  on public.community_market_posts;
create policy community_market_select_verified
  on public.community_market_posts for select
  to authenticated
  using (
    public.is_master_aal2()
    or (
      public.community_is_verified(auth.uid())
      and (hidden_at is null or author_id = auth.uid())
      and (author_id = auth.uid()
        or not public.community_blocked_pair(author_id, auth.uid()))
    )
  );

drop policy if exists community_help_app_select_participant
  on public.community_help_applications;
create policy community_help_app_select_participant
  on public.community_help_applications for select
  to authenticated
  using (
    public.is_master_aal2()
    or applicant_id = auth.uid()
    or exists (
      select 1 from public.community_help_posts h
      where h.id = post_id and h.author_id = auth.uid())
  );

drop policy if exists community_market_inq_select_participant
  on public.community_market_inquiries;
create policy community_market_inq_select_participant
  on public.community_market_inquiries for select
  to authenticated
  using (
    public.is_master_aal2()
    or inquirer_id = auth.uid()
    or exists (
      select 1 from public.community_market_posts m
      where m.id = post_id and m.author_id = auth.uid())
  );

drop policy if exists community_reviews_select_verified
  on public.community_reviews;
create policy community_reviews_select_verified
  on public.community_reviews for select
  to authenticated
  using (
    public.is_master_aal2() or public.community_is_verified(auth.uid())
  );

drop policy if exists community_blocks_select_own
  on public.community_blocks;
create policy community_blocks_select_own
  on public.community_blocks for select
  to authenticated
  using (blocker_id = auth.uid());

drop policy if exists community_photos_select_viewer
  on public.community_photos;
create policy community_photos_select_viewer
  on public.community_photos for select
  to authenticated
  using (
    public.can_view_community_photo(storage_path)
    or owner_id = auth.uid()
  );

commit;
