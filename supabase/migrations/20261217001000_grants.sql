-- Stay Concierge LITE 테이블 권한 부여
-- 20261217000000_week1_init.sql 적용 후 RLS 테스트에서
-- authenticated 역할의 테이블 권한이 없어 permission denied가 발생해 추가한다.
-- RLS 정책이 행 접근을 제한하고, 이 권한은 테이블 접근 자체를 허용한다.

-- 운영자(authenticated): 본인 데이터 작업. profiles는 조회·이름 수정만,
-- subscriptions는 조회만(상태 변경은 마스터 서버 작업).
grant select, update on public.profiles to authenticated;
grant select on public.subscriptions to authenticated;
grant select, insert, update, delete on public.properties to authenticated;
grant select, insert, update, delete on public.content_items to authenticated;

-- 공개 QR(anon): 발행·활성 숙소의 공개 필드만. owner_id와 contact_guide는 제외한다.
grant select (id, name, type, public_slug, cover_image_url, published, is_active, created_at, updated_at)
  on public.properties to anon;
grant select (id, property_id, category, title, body, product_name, link_url, visibility, sort_order, created_at, updated_at)
  on public.content_items to anon;

-- 마스터 여부 확인 함수 실행 권한
grant execute on function public.is_master() to authenticated;
