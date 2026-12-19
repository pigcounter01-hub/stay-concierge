-- 20261219050000_edge_case_fixes.sql 분할 실행 5/8
-- 원본: supabase/migrations/20261219050000_edge_case_fixes.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part8. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part8까지 끝나기 전에는 PR을 병합하지 않는다. 권한은 함수마다 같은 조각에서 적용된다.

begin;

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

commit;
