-- 20261219040000_community_board.sql 분할 실행 1/13
-- 원본: supabase/migrations/20261219040000_community_board.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part13. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part13까지 끝나기 전에는 PR을 병합하지 않는다. 마지막 조각 전까지 테이블·RPC는 잠긴 상태다.

begin;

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

commit;
