-- 20261219040000_community_board.sql 분할 실행 6/13
-- 원본: supabase/migrations/20261219040000_community_board.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part13. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part13까지 끝나기 전에는 PR을 병합하지 않는다. 마지막 조각 전까지 테이블·RPC는 잠긴 상태다.

begin;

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

commit;
