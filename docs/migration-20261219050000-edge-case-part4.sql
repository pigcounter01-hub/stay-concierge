-- 20261219050000_edge_case_fixes.sql 분할 실행 4/8
-- 원본: supabase/migrations/20261219050000_edge_case_fixes.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part8. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part8까지 끝나기 전에는 PR을 병합하지 않는다. 권한은 함수마다 같은 조각에서 적용된다.

begin;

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

commit;
