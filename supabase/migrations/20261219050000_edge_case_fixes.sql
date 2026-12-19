-- Stay Concierge 엣지 케이스 보완 (확인 링크 재발급·자동 마감·후기 동시 공개·
-- 노쇼·신고 누적 자동 정지·약관 재동의·내 데이터 내보내기)
-- 적용 순서: 20261219040000_community_board.sql까지 적용된 DB에 적용한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- 재실행 안전: add column if not exists(후기 visible_at은 최초 1회만 백필),
--   create table/index if not exists, create or replace, drop policy if exists,
--   revoke/grant 반복 가능. 전체를 한 트랜잭션으로 묶는다.
-- docs 분할본은 part 순서대로 실행하며 각 조각이 독립 트랜잭션이다.
--   권한(revoke/grant)은 함수마다 같은 조각에서 바로 적용하므로,
--   중간 조각까지만 실행돼도 새로 생긴 RPC가 공개 상태로 남지 않는다.
--
-- 상태값 확인(20261219040000): 긴급 도움 open/matched/completed/cancelled,
-- 물품 open/reserved/completed/cancelled. 'expired' 상태는 없으므로 자동
-- 마감은 cancelled + cancelled_at + cancel_reason(자동 마감 사유)으로 남긴다.

begin;

-- === PART 1 ===
-- ---------------------------------------------------------------------------
-- 1. 도움 요청 확인 링크 재발급 (숙소 소유 운영자만)
--    기존 토큰은 즉시 무효가 되고, 폐기(revoked_at)·만료 상태도 함께 풀린다.
--    원문 토큰은 이 반환값으로 한 번만 전달하고 DB에는 해시만 남긴다.
-- ---------------------------------------------------------------------------
create or replace function public.reissue_request_token(p_request_id uuid)
returns table (token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_token text;
  v_expires_at timestamptz;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;
  select gr.status into v_status
  from public.guest_requests gr
  join public.properties p on p.id = gr.property_id
  where gr.id = p_request_id and p.owner_id = auth.uid()
  for update of gr;
  if not found then
    raise exception '요청을 찾을 수 없습니다.';
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  update public.guest_requests gr
  set token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex'),
      expires_at = now() + interval '30 days',
      revoked_at = null
  where gr.id = p_request_id
  returning gr.expires_at into v_expires_at;

  insert into public.request_events (request_id, actor_type, status, message)
  values (p_request_id, 'operator', v_status, '확인 링크 재발급');

  return query select v_token, v_expires_at;
end;
$$;

revoke execute on function public.reissue_request_token(uuid)
  from public, anon;
grant execute on function public.reissue_request_token(uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 2. 커뮤니티 자동 마감 (pg_cron 전용, 앱 역할 실행 금지)
--    - 마감(deadline_at)이 지난 open 긴급 도움 글: cancelled로 종료하고
--      대기 중(pending) 지원을 rejected로 정리한다(수동 취소와 동일).
--    - 등록 후 30일이 지난 open 물품 글: cancelled로 종료하고
--      대기 중 문의를 rejected로 정리한다.
--    matched/reserved 글은 진행 중 거래라 건드리지 않는다.
-- ---------------------------------------------------------------------------
create or replace function public.community_auto_close()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_help bigint := 0;
  v_market bigint := 0;
begin
  with closed as (
    update public.community_help_posts
    set status = 'cancelled',
        cancelled_at = now(),
        cancelled_by = null,
        cancel_reason = '자동 마감: 마감 시간이 지났습니다.'
    where status = 'open' and deadline_at <= now()
    returning id
  ), rejected as (
    update public.community_help_applications a
    set status = 'rejected'
    from closed c
    where a.post_id = c.id and a.status = 'pending'
    returning a.id
  )
  select count(*) into v_help from closed;

  with closed as (
    update public.community_market_posts
    set status = 'cancelled',
        cancelled_at = now(),
        cancelled_by = null,
        cancel_reason = '자동 마감: 등록 후 30일이 지났습니다.'
    where status = 'open' and created_at < now() - interval '30 days'
    returning id
  ), rejected as (
    update public.community_market_inquiries i
    set status = 'rejected'
    from closed c
    where i.post_id = c.id and i.status = 'pending'
    returning i.id
  )
  select count(*) into v_market from closed;

  return jsonb_build_object(
    'help_closed', v_help,
    'market_closed', v_market
  );
end;
$$;

comment on function public.community_auto_close() is
  '마감 지난 open 긴급 도움 글과 30일 지난 open 물품 글을 cancelled로 자동 마감. pg_cron 전용.';

revoke all on function public.community_auto_close()
  from public, anon, authenticated;

-- pg_cron 등록: 확장이 있을 때만 등록한다(20261219010000에서 이미 켰다).
-- 확장이 없으면 마이그레이션을 실패시키지 않고 건너뛴다. 그 경우 대시보드
-- Database -> Extensions에서 pg_cron을 켠 뒤 이 파일을 다시 적용하면 된다.
-- 실행 시각: 매일 18:40 UTC(다음 날 03:40 KST, 보존 정리 18:20 뒤).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.unschedule('stay-concierge-community-auto-close');
    exception
      when others then
        null; -- 작업이 아직 없으면 무시한다.
    end;
    perform cron.schedule(
      'stay-concierge-community-auto-close',
      '40 18 * * *',
      'select public.community_auto_close()'
    );
  else
    raise notice 'pg_cron 확장이 없어 자동 마감 스케줄 등록을 건너뜁니다.';
  end if;
end;
$$;

-- === PART 2 ===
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

-- === PART 3 ===
-- 긴급 도움 상세 재정의: 미공개 후기는 작성자 본인·관리자만 본다.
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
        'created_at', r.created_at,
        'visible_at', r.visible_at
      ) order by r.created_at)
      from public.community_reviews r
      where r.help_post_id = v_post.id
        and (r.visible_at <= now() or r.reviewer_id = v_uid or v_master)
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

revoke execute on function public.community_get_help(uuid) from public, anon;
grant execute on function public.community_get_help(uuid) to authenticated;

-- === PART 4 ===
-- 물품 상세 재정의: 미공개 후기는 작성자 본인·관리자만 본다.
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
        'created_at', r.created_at,
        'visible_at', r.visible_at
      ) order by r.created_at)
      from public.community_reviews r
      where r.market_post_id = v_post.id
        and (r.visible_at <= now() or r.reviewer_id = v_uid or v_master)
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

revoke execute on function public.community_get_market(uuid) from public, anon;
grant execute on function public.community_get_market(uuid) to authenticated;

-- === PART 5 ===
-- 후기 작성 재정의: 공개 예정 시각을 작성 + 14일로 잡고, 상대 후기가 이미
-- 있으면 양쪽 모두 지금 공개한다. 동시 작성 경합은 글 행 잠금으로 막는다.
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
  -- 노쇼 제한 중에도 완료 거래 후기는 남길 수 있게 viewer 확인을 쓴다.
  v_uid uuid := public.community_assert_viewer();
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
    from public.community_help_posts where id = p_post_id
    for update;
  elsif p_context = 'market' then
    select
      case when author_id = v_uid then buyer_id else author_id end,
      status = 'completed'
        and (author_id = v_uid or buyer_id = v_uid)
    into v_reviewee, v_completed
    from public.community_market_posts where id = p_post_id
    for update;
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
    help_post_id, market_post_id, reviewer_id, reviewee_id, rating, comment,
    visible_at)
  values (
    case when p_context = 'help' then p_post_id end,
    case when p_context = 'market' then p_post_id end,
    v_uid, v_reviewee, p_rating, trim(coalesce(p_comment, '')),
    now() + interval '14 days');
  -- 상대 후기까지 있으면 양쪽 동시 공개.
  if exists (
    select 1 from public.community_reviews
    where reviewer_id = v_reviewee
      and ((p_context = 'help' and help_post_id = p_post_id)
        or (p_context = 'market' and market_post_id = p_post_id))
  ) then
    update public.community_reviews
    set visible_at = now()
    where ((p_context = 'help' and help_post_id = p_post_id)
        or (p_context = 'market' and market_post_id = p_post_id))
      and visible_at > now();
  end if;
end;
$$;

revoke execute on function public.community_review(text, uuid, integer, text)
  from public, anon;
grant execute on function public.community_review(text, uuid, integer, text)
  to authenticated;

-- 노쇼 신고: 매칭된 당사자만, 진행 중이거나 매칭 후 취소된 거래만.
-- 완료된 거래는 노쇼가 아니므로 제외한다. 글당 신고자 1건.
create or replace function public.report_noshow(
  p_context text,
  p_post_id uuid,
  p_detail text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  -- 노쇼 제한 중에도 상대 노쇼 신고는 가능하게 viewer 확인을 쓴다.
  v_uid uuid := public.community_assert_viewer();
  v_reported uuid;
  v_eligible boolean;
begin
  if char_length(coalesce(p_detail, '')) > 500 then
    raise exception '내용이 너무 길어요. 줄여서 입력해 주세요.';
  end if;
  if p_context = 'help' then
    select
      case when author_id = v_uid then matched_helper_id else author_id end,
      matched_helper_id is not null
        and status in ('matched', 'cancelled')
        and (author_id = v_uid or matched_helper_id = v_uid)
    into v_reported, v_eligible
    from public.community_help_posts where id = p_post_id;
  elsif p_context = 'market' then
    select
      case when author_id = v_uid then buyer_id else author_id end,
      buyer_id is not null
        and status in ('reserved', 'cancelled')
        and (author_id = v_uid or buyer_id = v_uid)
    into v_reported, v_eligible
    from public.community_market_posts where id = p_post_id;
  else
    raise exception '노쇼 신고 대상이 올바르지 않아요.';
  end if;
  if v_reported is null or not coalesce(v_eligible, false) then
    raise exception '매칭된 거래의 당사자만 노쇼를 신고할 수 있어요.';
  end if;
  if exists (
    select 1 from public.community_noshow_reports
    where reporter_id = v_uid
      and ((p_context = 'help' and help_post_id = p_post_id)
        or (p_context = 'market' and market_post_id = p_post_id))
  ) then
    raise exception '이미 노쇼를 신고한 거래예요.';
  end if;
  if (
    select count(*) from public.community_noshow_reports
    where reporter_id = v_uid and created_at > now() - interval '1 day'
  ) >= 20 then
    raise exception '신고가 너무 많아요. 잠시 뒤 다시 시도해 주세요.';
  end if;
  insert into public.community_noshow_reports (
    context, help_post_id, market_post_id, reporter_id, reported_id, detail)
  values (
    p_context,
    case when p_context = 'help' then p_post_id end,
    case when p_context = 'market' then p_post_id end,
    v_uid, v_reported, trim(coalesce(p_detail, '')));
end;
$$;

revoke execute on function public.report_noshow(text, uuid, text)
  from public, anon;
grant execute on function public.report_noshow(text, uuid, text)
  to authenticated;

-- 노쇼 3회 이상이면 커뮤니티 쓰기(글쓰기·지원·문의 등 assert_verified를
-- 거치는 모든 쓰기)를 제한한다. 조회는 아래 assert_viewer 재정의로 유지한다.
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
  if (
    select count(*) from public.community_noshow_reports
    where reported_id = v_uid
  ) >= 3 then
    raise exception '노쇼가 3회 이상 누적되어 커뮤니티 글쓰기·지원이 제한됐어요. 관리자에게 문의해 주세요.';
  end if;
  return v_uid;
end;
$$;

revoke execute on function public.community_assert_verified()
  from public, anon, authenticated;

-- 조회 주체 확인 재정의: 노쇼 제한 중에도 목록·상세 조회는 가능하게,
-- assert_verified(노쇼 검사 포함)를 거치지 않고 직접 확인한다.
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
  if public.is_operator_suspended(v_uid) then
    raise exception '정지된 계정은 커뮤니티를 이용할 수 없습니다.';
  end if;
  if not public.community_is_verified(v_uid) then
    raise exception '숙소를 1개 이상 발행한 인증 운영자만 이용할 수 있습니다.';
  end if;
  return v_uid;
end;
$$;

revoke execute on function public.community_assert_viewer()
  from public, anon, authenticated;

-- === PART 6 ===
-- ---------------------------------------------------------------------------
-- 5. 신고 누적 자동 정지
--    app_settings 키-값 테이블에 임계값을 둔다(기본 5). 신고 접수 시 글
--    작성자에 대한 미처리(open) 신고의 서로 다른 신고자 수가 임계값 이상이면
--    profiles.suspended_at을 설정한다. 이미 정지된 계정은 건드리지 않는다.
--    정지 해제는 기존 관리자 RPC(master_set_operator_suspension)로 한다.
-- ---------------------------------------------------------------------------
create table if not exists public.app_settings (
  key text primary key check (char_length(key) between 1 and 100),
  value jsonb not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;
revoke all on public.app_settings from public, anon, authenticated;
-- 직접 조회 정책·grant 없음: 값은 RPC 내부에서만 읽는다.

insert into public.app_settings (key, value)
values ('community_report_suspend_threshold', '5'::jsonb)
on conflict (key) do nothing;

-- 신고 재정의: 기존 검증·속도 제한에 자동 정지를 추가한다.
-- 노쇼 제한 중에도 신고는 가능하게 viewer 확인을 쓴다.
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
  v_uid uuid := public.community_assert_viewer();
  v_author uuid;
  v_threshold integer;
  v_reporters bigint;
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

  -- 작성자 기준 서로 다른 신고자 수(미처리 신고만, 긴급·물품 합산).
  select case
           when value #>> '{}' ~ '^[0-9]+$'
             then (value #>> '{}')::integer
           else 5
         end
  into v_threshold
  from public.app_settings
  where key = 'community_report_suspend_threshold';
  v_threshold := greatest(coalesce(v_threshold, 5), 1);

  select count(distinct r.reporter_id) into v_reporters
  from public.community_reports r
  where r.status = 'open'
    and (
      (r.target_type = 'help' and exists (
        select 1 from public.community_help_posts h
        where h.id = r.target_id and h.author_id = v_author))
      or (r.target_type = 'market' and exists (
        select 1 from public.community_market_posts m
        where m.id = r.target_id and m.author_id = v_author))
    );

  if v_reporters >= v_threshold then
    update public.profiles
    set suspended_at = now(),
        suspension_reason =
          '신고 누적 자동 정지: 서로 다른 신고자 ' || v_reporters::text
          || '명 (임계값 ' || v_threshold::text || ')'
    where id = v_author and suspended_at is null;
  end if;
end;
$$;

revoke execute on function public.community_report(text, uuid, text, text)
  from public, anon;
grant execute on function public.community_report(text, uuid, text, text)
  to authenticated;

-- 관리자(MFA): 신고 자동 정지 임계값 변경. 감사 로그를 남긴다.
create or replace function public.master_set_report_threshold(
  p_threshold integer
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_before jsonb;
begin
  perform public.require_master_aal2();
  if p_threshold is null or p_threshold not between 1 and 100 then
    raise exception '임계값은 1~100 사이로 입력해 주세요.';
  end if;
  select value into v_before
  from public.app_settings
  where key = 'community_report_suspend_threshold';
  insert into public.app_settings (key, value, updated_by, updated_at)
  values ('community_report_suspend_threshold',
          to_jsonb(p_threshold), v_uid, now())
  on conflict (key) do update
    set value = excluded.value,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at;
  insert into public.audit_logs (
    actor_id, action, target_type, target_id, reason,
    before_value, after_value)
  values (v_uid, 'moderate_community', 'app_settings',
    'community_report_suspend_threshold',
    '신고 자동 정지 임계값 변경', v_before, to_jsonb(p_threshold));
  return p_threshold;
end;
$$;

revoke execute on function public.master_set_report_threshold(integer)
  from public, anon;
grant execute on function public.master_set_report_threshold(integer)
  to authenticated;

-- === PART 7 ===
-- ---------------------------------------------------------------------------
-- 6. 약관 재동의: 본인 프로필의 약관 버전·동의 시각만 갱신한다.
--    (profiles 직접 update는 display_name만 허용돼 있어 RPC가 필요하다.)
-- ---------------------------------------------------------------------------
create or replace function public.accept_terms(p_version text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_version text := trim(coalesce(p_version, ''));
  v_agreed_at timestamptz;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if char_length(v_version) not between 1 and 100 then
    raise exception '약관 버전이 올바르지 않습니다.';
  end if;
  update public.profiles
  set terms_version = v_version,
      terms_agreed_at = now()
  where id = v_uid
  returning terms_agreed_at into v_agreed_at;
  if not found then
    raise exception '계정을 찾을 수 없습니다.';
  end if;
  return jsonb_build_object(
    'terms_version', v_version,
    'terms_agreed_at', v_agreed_at
  );
end;
$$;

revoke execute on function public.accept_terms(text) from public, anon;
grant execute on function public.accept_terms(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. 내 데이터 내보내기: 본인 데이터 요약 JSON.
--    제외: 토큰 해시(guest/service/cleaning), IP 해시, 와이파이 비밀번호,
--    현관 비밀번호(door_code), 출입 안내(access_guide), 사진 저장 경로.
--    나에 대한 미공개 후기는 블라인드 유지를 위해 제외한다.
--    목록은 종류별 최근 500건까지만 담는다.
-- ---------------------------------------------------------------------------
create or replace function public.export_my_data()
returns jsonb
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
  if not exists (select 1 from public.profiles where id = v_uid) then
    raise exception '계정을 찾을 수 없습니다.';
  end if;
  return jsonb_build_object(
    'exported_at', now(),
    'profile', (
      select jsonb_build_object(
        'id', id, 'role', role, 'display_name', display_name,
        'terms_version', terms_version,
        'terms_agreed_at', terms_agreed_at,
        'privacy_version', privacy_version,
        'privacy_agreed_at', privacy_agreed_at,
        'suspended_at', suspended_at,
        'created_at', created_at)
      from public.profiles where id = v_uid),
    'subscription', (
      select jsonb_build_object(
        'status', status, 'expires_at', expires_at,
        'property_limit', property_limit, 'created_at', created_at)
      from public.subscriptions where owner_id = v_uid),
    'properties', coalesce((
      select jsonb_agg(
        to_jsonb(p) - 'wifi_password' - 'door_code' - 'access_guide'
          - 'cover_image_storage_path' - 'cover_image_storage_paths'
        order by p.created_at)
      from public.properties p where p.owner_id = v_uid), '[]'::jsonb),
    'content_items', coalesce((
      select jsonb_agg(to_jsonb(c) - 'image_storage_path'
               order by c.property_id, c.sort_order)
      from (
        select ci.* from public.content_items ci
        join public.properties p on p.id = ci.property_id
        where p.owner_id = v_uid
        order by ci.created_at desc limit 500
      ) c), '[]'::jsonb),
    'guest_requests', coalesce((
      select jsonb_agg(to_jsonb(r) - 'token_hash' - 'ip_hash'
               order by r.created_at desc)
      from (
        select gr.* from public.guest_requests gr
        join public.properties p on p.id = gr.property_id
        where p.owner_id = v_uid
        order by gr.created_at desc limit 500
      ) r), '[]'::jsonb),
    'service_requests', coalesce((
      select jsonb_agg(to_jsonb(r) - 'token_hash' - 'ip_hash'
               - 'idempotency_key' order by r.created_at desc)
      from (
        select sr.* from public.service_requests sr
        join public.properties p on p.id = sr.property_id
        where p.owner_id = v_uid
        order by sr.created_at desc limit 500
      ) r), '[]'::jsonb),
    'cleaning_jobs', coalesce((
      select jsonb_agg(to_jsonb(j) - 'token_hash'
               order by j.scheduled_at desc)
      from (
        select cj.* from public.cleaning_jobs cj
        join public.properties p on p.id = cj.property_id
        where p.owner_id = v_uid
        order by cj.scheduled_at desc limit 500
      ) j), '[]'::jsonb),
    'community', jsonb_build_object(
      'help_posts', coalesce((
        select jsonb_agg(to_jsonb(h) order by h.created_at desc)
        from (
          select * from public.community_help_posts
          where author_id = v_uid
          order by created_at desc limit 500
        ) h), '[]'::jsonb),
      'market_posts', coalesce((
        select jsonb_agg(to_jsonb(m) order by m.created_at desc)
        from (
          select * from public.community_market_posts
          where author_id = v_uid
          order by created_at desc limit 500
        ) m), '[]'::jsonb),
      'help_applications', coalesce((
        select jsonb_agg(to_jsonb(a) order by a.created_at desc)
        from (
          select * from public.community_help_applications
          where applicant_id = v_uid
          order by created_at desc limit 500
        ) a), '[]'::jsonb),
      'market_inquiries', coalesce((
        select jsonb_agg(to_jsonb(i) order by i.created_at desc)
        from (
          select * from public.community_market_inquiries
          where inquirer_id = v_uid
          order by created_at desc limit 500
        ) i), '[]'::jsonb),
      'reviews_written', coalesce((
        select jsonb_agg(to_jsonb(r) order by r.created_at desc)
        from (
          select * from public.community_reviews
          where reviewer_id = v_uid
          order by created_at desc limit 500
        ) r), '[]'::jsonb),
      'reviews_received', coalesce((
        select jsonb_agg(to_jsonb(r) order by r.created_at desc)
        from (
          select * from public.community_reviews
          where reviewee_id = v_uid and visible_at <= now()
          order by created_at desc limit 500
        ) r), '[]'::jsonb),
      'reports_made', coalesce((
        select jsonb_agg(to_jsonb(r) order by r.created_at desc)
        from (
          select * from public.community_reports
          where reporter_id = v_uid
          order by created_at desc limit 500
        ) r), '[]'::jsonb),
      'noshow_reports_made', coalesce((
        select jsonb_agg(to_jsonb(n) order by n.created_at desc)
        from (
          select * from public.community_noshow_reports
          where reporter_id = v_uid
          order by created_at desc limit 500
        ) n), '[]'::jsonb),
      'noshow_received_count', (
        select count(*) from public.community_noshow_reports
        where reported_id = v_uid),
      'blocked_user_ids', coalesce((
        select jsonb_agg(blocked_id order by created_at)
        from public.community_blocks
        where blocker_id = v_uid), '[]'::jsonb)
    )
  );
end;
$$;

revoke execute on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

-- === PART 8 ===
-- ---------------------------------------------------------------------------
-- 8. 후기 직접 조회 이중 방어: 미공개 후기는 작성자 본인·관리자만 본다.
--    (기존 정책은 인증 운영자 전원 조회라 블라인드를 우회할 수 있었다.)
-- ---------------------------------------------------------------------------
grant select (visible_at) on public.community_reviews to authenticated;

drop policy if exists community_reviews_select_verified
  on public.community_reviews;
create policy community_reviews_select_verified
  on public.community_reviews for select
  to authenticated
  using (
    public.is_master_aal2()
    or reviewer_id = auth.uid()
    or (
      visible_at <= now()
      and public.community_is_verified(auth.uid())
    )
  );

commit;
