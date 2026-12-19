-- 20261219040000_community_board.sql 분할 실행 2/13
-- 원본: supabase/migrations/20261219040000_community_board.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part13. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part13까지 끝나기 전에는 PR을 병합하지 않는다. 마지막 조각 전까지 테이블·RPC는 잠긴 상태다.

begin;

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

commit;
