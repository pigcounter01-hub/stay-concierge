-- 20261219050000_edge_case_fixes.sql 분할 실행 7/8
-- 원본: supabase/migrations/20261219050000_edge_case_fixes.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part8. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part8까지 끝나기 전에는 PR을 병합하지 않는다. 권한은 함수마다 같은 조각에서 적용된다.

begin;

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

commit;
