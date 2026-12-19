# Stay Concierge LITE

생활형 숙소(삼삼엠투·에어비앤비) 운영자를 위한 QR 기반 디지털 컨시어지.
숙소 도착부터 생활 안내, 문제 해결, 퇴실·후기까지를 숙소명 단위로 관리합니다.
StayInKo와 저장소·DB·배포를 분리합니다.

기준 문서: `Stay_Concierge_LITE_v1.2.docx` (최종본)
확정 결정 (2026-12-17): 공개 QR 요청 접수(조회는 요청 단위 비공개 확인 링크),
알림은 파일럿 이메일 후 SMS 전환, 무료 안내서 1개 + 유료 숙소당 월 9,900원.

## 현재 상태 (6주차, 통합 점검·파일럿 준비)

- UI 버그 수정: 목록에서 숙소·안내·장소·서비스·템플릿 '수정'을 누르면
  폼으로 스크롤+포커스, 숙소·안내 폼은 하단 고정 저장 바(결과 메시지도
  바 안에 표시), 안내 제목이 비면 인라인 오류+제목 칸 강조·포커스,
  목록 아래에서 누른 결과는 하단 토스트로 표시. 게스트 퇴실·만족도는
  안내 본문 조회가 실패해도 숙소 기본 정보만으로 제출할 수 있고
  부분 로드 안내를 보여준다

- 운영자 로그인/가입 (Supabase Auth, 환경변수 없으면 로컬 데모 모드)
- 가입 시 이용약관·개인정보 동의 필수(전문 보기 모달, 법률 검토 전 초안 표시),
  동의 버전·시각을 profiles에 기록. 이메일 인증 안내와 인증 메일 재발송,
  인증 전 로그인 시도 시 안내
- 비밀번호 재설정: 재설정 메일 요청 → 링크로 돌아오면 새 비밀번호 입력,
  만료 링크 안내. 중복 제출 방지
- 회원 탈퇴: 비밀번호 재확인 + '탈퇴' 입력 후 Edge Function
  `supabase/functions/delete-account/`가 사진·숙소·안내·요청·설정·구독·
  프로필과 auth 계정을 삭제한다. **함수가 배포되지 않은 환경에서는
  탈퇴가 완료되지 않는다.** 마스터 계정은 탈퇴 차단, 감사 로그는
  운영 기록으로 남기되 개인 식별 내용을 익명화한다
- 숙소 등록·목록·수정·비활성화·복제를 Supabase에 실제 저장 (본인 숙소만, RLS)
- 숙소 기본 정보: 운영자 이름·주소 지역·핸드폰(필수), 상세 주소·층/호수·
  이메일·체크인/체크아웃 시간·최대 인원(선택). 주소·연락처는 기본 비공개이고
  운영자가 공개를 켠 경우에만 게스트 안내에 표시되며, 층/호수는 공개되지 않는다.
  분석 근거는 `docs/property-basics-research.md`
- 한국형 템플릿: 숙소 유형별 안내 초안 자동 생성 (비공개·미검수로 시작)
- 안내 콘텐츠 편집 공통 폼, 검수 완료·공개, 숨기기/해당 없음, 삭제
- 안내 사진 직접 업로드: JPEG/PNG/WebP 선택, 미리보기·교체·삭제,
  저장 시 긴 변 1600px 압축과 EXIF 위치정보 제거 후 공개 버킷
  `guide-photos`에 업로드(압축 후 5MB 이하). 사진 URL 입력칸은 제거했고 기존 URL 사진 표시는 유지.
  공개 버킷이라 URL을 아는 사람은 사진을 볼 수 있으므로 민감한 사진은
  올리지 않는다. 데모 모드에서는 업로드 비활성
- 숙소 대표사진 직접 업로드: 등록·수정 화면에서 + 버튼으로 최대 5장 선택,
  썸네일 목록·개별 삭제·대표(첫 장) 지정. 공개 안내에서는 넘겨보기·썸네일 표시.
  안내 사진과 같은 압축·EXIF 제거 후 `guide-photos`의
  `owner/property/cover/` 경로에 저장한다. 사진 URL 입력칸은 없고
  기존 URL 사진 표시는 유지한다. 데모 모드에서는 업로드 비활성.
  비활성화는 되돌릴 수 있어 파일을 지우지 않고, 교체·삭제·탈퇴 때 정리한다
- 발행 흐름: 검수 확인 후 발행. 미검수 항목은 공개 페이지에 나오지 않음
- 공개 안내 페이지 `/g/:slug`, 가전 상세 `/g/:slug/c/:contentId` (로그인 없음)
- 숙소 QR·가전별 QR 생성, PNG 다운로드·인쇄
- 공개 QR 요청 접수 `/g/:slug/request`: 서버 RPC로만 접수(유형·길이 검증,
  IP 해시 기준 시간당 5건 속도 제한, 중복 제출 방지 키), 토큰은 해시만 저장
- 비공개 확인 링크 `/g/:slug/my-request#토큰`: 본인 요청 상태·운영자 답변 조회
- 사진 첨부 최대 3장(5MB, JPEG/PNG/WebP): 토큰 검증 후 발급된 경로로만
  비공개 버킷 `request-photos`에 업로드, 운영자는 단기 서명 URL로 조회
- 운영자 현황판: 숙소별 미처리 건수, 도움 요청 게시판(행 클릭 상세,
  목록·상세에서 바로 완료 버튼), 상태 변경(접수→처리 중→완료)·답변.
  퇴실 신고·만족도도 게시판 행(날짜·상태/점수·요약)+상세 펼침으로 본다.
  게스트 퇴실 신고·만족도 작성은 제목·내용 글쓰기 형식이다
- 셀프 해결: 안내 상세에서 해결됨/해결 안 됨 응답, 미해결 시 요청 폼 유형 자동 선택
- 운영자 알림 설정: 받을 이메일·켜기/끄기. 현황판에 미처리 강조,
  알림 발송 실패 표시와 재발송 버튼
- 이메일 발송 Edge Function `supabase/functions/send-notifications/`:
  운영자 알림(도움 요청·퇴실·부가서비스·청소 완료 제출)과 게스트 자동
  메시지(체크인 전날 등)를 한 번 호출로 claim해 발송, 성공/실패 기록,
  중복 발송 방지, 제공자 일시 오류 재시도. 제공자 키가 없으면 claim하지
  않고 대기 상태로 두어 키 연결 후 자동 발송된다. 알림 설정 화면에
  발송 연결 상태(연결됨/대기 누적/실패)를 표시한다 (아래 참고)
- 관리자 화면은 운영자 화면과 분리된 `/admin` 주소에서만 연다
  (관리자 로그인 → MFA → 대시보드, 미리보기는 `/admin/preview`,
  옛 `/master-preview`도 같은 미리보기를 연다)
- 마스터 화면: 운영자 목록(검색·구독 필터) → 아이디 클릭 → 운영자 상세
  (숙소·구독) → 숙소 상세(안내·요청 조회, 읽기 전용 기본).
  수정은 사유 입력 후에만, 열람·수정·구독 변경은 감사 로그 기록
- 마스터 권한: role=master + MFA(aal2) 세션만. 서버 RPC가 강제한다
- 관리자 전체 숙소·도움 요청 목록과 미처리 수는 목록 RPC로 전체 기준 조회한다.
  목록 조회는 감사 로그를 남기지 않고, 숙소·운영자 상세 열람은 기록한다
- 로그 정리: 관리자 화면에서 건수를 보고 기간별로 삭제한다. 오류 로그는
  30일/90일 이전·전체, 감사 로그는 90일/1년 이전만(전체 삭제 금지),
  알림 로그는 발송 완료 90일 이전만 지울 수 있고 삭제 기록은 감사 로그에 남는다.
  보존 정책(오류 90일·감사 1년·발송 완료 알림 90일·시도 기록 90일)과
  확인 링크 만료 기준은 `docs/data-retention.md`, pg_cron 자동 삭제는
  마이그레이션 `20261219010000` 적용 후 동작한다(적용 전 월 1회 수동 정리)
- 퇴실 체크·신고 `/g/:slug/checkout`: 숙소별 체크 항목(운영자 편집, 기본값
  개인 물품·쓰레기·창문·냉난방·조명·열쇠 반납), 공개 RPC 접수
  (속도 제한·중복 방지), 운영자 확인 전 상태 변경 없음(자동 공실 전환 금지).
  운영자는 현황판에서 확인하거나 사유를 기록해 취소한다.
  신고 시 이메일 알림 기록(pending)이 쌓여 4주차 발송 흐름을 재사용한다
- 만족도 `/g/:slug/feedback`: 전체 1~5점 + 청결·안내·편의 항목별 점수,
  선택 의견. 익명·미검증 응답임을 운영자 화면에 표시하고 집계·원문을 보여준다.
  중복은 멱등 키와 IP 속도 제한으로 줄이지만, 익명이라 다른 기기/IP의
  재응답까지 막을 수는 없다
- 후기 안내: 만족도 점수와 무관하게 동일한 문구·링크를 보여준다.
  후기 링크는 숙소별로 설정하며, 긍정 유도·대가 문구는 넣지 않는다.
  플랫폼별 외부 링크 허용 정책은 출시 전에 확인해야 한다
- Supabase 마이그레이션: `20261217000000`~`20261217006000` (적용 완료),
  `20261217007000_auth_consent_account_deletion.sql` (**적용 필요**, 아래 순서 참고)
- 6주차: 출시 기준 대조표·파일럿 가이드·개인정보/약관 초안 (`docs/`),
  보안 점검에서 마스터 MFA 우회 RLS 정책 발견 → 06000 마이그레이션으로 수정
- 환경 분리: `VITE_APP_ENV=dev|prod`로 개발/운영 환경을 구분한다
  (절차는 `docs/operations.md`)
- PWA: 홈 화면 설치를 지원한다. 서비스 워커는 정적 자산만 캐시하고
  안내·요청·개인정보 데이터는 캐시하지 않는다
- 오류 로그: 개인정보를 제외한 오류를 기록해 운영 점검에 쓴다
  (기록 원칙·보관 주기는 `docs/operations.md`)
- 운영자 정지: 마스터가 문제 운영자를 정지시켜 서비스 이용을 막을 수 있다

아직 안 된 것: 이메일 실제 발송(Resend 키·발신 도메인·Edge Function 배포·
cron 필요, 절차는 `docs/email-notifications.md`), 청소 완료 알림 마이그레이션
`20261219000000` 운영 적용, 인증/재설정 메일 실제 수신 검증(Supabase Auth
이메일 설정·redirect URL 필요), 실제 계정 라이브 검증.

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

- `VITE_APP_ENV`: `dev`(개발) 또는 `prod`(운영). 환경 배너와 오류 로그
  환경 구분에 쓴다. 개발/운영 Supabase 분리 절차는 `docs/operations.md`
- `VITE_SUPABASE_URL`: 새 Supabase 프로젝트 URL
- `VITE_SUPABASE_ANON_KEY`: 새 Supabase 프로젝트 anon 키 (service role 키 금지)

## 테스트와 빌드

```bash
npm test        # 운영자 격리·복제 단위 테스트
npm run build   # 타입체크 + 빌드
```

RLS 검증은 마이그레이션을 적용한 **개발 DB에서만** 실행합니다(운영 DB 금지).
검증 SQL 5종을 순서대로 실행하는 통합 스크립트와 절차는
`supabase/tests/run_all.sql`, `docs/rls-verification.md`를 보세요.

## 문서

- [운영 문서](docs/operations.md): 개발/운영 환경 분리, 백업·복구,
  API 요청 제한, 부적절 이미지 대응, 오류 로그 운영
- [데이터 보존·자동 정리](docs/data-retention.md): 로그 보존 기간,
  확인 링크 만료, 자동 삭제 스케줄과 수동 절차
- [백업·복원 절차](docs/backup-restore.md): Supabase 백업 확인, pg_dump,
  Storage 파일 백업, 복원 테스트 (`scripts/backup-db.sh`,
  `scripts/backup-storage.mjs`)
- [운영자 온보딩 가이드](docs/operator-onboarding.md): 가입→숙소→QR→
  요청 처리, 샘플 숙소 안내
- [RLS 통합 검증](docs/rls-verification.md): 검증 SQL 실행 절차와 실패 시 조치
- [다국가 정책 검토](docs/global-policy-review.md): 국외 이전, 언어, 시간대,
  후기 정책, 결제·세금, 긴급번호 등 진출 전 검토 항목
- [출시 기준 대조표](docs/launch-checklist.md), [파일럿 가이드](docs/pilot-guide.md),
  [개인정보/약관 초안](docs/privacy-terms-draft.md)

## 마스터 계정 지정 (수동, UI에서 역할 상승 금지)

가입한 계정을 SQL Editor에서 마스터로 올리고, 그 계정으로 Supabase Auth
MFA(TOTP)를 등록해야 마스터 화면이 열린다.

```sql
update public.profiles set role = 'master'
where id = (select id from auth.users where email = '마스터이메일');
```

## 이메일 인증·비밀번호 재설정 메일이 실제로 가려면

인증 메일과 재설정 메일은 Supabase Auth가 보낸다. 앱 코드만으로는 부족하고
아래 설정이 필요하다.

1. Supabase 대시보드 Authentication → Providers → Email에서
   "Confirm email" 켜기 (끄면 가입 즉시 로그인되고 인증 메일이 가지 않는다)
2. Authentication → URL Configuration에 배포 주소 등록:
   Site URL과 Redirect URLs에 앱 origin(예: `https://배포주소`) 추가.
   등록되지 않은 주소로는 인증·재설정 링크가 돌아오지 않는다.
   로컬 개발 시 `http://localhost:5173`도 추가한다.
3. 기본 발송은 Supabase 내장 메일러라 발송 한도가 낮고 스팸으로 분류될 수
   있다. 파일럿 전에 Authentication → SMTP Settings에 자체 SMTP
   (Resend 등)를 연결하는 것을 권장한다.
4. 메일 템플릿(Confirm signup, Reset password) 문구를 한국어로 다듬는다.

## 회원 탈퇴를 실제로 켜려면

1. 마이그레이션 `20261217007000` 적용
2. Edge Function 배포: `supabase functions deploy delete-account`
   (SUPABASE_URL·SUPABASE_ANON_KEY·SUPABASE_SERVICE_ROLE_KEY는 자동 주입)
3. 테스트 계정으로 탈퇴 전 흐름 검증: 사진·숙소·요청 삭제, 감사 로그 익명화,
   마스터 계정 차단

## 이메일 알림을 실제로 켜려면

상세 절차(키·도메인·cron·검증)는 `docs/email-notifications.md` 참고.

1. Resend 계정과 발신 도메인 인증, API 키 발급 (도메인 인증 전에는
   가입 이메일 본인에게만 발송 가능)
2. Edge Function 배포: `supabase functions deploy send-notifications`
   (`index.ts`와 `logic.ts` 함께)
3. secrets 설정: `RESEND_API_KEY`, `NOTIFICATION_FROM_EMAIL`,
   `APP_URL`, `CRON_SECRET`(필수 권장)
4. 스케줄러(cron)로 5분 간격 함수 호출 설정

키가 없으면 함수는 claim하지 않고 `configured: false`로 응답하며,
알림은 대기 상태로 쌓인다. 키를 연결하면 다음 호출에서 자동 발송된다
(자동 메시지는 발송 시각 48시간 이내 건만).

## GitHub Pages 배포

`main`에 병합하면 `.github/workflows/deploy-pages.yml`이 빌드해
https://pigcounter01-hub.github.io/stay-concierge/ 로 자동 배포한다.

최초 1회 설정이 필요하다.

0. 워크플로 파일 `.github/workflows/deploy-pages.yml`이 저장소에 있어야
   한다. Muse GitHub 앱에는 워크플로 파일 쓰기 권한이 없어, 원본을
   `docs/deploy-pages.workflow.yml`에 넣어 두었다. GitHub 웹에서
   Add file → Create new file로 경로를
   `.github/workflows/deploy-pages.yml`로 만들고 원본 내용을 붙여넣는다.
1. 저장소 Settings → Pages → Build and deployment → Source를
   **GitHub Actions**로 바꾼다. (브랜치에서 직접 서빙하면 원본 파일이
   그대로 나가 빈 화면이 된다.)
2. 이 PR을 `main`에 병합한다. Actions 탭에서 배포 성공을 확인한다.
3. Supabase Authentication → URL Configuration에
   Site URL `https://pigcounter01-hub.github.io/stay-concierge/`와
   Redirect URL 같은 주소를 등록한다. 하위 경로까지 포함해야
   인증·재설정 메일 링크가 앱으로 돌아온다.

동작 방식:

- 빌드 시 `VITE_BASE_PATH=/stay-concierge/`로 자산·라우터·QR URL·
  manifest·서비스 워커 경로를 하위 경로에 맞춘다. 루트 배포는
  이 값을 비우면 기존과 같다.
- SPA 깊은 링크(`/stay-concierge/g/:slug` 등) 새로고침은 빌드가 만든
  `dist/404.html`(index.html 복사본)이 받아 앱을 띄운다.
- 워크플로의 Supabase 키는 publishable 키라 공개돼도 되는 값이다.
  데이터 보호는 RLS가 담당하며, service_role 키는 넣지 않는다.

## 다음 단계 (사용자 승인 필요)

1. **마이그레이션 `20261217010000_cover_photo_upload.sql` 적용**
   (대표사진 경로 컬럼·검증 트리거·Storage 정책 확장·탈퇴 경로).
   앱 배포보다 먼저. 09000까지는 적용 완료 상태다.
2. 대표사진 PR 병합, delete-account Edge Function 배포,
   Supabase Auth 이메일 인증·redirect URL·SMTP 설정
3. 검증 SQL 실제 DB 실행(안내·대표사진 포함),
   실제 계정 라이브 검증(가입→발행→QR→요청→퇴실→만족도 전 흐름)
4. 이메일 제공자 키 발급·Edge Function 배포·스케줄 설정
5. 마스터 계정 지정 + MFA 등록, 모바일 360px 확인, 백업 복구 검증
6. 개인정보 처리방침·약관 법률 검토, 플랫폼 후기 정책 확인,
   미리보기/운영 배포 주소 확정, 청소 수요 확인

## 확장 지점

- 기능 플래그: `src/lib/features.ts`에 키를 추가하고
  `VITE_FEATURE_<KEY>=on/off`로 켜고 끈다. 기본값은 같은 파일에 있다.
- 번역: `src/lib/i18n.tsx`의 메시지 사전에 키를 추가한다. 새 언어는
  `Locale` 타입과 사전 하나를 더하면 된다. 운영자 입력 콘텐츠는 번역하지 않는다.
- 콘텐츠 미디어: `src/lib/media.ts`의 `ContentMediaType`에 타입을 추가하고
  공개 안내 렌더러에 케이스를 더한다. 현재 사진(직접 업로드·URL)·동영상(URL) 지원.
- 알림 채널: `src/lib/notifications.ts`의 `NotificationChannel`에 채널을
  추가하고 Edge Function 발송기를 붙인다. 현재 이메일, SMS는 타입만 준비됨.
- 오류·감사 로그: 이벤트 타입이 text라 새 타입은 코드 상수와
  (감사 로그는) 체크 제약만 넓히면 된다.
- 설정값: 환경 구분과 기능 플래그는 환경변수로 분리했다. 비밀키는
  `.env`와 Supabase secrets에만 둔다.
