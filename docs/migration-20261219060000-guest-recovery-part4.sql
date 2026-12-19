-- 20261219060000_guest_recovery_rate_limit.sql 분할 실행 4/5
-- 원본: supabase/migrations/20261219060000_guest_recovery_rate_limit.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part5. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part5까지 끝나기 전에는 앱을 배포하지 않는다. 권한은 함수·테이블마다 같은 조각에서 적용된다.

begin;
-- ---------------------------------------------------------------------------
-- 6. 운영자 상태 변경 반환값에서 비밀 컬럼 제거
--    update_guest_request는 guest_requests 행 전체를 반환하므로, 접수번호·
--    해시류가 운영자에게 새지 않게 반환 직전 null로 비운다.
--    본문 로직은 20261217003000 원본과 동일하다.
-- ---------------------------------------------------------------------------
create or replace function public.update_guest_request(
  p_request_id uuid,
  p_status text,
  p_message text
)
returns public.guest_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request public.guest_requests%rowtype;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if p_status not in ('received', 'in_progress', 'completed') then
    raise exception '상태가 올바르지 않습니다.';
  end if;
  if char_length(coalesce(p_message, '')) > 1000 then
    raise exception '답변은 1000자 이하로 입력해 주세요.';
  end if;

  select r.* into v_request
  from public.guest_requests r
  join public.properties p on p.id = r.property_id
  where r.id = p_request_id and p.owner_id = auth.uid()
  for update of r;
  if not found then
    raise exception '요청을 찾을 수 없습니다.';
  end if;

  if not (
    v_request.status = p_status
    or (v_request.status = 'received' and p_status in ('in_progress', 'completed'))
    or (v_request.status = 'in_progress' and p_status = 'completed')
  ) then
    raise exception '이미 완료된 요청은 상태를 되돌릴 수 없습니다.';
  end if;

  update public.guest_requests
  set status = p_status
  where id = p_request_id
  returning * into v_request;

  insert into public.request_events (request_id, actor_type, status, message)
  values (p_request_id, 'operator', p_status, trim(coalesce(p_message, '')));

  v_request.token_hash := null;
  v_request.ip_hash := null;
  v_request.idempotency_key := null;
  v_request.receipt_code := null;
  v_request.client_key_hash := null;
  v_request.body_hash := null;
  return v_request;
end;
$$;

revoke execute on function public.update_guest_request(uuid, text, text)
  from public, anon;
grant execute on function public.update_guest_request(uuid, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 7. 내 데이터 내보내기: guest_requests 제외 목록에 receipt_code·
--    client_key_hash·body_hash·idempotency_key 추가.
--    (멱등 키를 알면 중복 제출 응답으로 접수번호를 얻을 수 있어 함께 뺀다.
--     PIN 해시는 별도 테이블이라 원래부터 포함되지 않는다.)
--    본문은 20261219050000 원본에서 위 제외 목록만 바꾼 것이다.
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
               - 'receipt_code' - 'client_key_hash' - 'body_hash'
               - 'idempotency_key'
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
