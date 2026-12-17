# Stay Concierge LITE

생활형 숙소(삼삼엠투·에어비앤비) 운영자를 위한 QR 기반 디지털 컨시어지.
숙소 도착부터 생활 안내, 문제 해결, 퇴실·후기까지를 숙소명 단위로 관리합니다.
StayInKo와 저장소·DB·배포를 분리합니다.

기준 문서: `Stay_Concierge_LITE_v1.2.docx` (최종본)
확정 결정 (2026-12-17): 공개 QR 요청 접수(조회는 요청 단위 비공개 확인 링크),
알림은 파일럿 이메일 후 SMS 전환, 무료 안내서 1개 + 유료 숙소당 월 9,900원.

## 현재 상태 (5주차, 퇴실·만족도·후기 안내)

- 운영자 로그인/가입 (Supabase Auth, 환경변수 없으면 로컬 데모 모드)
- 숙소 등록·목록·수정·비활성화·복제를 Supabase에 실제 저장 (본인 숙소만, RLS)
- 한국형 템플릿: 숙소 유형별 안내 초안 자동 생성 (비공개·미검수로 시작)
- 안내 콘텐츠 편집 공통 폼, 검수 완료·공개, 숨기기/해당 없음, 삭제
- 발행 흐름: 검수 확인 후 발행. 미검수 항목은 공개 페이지에 나오지 않음
- 공개 안내 페이지 `/g/:slug`, 가전 상세 `/g/:slug/c/:contentId` (로그인 없음)
- 숙소 QR·가전별 QR 생성, PNG 다운로드·인쇄
- 공개 QR 요청 접수 `/g/:slug/request`: 서버 RPC로만 접수(유형·길이 검증,
  IP 해시 기준 시간당 5건 속도 제한, 중복 제출 방지 키), 토큰은 해시만 저장
- 비공개 확인 링크 `/g/:slug/my-request#토큰`: 본인 요청 상태·운영자 답변 조회
- 사진 첨부 최대 3장(5MB, JPEG/PNG/WebP): 토큰 검증 후 발급된 경로로만
  비공개 버킷 `request-photos`에 업로드, 운영자는 단기 서명 URL로 조회
- 운영자 현황판: 숙소별 미처리 건수, 요청 목록·상세, 상태 변경(접수→처리 중→완료)·답변
- 셀프 해결: 안내 상세에서 해결됨/해결 안 됨 응답, 미해결 시 요청 폼 유형 자동 선택
- 운영자 알림 설정: 받을 이메일·켜기/끄기. 현황판에 미처리 강조,
  알림 발송 실패 표시와 재발송 버튼
- 이메일 알림 Edge Function `supabase/functions/send-notifications/`:
  pending 건을 claim해 발송하고 성공/실패 기록, 중복 발송 방지.
  제공자 키가 없으면 발송하지 않고 실패 사유를 기록한다 (아래 참고)
- 마스터 화면: 운영자 목록(검색·구독 필터) → 아이디 클릭 → 운영자 상세
  (숙소·구독) → 숙소 상세(안내·요청 조회, 읽기 전용 기본).
  수정은 사유 입력 후에만, 열람·수정·구독 변경은 감사 로그 기록
- 마스터 권한: role=master + MFA(aal2) 세션만. 서버 RPC가 강제한다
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
- Supabase 마이그레이션: `20261217000000`~`20261217004000` (적용 완료),
  `20261217005000_week5_checkout_feedback.sql` (**적용 필요**, 아래 순서 참고)

아직 안 된 것: 이메일 실제 발송(제공자 키·Edge Function 배포·스케줄 필요),
실제 계정 라이브 검증, 청소 기능(수요 확인 후 조건부).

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

## 마스터 계정 지정 (수동, UI에서 역할 상승 금지)

가입한 계정을 SQL Editor에서 마스터로 올리고, 그 계정으로 Supabase Auth
MFA(TOTP)를 등록해야 마스터 화면이 열린다.

```sql
update public.profiles set role = 'master'
where id = (select id from auth.users where email = '마스터이메일');
```

## 이메일 알림을 실제로 켜려면

1. Resend 등 이메일 제공자 계정과 발신 도메인 인증, API 키 발급
2. Edge Function 배포: `supabase functions deploy send-notifications`
3. secrets 설정: `RESEND_API_KEY`, `NOTIFICATION_FROM_EMAIL`,
   선택 `APP_URL`, `CRON_SECRET`
4. 스케줄러(cron)로 함수 주기 호출 설정

키가 없으면 함수는 발송하지 않고 실패 사유(`email_not_configured`)를
기록한다. 키를 넣은 뒤 현황판에서 재발송하면 된다.

## 다음 단계 (사용자 승인 필요)

1. **마이그레이션 `20261217005000_week5_checkout_feedback.sql` 적용**
   (퇴실 체크 항목·후기 링크 컬럼, checkout_reports·feedback, RPC,
   알림 로그 퇴실 연결). **배포보다 먼저** 적용한다.
   기존 요청 알림 unique 제약은 그대로 두어 요청 접수가 깨지지 않게 했다.
2. 5주차 PR 병합
3. 적용 후 `supabase/tests/week5_checkout_feedback_test.sql` 실행,
   실제 계정 라이브 검증(퇴실 신고→알림→운영자 확인, 만족도→집계)
4. 이메일 제공자 키 발급·Edge Function 배포·스케줄 설정
   (퇴실 신고 알림도 같은 함수로 발송된다)
5. 플랫폼 후기 정책 확인, 청소 수요 확인 후 착수 여부 결정
