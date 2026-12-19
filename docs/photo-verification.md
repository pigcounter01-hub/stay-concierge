# 안내 동영상 업로드와 사진 파일 검사

- 작성일: 2026-12-19
- 관련 마이그레이션: `supabase/migrations/20261219070000_guide_video_photo_verify.sql`
  (분할본: `docs/migration-20261219070000-guide-video-part1~4.sql`)
- 관련 문서: [운영 문서](operations.md), [백업·복원 절차](backup-restore.md)

## 1. 배포 순서 (중요)

1. 마이그레이션 `20261219070000` 적용 (분할본이면 part1 → part4)
2. Edge Function `verify-photo` 배포: `supabase functions deploy verify-photo`
3. Edge Function `delete-account` 재배포 (동영상 버킷 정리 추가분)
4. 앱 배포

앱은 `content_items.video_storage_path`를 조회하고 안내 사진 업로드 직후
`verify-photo`를 호출한다. 마이그레이션이나 함수 배포 전에 앱을 배포하면
안내 조회와 사진 업로드가 실패한다. 검증을 마치지 못하면 사진을 안내에
연결하지 않는 fail-closed 방식이다.

## 2. 안내 동영상 직접 업로드

- 버킷 `guide-videos` (공개, 30MB, `video/mp4`·`video/webm`만).
  공개 안내에서 로그인 없이 재생돼야 해서 공개 버킷이며, 파일 URL을 아는
  사람은 검수 여부와 무관하게 볼 수 있다. 경로는
  `owner_id/property_id/content_id/file_id.ext` UUID 조합이다.
- 클라이언트 검사: 타입, 30MB, 길이 120초, 매직바이트(MP4 `ftyp`,
  WebM EBML). 하나라도 실패하면 업로드하지 않는다.
- 동영상은 사진과 달리 재인코딩하지 않아 촬영 위치 같은 메타데이터가
  제거되지 않는다. 안내 편집 폼에 경고를 표시한다.
- 파일 업로드와 외부 URL 입력은 상호배타다. 교체·삭제·숙소 복제·회원
  탈퇴 시 업로드 파일을 정리하고, 백업 대상 버킷에 `guide-videos`가
  포함된다(`scripts/backup-storage.mjs`).
- 동영상을 바꾸면 검수 상태가 초기화돼 재검수 전까지 공개에서 내려간다.

## 3. 사진 파일 검사 강화

- 클라이언트 매직바이트 검사(`src/lib/imageSniff.ts`): JPEG/PNG/WebP
  실제 바이트가 선언한 타입과 일치해야 한다. 안내 사진
  (`prepareGuidePhoto`)은 재인코딩 전에, 요청·청소 사진
  (`compressImage`)은 압축 전에 검사한다.
- `compressImage`는 디코딩·스니핑 실패 시 원본을 그대로 올리지 않고
  그 파일만 차단한다. 요청·청소 화면은 파일별 경고로 안내하고 나머지
  사진은 계속 올린다.
- 서버 구조 검사(`supabase/functions/verify-photo`): 안내 사진 업로드
  직후 앱이 호출한다. 함수는 호출자 본인 경로인지 확인하고, service
  role로 객체를 읽어 헤더 매직바이트, JPEG EOI(`FF D9`), PNG IEND,
  WebP RIFF 크기와 확장자 일치를 검사한다. 불일치하면 객체를 삭제하고
  422를 돌려주며, 앱은 그 사진을 안내에 연결하지 않는다.

## 4. 한계

- 서버 검사는 파일 구조 확인까지다. 실제 이미지 디코딩이나 악성코드
  검사는 하지 않는다. 클라이언트 재인코딩(안내 사진)과 버킷의
  타입·크기 제한이 함께 있어야 한다.
- 대표사진·커뮤니티 사진은 클라이언트 스니핑·재인코딩까지만 적용되고
  `verify-photo` 호출은 안내 사진에만 연결돼 있다. 필요하면 같은
  방식으로 넓힌다.
- 동영상 길이는 클라이언트 메타데이터로만 검사한다. 서버에서는
  버킷 크기·타입 제한만 강제된다.
