-- 20261219040000_community_board.sql 분할 실행 4/13
-- 원본: supabase/migrations/20261219040000_community_board.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part13. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part13까지 끝나기 전에는 PR을 병합하지 않는다. 마지막 조각 전까지 테이블·RPC는 잠긴 상태다.

begin;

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

commit;
