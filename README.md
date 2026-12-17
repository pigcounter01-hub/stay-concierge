# Stay Concierge LITE

생활형 숙소(삼삼엠투·에어비앤비) 운영자를 위한 QR 기반 디지털 컨시어지.
숙소 도착부터 생활 안내, 문제 해결, 퇴실·후기까지를 숙소명 단위로 관리합니다.
StayInKo와 저장소·DB·배포를 분리합니다.

기준 문서: `Stay_Concierge_LITE_v1.2.docx` (최종본)
확정 결정 (2026-12-17): 공개 QR 요청 접수(조회는 요청 단위 비공개 확인 링크),
알림은 파일럿 이메일 후 SMS 전환, 무료 안내서 1개 + 유료 숙소당 월 9,900원.

## 현재 상태 (2주차, P0-A 안내서 발행)

- 운영자 로그인/가입 (Supabase Auth, 환경변수 없으면 로컬 데모 모드)
- 숙소 등록·목록·수정·비활성화·복제를 Supabase에 실제 저장 (본인 숙소만, RLS)
- 한국형 템플릿: 숙소 유형별 안내 초안 자동 생성 (비공개·미검수로 시작)
- 안내 콘텐츠 편집 공통 폼, 검수 완료·공개, 숨기기/해당 없음, 삭제
- 발행 흐름: 검수 확인 후 발행. 미검수 항목은 공개 페이지에 나오지 않음
- 공개 안내 페이지 `/g/:slug`, 가전 상세 `/g/:slug/c/:contentId` (로그인 없음)
- 숙소 QR·가전별 QR 생성, PNG 다운로드·인쇄
- Supabase 마이그레이션: `20261217000000_week1_init.sql`,
  `20261217001000_grants.sql` (적용 완료),
  `20261217002000_content_image_and_public_review.sql` (**적용 필요**, 아래 순서 참고)

아직 안 된 것: 요청 접수·알림(3주차), 사진 업로드(Storage, 지금은 URL 입력),
실제 계정 라이브 검증.

## 실행 방법

```bash
npm install
npm run dev
```

환경변수가 없으면 데모 모드로 열리고, 숙소 데이터는 브라우저에만 저장됩니다.

## 환경변수

`.env.example`을 복사해 `.env`를 만들고 값을 채우세요. 실제 키는 커밋하지 마세요.

```bash
cp .env.example .env
```

- `VITE_SUPABASE_URL`: 새 Supabase 프로젝트 URL
- `VITE_SUPABASE_ANON_KEY`: 새 Supabase 프로젝트 anon 키 (service role 키 금지)

## 테스트와 빌드

```bash
npm test        # 운영자 격리·복제 단위 테스트
npm run build   # 타입체크 + 빌드
```

RLS 검증은 새 Supabase 프로젝트에 마이그레이션을 적용한 뒤
`supabase/tests/rls_isolation_test.sql`의 UUID를 테스트 사용자로 바꿔 SQL Editor에서 실행합니다.

## 다음 단계 (사용자 승인 필요)

1. **마이그레이션 `20261217002000_content_image_and_public_review.sql` 적용**
   (content_items.image_url 추가). 앱이 이 컬럼을 조회하므로 **배포보다 먼저** 적용해야 한다.
2. 2주차 PR 병합
3. 실제 계정으로 로그인·숙소 등록·발행·QR 스캔 라이브 검증
4. 3주차: 공개 QR 요청 접수·상태 확인 링크·이메일 알림
