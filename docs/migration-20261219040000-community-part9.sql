-- 20261219040000_community_board.sql 분할 실행 9/13
-- 원본: supabase/migrations/20261219040000_community_board.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part13. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part13까지 끝나기 전에는 PR을 병합하지 않는다. 마지막 조각 전까지 테이블·RPC는 잠긴 상태다.

begin;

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

commit;
