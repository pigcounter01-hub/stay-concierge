# i18n 잔여 목록 (배치6, 2026-12-18)

중앙 사전(`src/lib/i18n.tsx`, ko/en/ja/zh)으로 통합 완료:
AuthPanel, CheckoutPage, GuestExtras, ReservationPage, MfaChallenge,
PasswordInput, PublicGuidePage 오류, 환경 라벨, 인증/퇴실/만족도 검증,
부가서비스 가격·상태, 샘플 부가서비스 표시명.
배치6: 운영자·마스터·설정 화면(OperatorExtras/Requests/Checkout/Settings,
MasterPanel, MfaSettings, DeleteAccount)의 파일별 로컬 사전을 접두사
(opx/opr/opc/ops/mst/mfs/del) 키로 중앙 사전에 통합했다. 동적 키
(상태·분류)는 `src/lib/messageText.ts`로 조회한다.
mfa.ts·master.ts·notifications.ts 오류/검증 문구는 locale 인자를 받고,
api.ts 한국어 오류는 friendlyErrorMessage가 종류별 문구로 바꾼다.
이미 번역된 중앙 사전 문구는 friendlyErrorMessage를 그대로 통과한다.

## 데이터성 문구 정책
- 기본 퇴실 항목: 한국어 저장값이 기준. 기본 항목과 정확히 같을 때만
  표시 언어로 바꾸고(`localizedCheckoutItem`), 운영자가 고친 항목은 원문 유지.
  제출되는 checkedItems 저장값은 바뀌지 않는다.
- 템플릿 안내(`src/lib/templates.ts`): 운영자 검수용 한국어 초안으로 저장된다.
  게스트 표시는 운영자가 입력한 content_translations(en/ja/zh)를 쓰고,
  없으면 한국어 원문이 나간다. 템플릿 자체를 자동 번역해 저장하지 않는다.
- 샘플 부가서비스: 게스트 표시는 번역, 운영자가 눌러 등록 폼에 채울 때는
  한국어 원문이 저장 출발점이 된다.
- 약관·개인정보 본문(`src/lib/legal.ts`): 법률 검토 전 한국어 초안이 기준.
  화면에는 번역된 초안 안내와 "한국어 원문 기준"을 함께 표시한다.
  확정본 번역은 법률 검토 후 별도 작업.
- 데모/샘플 숙소 데이터(`demoGuide.ts` 등): 샘플 콘텐츠라 한국어 원문 유지.

## 코드로 남은 것 (다음 배치 후보)
- 검증 로직 일부(guidePhoto/image/requests/spam/media/properties/checkout)와
  friendlyError의 오류 종류 사전은 파일별 로컬 사전으로 locale을 따르지만
  중앙 사전과 분리돼 있다.
- master.ts의 SUBSCRIPTION_LABELS·AUDIT_ACTION_LABELS,
  notifications.ts의 NOTIFICATION_STATUS_LABELS는 한국어 상수로 남아 있다
  (화면 표시는 중앙 사전 키를 쓰는지 확인 필요).

## 외부 설정이 막고 있는 것
- 이메일 발송(Resend 키·도메인·Edge Function 배포·스케줄)
- 마스터 계정 지정 + MFA 실검증, Supabase 토큰 자동 마이그레이션 연결
- 법률 검토(약관·개인정보 확정본과 번역), 백업 복구 검증
