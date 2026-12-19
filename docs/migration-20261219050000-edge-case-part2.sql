-- 20261219050000_edge_case_fixes.sql 분할 실행 2/8
-- 원본: supabase/migrations/20261219050000_edge_case_fixes.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part8. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part8까지 끝나기 전에는 PR을 병합하지 않는다. 권한은 함수마다 같은 조각에서 적용된다.

begin;

-- ---------------------------------------------------------------------------
-- 3. 후기 동시 공개 (블라인드 후기)
--    visible_at = 공개 예정 시각. 작성 시점에는 작성 + 14일로 잡고,
--    상대 후기까지 작성되면 양쪽 모두 즉시 공개로 당긴다(community_review).
--    공개 전 후기는 평점 집계(author_json·내 상태)와 상세 조회에서 제외되며,
--    작성자 본인에게만 상세에서 보인다. 직접 조회 정책도 마지막 part에서
--    같은 규칙으로 조인다.
--    기존 후기는 이미 공개됐던 것이라 visible_at = created_at으로 백필한다.
--    재적용 때 새로 작성된 미공개 후기를 백필로 공개해 버리지 않도록,
--    컬럼이 없을 때만 추가+백필한다.
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'community_reviews'
      and column_name = 'visible_at'
  ) then
    alter table public.community_reviews
      add column visible_at timestamptz;
    update public.community_reviews
    set visible_at = created_at
    where visible_at is null;
  end if;
end;
$$;

create index if not exists community_reviews_visible_idx
  on public.community_reviews (reviewee_id, visible_at);

-- 작성자 신뢰 정보: 공개된 후기만 평점에 반영한다.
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
      from public.community_reviews
      where reviewee_id = p_user_id and visible_at <= now()),
    'rating_count', (
      select count(*) from public.community_reviews
      where reviewee_id = p_user_id and visible_at <= now()),
    'completed_count',
      (select count(*) from public.community_help_posts
        where status = 'completed'
          and (author_id = p_user_id or matched_helper_id = p_user_id))
      + (select count(*) from public.community_market_posts
        where status = 'completed'
          and (author_id = p_user_id or buyer_id = p_user_id))
  );
$$;

revoke execute on function public.community_author_json(uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. 노쇼 신고 테이블 (RPC·제한은 뒤 part에서 연다)
--    매칭 당사자끼리만 신고할 수 있고, 글당 신고자 1건만 허용한다.
-- ---------------------------------------------------------------------------
create table if not exists public.community_noshow_reports (
  id uuid primary key default gen_random_uuid(),
  context text not null check (context in ('help', 'market')),
  help_post_id uuid
    references public.community_help_posts (id) on delete cascade,
  market_post_id uuid
    references public.community_market_posts (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reported_id uuid not null references public.profiles (id) on delete cascade,
  detail text not null default '' check (char_length(detail) <= 500),
  created_at timestamptz not null default now(),
  check ((help_post_id is null) <> (market_post_id is null)),
  check (reporter_id <> reported_id),
  check (
    (context = 'help' and help_post_id is not null)
    or (context = 'market' and market_post_id is not null)
  )
);
create unique index if not exists community_noshow_help_unique_idx
  on public.community_noshow_reports (help_post_id, reporter_id)
  where help_post_id is not null;
create unique index if not exists community_noshow_market_unique_idx
  on public.community_noshow_reports (market_post_id, reporter_id)
  where market_post_id is not null;
create index if not exists community_noshow_reported_idx
  on public.community_noshow_reports (reported_id, created_at desc);

alter table public.community_noshow_reports enable row level security;
revoke all on public.community_noshow_reports
  from public, anon, authenticated;
-- 직접 조회 정책·grant 없음: 신고 내역은 RPC 응답(내 노쇼 건수)으로만 본다.

-- 내 상태: 나에 대한 미공개 후기도 평점에 넣지 않는다(블라인드 유지).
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
      from public.community_reviews
      where reviewee_id = v_uid and visible_at <= now()),
    'rating_count', (
      select count(*) from public.community_reviews
      where reviewee_id = v_uid and visible_at <= now()),
    'completed_count',
      (select count(*) from public.community_help_posts
        where status = 'completed'
          and (author_id = v_uid or matched_helper_id = v_uid))
      + (select count(*) from public.community_market_posts
        where status = 'completed'
          and (author_id = v_uid or buyer_id = v_uid)),
    'noshow_count', (
      select count(*) from public.community_noshow_reports
      where reported_id = v_uid)
  );
end;
$$;

revoke execute on function public.community_my_status() from public, anon;
grant execute on function public.community_my_status() to authenticated;

commit;
