-- Stay Concierge LITE 2주차: 안내 사진 URL + 공개 검수 강제
-- 적용 순서: 이 마이그레이션을 먼저 적용한 뒤 앱을 배포한다.
-- (앱이 content_items.image_url을 조회하므로 순서가 바뀌면 안내 조회가 실패한다)

-- 가전·안내 사진 URL (Storage 업로드는 후속, 2주차는 URL 입력)
alter table public.content_items
  add column if not exists image_url text not null default '';

-- 공개(anon) 조회 컬럼 권한: 사진과 검수 시각 추가
grant select (image_url, reviewed_at) on public.content_items to anon;

-- 미검수 항목은 공개 정책에서도 차단한다 (앱 쿼리 조건과 이중 방어)
drop policy if exists content_items_select_public on public.content_items;
create policy content_items_select_public
  on public.content_items for select
  to anon
  using (
    visibility = 'public'
    and reviewed_at is not null
    and exists (
      select 1 from public.properties p
      where p.id = property_id and p.published = true and p.is_active = true
    )
  );
