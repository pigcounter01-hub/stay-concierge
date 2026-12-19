-- 20261219040000_community_board.sql 분할 실행 13/13
-- 원본: supabase/migrations/20261219040000_community_board.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part13. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- 이 조각이 권한을 여는 마지막 단계다. 끝나면 검증 SQL을 실행하고 PR을 병합한다.

begin;

drop policy if exists community_market_select_verified
  on public.community_market_posts;
create policy community_market_select_verified
  on public.community_market_posts for select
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

drop policy if exists community_help_app_select_participant
  on public.community_help_applications;
create policy community_help_app_select_participant
  on public.community_help_applications for select
  to authenticated
  using (
    public.is_master_aal2()
    or applicant_id = auth.uid()
    or exists (
      select 1 from public.community_help_posts h
      where h.id = post_id and h.author_id = auth.uid())
  );

drop policy if exists community_market_inq_select_participant
  on public.community_market_inquiries;
create policy community_market_inq_select_participant
  on public.community_market_inquiries for select
  to authenticated
  using (
    public.is_master_aal2()
    or inquirer_id = auth.uid()
    or exists (
      select 1 from public.community_market_posts m
      where m.id = post_id and m.author_id = auth.uid())
  );

drop policy if exists community_reviews_select_verified
  on public.community_reviews;
create policy community_reviews_select_verified
  on public.community_reviews for select
  to authenticated
  using (
    public.is_master_aal2() or public.community_is_verified(auth.uid())
  );

drop policy if exists community_blocks_select_own
  on public.community_blocks;
create policy community_blocks_select_own
  on public.community_blocks for select
  to authenticated
  using (blocker_id = auth.uid());

drop policy if exists community_photos_select_viewer
  on public.community_photos;
create policy community_photos_select_viewer
  on public.community_photos for select
  to authenticated
  using (
    public.can_view_community_photo(storage_path)
    or owner_id = auth.uid()
  );

commit;
