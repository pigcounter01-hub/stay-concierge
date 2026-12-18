-- Stay Concierge LITE 운영 DB 버그 수정: 게스트 요청 사진 업로드 실패
-- 적용 순서: 20261218030000까지 적용된 DB에 이 파일을 적용한 뒤, 이 PR을
--   병합한다. 앱 코드 변경이 없어 배포 순서는 결과에 영향을 주지 않지만,
--   마이그레이션 적용 전에는 게스트 요청 사진 업로드가 계속 실패한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB에 적용 금지.
-- 재실행 안전: create or replace, drop policy if exists + create policy,
--   revoke/grant 반복 가능. 전체를 한 트랜잭션으로 묶어 부분 적용을 막는다.
--
-- 버그 (2026-12-18 재검증에서 발견, anon 업로드 시
--   "permission denied for table attachments"):
--   request-photos 버킷 insert 정책이 public.attachments와
--   public.guest_requests를 직접 참조하는데, anon에는 두 테이블 권한이
--   전혀 없다(의도적으로 RPC만 허용). 정책 식 평가 때 권한 검사가 걸려
--   토큰 검증으로 발급된 경로에도 업로드가 전부 실패했다.
--   수정: security definer 헬퍼가 발급 경로·미업로드·요청 유효성을
--   판정하고, 정책은 헬퍼만 호출한다(20261218030000 공개 정책 수정과
--   같은 방식). attachments/guest_requests를 anon에 grant하지 않는다.
--
-- 함께 정리: 조회(서명 URL) 정책도 attachments/properties를 직접
--   참조한다. authenticated에는 attachments select와 properties
--   owner_id 조회 권한이 있어 현재 동작하지만, 권한 구성이 바뀌면 같은
--   방식으로 깨질 수 있어 헬퍼로 교체한다. 판정 기준은 기존과 동일
--   (관리자 MFA aal2 또는 숙소 운영자 본인).

begin;

-- ---------------------------------------------------------------------------
-- 1. 업로드 경로 판정 헬퍼
--    create_request_attachment가 발급한 첨부 경로이고, 아직 업로드되지
--    않았고, 요청이 취소되지 않았고 만료 전일 때만 true.
--    반환값은 boolean 하나뿐이라 요청 정보가 새지 않는다.
-- ---------------------------------------------------------------------------
create or replace function public.is_request_photo_upload_path(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.attachments a
    join public.guest_requests r on r.id = a.request_id
    where a.storage_path = p_name
      and a.uploaded_at is null
      and r.revoked_at is null
      and r.expires_at > now()
  );
$$;

revoke execute on function public.is_request_photo_upload_path(text) from public;
grant execute on function public.is_request_photo_upload_path(text)
  to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. 조회 판정 헬퍼 (관리자 MFA aal2 또는 숙소 운영자 본인)
--    auth.uid()는 JWT 클레임 기반이라 security definer 안에서도 호출자
--    기준으로 동작한다.
-- ---------------------------------------------------------------------------
create or replace function public.can_view_request_photo(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_master_aal2()
    or exists (
      select 1
      from public.attachments a
      join public.properties p on p.id = a.property_id
      where a.storage_path = p_name
        and p.owner_id = auth.uid()
    );
$$;

revoke execute on function public.can_view_request_photo(text) from public;
grant execute on function public.can_view_request_photo(text)
  to authenticated;

-- anon은 요청 테이블 직접 접근 없이 RPC만 사용한다(기존 정책 유지).
revoke all on public.attachments from anon;
revoke all on public.guest_requests from anon;

-- ---------------------------------------------------------------------------
-- 3. request-photos 버킷 정책 교체 (판정 기준은 기존과 동일)
-- ---------------------------------------------------------------------------
drop policy if exists request_photos_anon_upload_issued_path on storage.objects;
create policy request_photos_anon_upload_issued_path
  on storage.objects for insert
  to anon, authenticated
  with check (
    bucket_id = 'request-photos'
    and public.is_request_photo_upload_path(name)
  );

drop policy if exists request_photos_select_owner_or_master on storage.objects;
create policy request_photos_select_owner_or_master
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'request-photos'
    and public.can_view_request_photo(name)
  );

commit;
