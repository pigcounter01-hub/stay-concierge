-- 20261219050000_edge_case_fixes.sql 분할 실행 8/8
-- 원본: supabase/migrations/20261219050000_edge_case_fixes.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part8. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part8까지 끝나기 전에는 PR을 병합하지 않는다. 권한은 함수마다 같은 조각에서 적용된다.

begin;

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
