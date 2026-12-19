-- 20261219040000_community_board.sql 분할 실행 12/13
-- 원본: supabase/migrations/20261219040000_community_board.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part13. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part13까지 끝나기 전에는 PR을 병합하지 않는다. 마지막 조각 전까지 테이블·RPC는 잠긴 상태다.

begin;

-- ---------------------------------------------------------------------------
-- 10. 권한 부여 (마지막 단계에서만 연다)
--     - anon 권한 없음. 내부 헬퍼는 클라이언트 직접 호출 금지.
--     - 주소·연락처 컬럼은 grant하지 않는다(RPC로만 공개).
--     - 직접 조회는 비공개 컬럼을 뺀 컬럼 grant + RLS 정책으로 이중 방어.
-- ---------------------------------------------------------------------------
-- RLS 정책이 호출하는 boolean 판정 헬퍼만 authenticated에 연다.
revoke execute on function public.community_is_verified(uuid)
  from public, anon;
grant execute on function public.community_is_verified(uuid)
  to authenticated;
revoke execute on function public.community_assert_verified()
  from public, anon, authenticated;
revoke execute on function public.community_assert_viewer()
  from public, anon, authenticated;
revoke execute on function public.community_blocked_pair(uuid, uuid)
  from public, anon;
grant execute on function public.community_blocked_pair(uuid, uuid)
  to authenticated;
revoke execute on function public.community_contact_visible(text, timestamptz)
  from public, anon, authenticated;
revoke execute on function public.community_valid_phone(text)
  from public, anon, authenticated;
revoke execute on function public.community_author_json(uuid)
  from public, anon, authenticated;
revoke execute on function public.community_help_json(
  public.community_help_posts, uuid) from public, anon, authenticated;
revoke execute on function public.community_market_json(
  public.community_market_posts, uuid) from public, anon, authenticated;
revoke execute on function public.community_default_address(uuid)
  from public, anon, authenticated;
revoke execute on function public.community_assert_own_published_property(
  uuid, uuid) from public, anon, authenticated;
revoke execute on function public.community_validate_help_input(
  text, text, text, integer, timestamptz, text, text, boolean)
  from public, anon, authenticated;
revoke execute on function public.community_validate_market_input(
  text, text, text, text, text, integer, text, text, text, text)
  from public, anon, authenticated;

-- Storage 정책이 호출하는 판정 함수만 authenticated에 연다.
revoke execute on function public.is_community_photo_upload_path(text)
  from public, anon;
revoke execute on function public.can_view_community_photo(text)
  from public, anon;
grant execute on function public.is_community_photo_upload_path(text)
  to authenticated;
grant execute on function public.can_view_community_photo(text)
  to authenticated;

-- 운영자 RPC: authenticated만 실행 가능하고 내부에서 인증을 다시 확인한다.
revoke execute on function public.community_my_status() from public, anon;
revoke execute on function public.community_list_help(integer) from public, anon;
revoke execute on function public.community_list_market(integer) from public, anon;
revoke execute on function public.community_get_help(uuid) from public, anon;
revoke execute on function public.community_get_market(uuid) from public, anon;
revoke execute on function public.community_create_help(
  uuid, text, text, text, integer, timestamptz, text, text) from public, anon;
revoke execute on function public.community_update_help(
  uuid, uuid, text, text, text, integer, timestamptz, text, text)
  from public, anon;
revoke execute on function public.community_apply_help(
  uuid, integer, text, text) from public, anon;
revoke execute on function public.community_withdraw_application(uuid)
  from public, anon;
revoke execute on function public.community_select_application(uuid)
  from public, anon;
revoke execute on function public.community_report_completion(uuid, text)
  from public, anon;
revoke execute on function public.community_confirm_completion(uuid)
  from public, anon;
revoke execute on function public.community_cancel_help(uuid, text)
  from public, anon;
revoke execute on function public.community_create_market(
  uuid, text, text, text, text, text, integer, text, text, text, text)
  from public, anon;
revoke execute on function public.community_update_market(
  uuid, uuid, text, text, text, text, text, integer, text, text, text, text)
  from public, anon;
revoke execute on function public.community_inquire_market(
  uuid, text, text, text) from public, anon;
revoke execute on function public.community_withdraw_inquiry(uuid)
  from public, anon;
revoke execute on function public.community_accept_inquiry(uuid, text)
  from public, anon;
revoke execute on function public.community_complete_market(uuid)
  from public, anon;
revoke execute on function public.community_cancel_market(uuid, text)
  from public, anon;
revoke execute on function public.community_review(text, uuid, integer, text)
  from public, anon;
revoke execute on function public.community_report(text, uuid, text, text)
  from public, anon;
revoke execute on function public.community_block(uuid) from public, anon;
revoke execute on function public.community_unblock(uuid) from public, anon;
revoke execute on function public.community_list_blocks() from public, anon;
revoke execute on function public.community_create_photo(
  text, uuid, text, text, text, integer) from public, anon;
revoke execute on function public.community_confirm_photo(uuid)
  from public, anon;
revoke execute on function public.community_delete_photo(uuid)
  from public, anon;
revoke execute on function public.master_community_overview() from public, anon;
revoke execute on function public.master_community_moderate(
  text, text, uuid, text) from public, anon;

grant execute on function public.community_my_status() to authenticated;
grant execute on function public.community_list_help(integer) to authenticated;
grant execute on function public.community_list_market(integer) to authenticated;
grant execute on function public.community_get_help(uuid) to authenticated;
grant execute on function public.community_get_market(uuid) to authenticated;
grant execute on function public.community_create_help(
  uuid, text, text, text, integer, timestamptz, text, text) to authenticated;
grant execute on function public.community_update_help(
  uuid, uuid, text, text, text, integer, timestamptz, text, text)
  to authenticated;
grant execute on function public.community_apply_help(
  uuid, integer, text, text) to authenticated;
grant execute on function public.community_withdraw_application(uuid)
  to authenticated;
grant execute on function public.community_select_application(uuid)
  to authenticated;
grant execute on function public.community_report_completion(uuid, text)
  to authenticated;
grant execute on function public.community_confirm_completion(uuid)
  to authenticated;
grant execute on function public.community_cancel_help(uuid, text)
  to authenticated;
grant execute on function public.community_create_market(
  uuid, text, text, text, text, text, integer, text, text, text, text)
  to authenticated;
grant execute on function public.community_update_market(
  uuid, uuid, text, text, text, text, text, integer, text, text, text, text)
  to authenticated;
grant execute on function public.community_inquire_market(
  uuid, text, text, text) to authenticated;
grant execute on function public.community_withdraw_inquiry(uuid)
  to authenticated;
grant execute on function public.community_accept_inquiry(uuid, text)
  to authenticated;
grant execute on function public.community_complete_market(uuid)
  to authenticated;
grant execute on function public.community_cancel_market(uuid, text)
  to authenticated;
grant execute on function public.community_review(text, uuid, integer, text)
  to authenticated;
grant execute on function public.community_report(text, uuid, text, text)
  to authenticated;
grant execute on function public.community_block(uuid) to authenticated;
grant execute on function public.community_unblock(uuid) to authenticated;
grant execute on function public.community_list_blocks() to authenticated;
grant execute on function public.community_create_photo(
  text, uuid, text, text, text, integer) to authenticated;
grant execute on function public.community_confirm_photo(uuid)
  to authenticated;
grant execute on function public.community_delete_photo(uuid)
  to authenticated;
grant execute on function public.master_community_overview() to authenticated;
grant execute on function public.master_community_moderate(
  text, text, uuid, text) to authenticated;

-- 직접 조회 이중 방어: 비공개 컬럼(exact_address/contact_phone) 제외 grant.
grant select (
  id, author_id, property_id, category, region, description, reward_krw,
  deadline_at, status, matched_helper_id, matched_at,
  completion_reported_at, completion_note, completed_at, cancelled_at,
  cancelled_by, cancel_reason, hidden_at, created_at, updated_at
) on public.community_help_posts to authenticated;
grant select (
  id, post_id, applicant_id, eta_minutes, message, status,
  created_at, updated_at
) on public.community_help_applications to authenticated;
grant select (
  id, author_id, property_id, kind, category, condition, title, description,
  price_krw, exchange_want, region, status, buyer_id, delivery_method,
  reserved_at, completed_at, cancelled_at, cancelled_by, cancel_reason,
  hidden_at, created_at, updated_at
) on public.community_market_posts to authenticated;
grant select (
  id, post_id, inquirer_id, message, offer_text, status,
  created_at, updated_at
) on public.community_market_inquiries to authenticated;
grant select (
  id, help_post_id, market_post_id, reviewer_id, reviewee_id, rating,
  comment, created_at
) on public.community_reviews to authenticated;
grant select (blocker_id, blocked_id, created_at)
  on public.community_blocks to authenticated;
grant select (
  id, owner_id, help_post_id, market_post_id, kind, storage_path,
  file_name, content_type, size_bytes, uploaded_at, created_at
) on public.community_photos to authenticated;
-- community_reports는 직접 조회 grant 없음(관리자 RPC만).

drop policy if exists community_help_select_verified
  on public.community_help_posts;
create policy community_help_select_verified
  on public.community_help_posts for select
  to authenticated
  using (
    public.is_master_aal2()
    or (
      public.community_is_verified(auth.uid())
      and (hidden_at is null or author_id = auth.uid())
      and (author_id = auth.uid()
        or not public.community_blocked_pair(author_id, auth.uid()))
    )
  );

commit;
