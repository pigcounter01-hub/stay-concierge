# Stay Concierge LITE

생활형 숙소(삼삼엠투·에어비앤비) 운영자를 위한 QR 기반 디지털 컨시어지.
숙소 도착부터 생활 안내, 문제 해결, 퇴실·후기까지를 숙소명 단위로 관리합니다.
StayInKo와 저장소·DB·배포를 분리합니다.

기준 문서: `Stay_Concierge_LITE_v1.2.docx` (최종본)
확정 결정 (2026-12-17): 공개 QR 요청 접수(조회는 요청 단위 비공개 확인 링크),
알림은 파일럿 이메일 후 SMS 전환, 무료 안내서 1개 + 유료 숙소당 월 9,900원.

## 현재 상태 (1주차)

- 운영자 로그인/가입 화면 (Supabase Auth 연결 준비, 환경변수 없으면 로컬 데모 모드)
- 숙소 등록·목록·수정·비활성화·복제 화면 골격
- Supabase 마이그레이션 SQL: `supabase/migrations/20261217000000_week1_init.sql`
  (profiles, subscriptions, properties, content_items + RLS)
- 운영자 A/B 격리 단위 테스트와 RLS 검증 스크립트 (`supabase/tests/`)

아직 안 된 것: 실제 Supabase 프로젝트 연결, 안내 편집·QR(2주차), 요청 접수(3주차).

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

1. **새 Supabase 프로젝트 생성** (StayInKo 프로젝트와 분리) — 생성 후 URL·anon 키를 `.env`에 입력
2. 마이그레이션 적용과 RLS 격리 테스트 실행
3. GitHub 저장소 `stay-concierge` 생성 확인 후 초기 커밋 푸시
4. 2주차: 한국형 템플릿·안내 편집·QR 공개 안내
