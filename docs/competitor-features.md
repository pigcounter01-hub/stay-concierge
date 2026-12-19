# 경쟁사 기능: 구현 범위와 외부 연동 지점

- 작성일: 2026-12-17
- 관련 마이그레이션: `supabase/migrations/20261217011000_competitor_features.sql`
- 관련 순수 로직: `src/lib/competitor.ts` (테스트 `src/lib/competitor.test.ts`)
- 검증: `supabase/tests/competitor_features_test.sql` (개발 DB 전용, 전체 롤백)

이 문서는 무엇이 이미 DB·로직으로 준비됐고, 무엇이 외부 서비스 가입·키 발급·
비용 결정을 거쳐야 붙는지를 나눠 적는다. 아래 외부 연동은 **아직 가입·결제·
키 발급을 하지 않은 상태**이며, 각 항목의 "먼저 할 간단한 방법"부터 쓰는 것이
기본 순서다.

## 1. 이번에 준비된 것 (외부 연동 없이 동작)

| 기능 | DB | 동작 |
| --- | --- | --- |
| 와이파이 QR | `properties.wifi_ssid/wifi_password/wifi_security` | 공개 안내에 표시(anon 컬럼 조회 허용). QR 페이로드는 `wifiQrPayload()` |
| 비공개 출입 정보 | `properties.access_guide/door_code` | anon 조회 권한 없음. 예약 토큰 RPC가 공개 구간 안에서만 반환 |
| 주변 장소 | `local_places` | 발행·활성·미정지 숙소의 `is_visible` 행만 anon 조회. 지도 링크는 키 없는 검색 URL(`mapLinks()`) |
| 예약 비공개 링크 | `reservations` + `create_reservation`/`revoke_reservation`/`get_reservation_guide` | 토큰 해시만 저장, 원문 1회 반환. 공개 구간은 체크인 24시간 전 ~ 체크아웃 6시간 후, 구간 밖은 상태(`before`/`after`/`revoked`/`invalid`)만 반환 |
| 부가서비스 | `service_items`/`service_requests` + 신청·조회·승인 RPC | 신청 시 `notification_logs`에 `service_request` 이메일 알림 pending 기록(기존 알림 흐름 재사용). 결제는 `payment_guide` 안내까지만 |
| 예약 메시지 | `message_templates`/`scheduled_messages` + `claim_due_messages`/`complete_scheduled_message` | 예약 생성 시 활성 템플릿으로 발송 큐 자동 생성. 숙소 전용 템플릿이 같은 트리거·채널의 기본 템플릿보다 우선. `{{guest_label}}`, `{{property_name}}` 치환 |
| 콘텐츠 다국어 | `content_translations` (en/ja/zh) | 공개+검수 콘텐츠 번역만 anon 조회. 번역 없으면 원문 표시(`localizedContent()`) |
| 안내 검색 | (클라이언트) | `searchContents()` 원문·번역 제목, 카테고리, 원문·번역 본문 부분일치 점수 검색 |

발송 시각 기준(`scheduledSendAt()`와 서버가 동일):

- `checkin_minus_1d`: 체크인 24시간 전
- `checkin_day`: 체크인 시각
- `checkout_minus_1d`: 체크아웃 24시간 전
- `checkout_day`: 체크아웃 시각

수신처 규칙: `guest_label`이 이메일 형식이고 채널이 `email`일 때만
`recipient`를 채운다. 그 외(SMS 포함)는 `recipient=null`로 `pending`을
유지하며 claim 대상에서 제외된다. 즉 지금은 이메일 주소가 곧 게스트 표시인
예약만 자동 발송 후보가 된다.

보안 메모:

- 예약 토큰·도어 코드는 `scheduled_messages` 본문에 넣지 않는다. 템플릿에
  운영자가 직접 도어 코드를 적으면 발송 본문에 그대로 남으므로, 출입 정보는
  예약 비공개 링크로만 안내하는 것이 원칙이다.
- `get_reservation_guide`는 같은 slug+IP 해시의 실패 시도가 시간당 30회를
  넘으면 토큰 확인 없이 `invalid`를 돌려준다. 시도 로그
  (`reservation_guide_attempts`)는 주기적으로 오래된 행을 지우는 정리 작업이
  후속으로 필요하다(예: 30일 지난 행 삭제 cron).
- 정지된 운영자의 숙소는 공개 조회·부가서비스 신청·예약 안내·메시지 claim에서
  모두 제외된다.

## 2. 외부 연동 지점

### 2.1 예약 메시지 발송 워커 (이메일 먼저)

- 붙일 곳: Supabase Edge Function(cron 또는 외부 스케줄러 호출)이
  service role로 `claim_due_messages(limit)`를 호출해 건별로 발송하고
  `complete_scheduled_message(id, ok, error)`로 결과를 기록한다.
- 필요한 키·설정: 기존 알림과 같은 Resend 키(`RESEND_API_KEY`,
  `NOTIFICATION_FROM_EMAIL`)를 재사용할 수 있다. Edge Function secrets에만
  두고 프론트엔드·저장소에 넣지 않는다. cron 호출 보호용 `CRON_SECRET`도
  기존 방식을 따른다.
- 비용 주의: 이메일은 건당 과금/월 한도가 있는 서비스가 대부분이다.
  발송량이 늘기 전에 무료 한도와 초과 단가를 확인하고, 실패 재시도가
  무한히 돌지 않도록 `attempts` 상한 정책을 정한다(현재 claim은 실패 건을
  다시 claim하지 않으므로 재발송은 별도 결정이 필요하다).
- 먼저 할 간단한 방법: 새 워커를 만들기 전에 기존 `send-notifications`
  Edge Function에 예약 메시지 claim 단계를 얹는 쪽이 싸고 단순하다.

### 2.2 SMS·알림톡 발송

- 붙일 곳: 위 발송 워커에서 `channel='sms'` 건을 SMS 사업자 API로 보낸다.
  지금은 수신처가 채워지지 않으므로, 먼저 예약에 전화번호를 받는 입력
  (게스트 연락처 컬럼 또는 예약 생성 인자)이 필요하다.
- 필요한 키·설정: SMS 사업자 API 키·시크릿, 사전 등록한 발신번호.
  카카오 알림톡을 쓰려면 비즈니스 채널과 템플릿 사전 승인이 추가로 필요하다.
- 비용 주의: SMS는 건당 과금이 기본이고 장문(LMS)·국제 발송은 단가가
  다르다. 외국인 게스트 국제번호 발송 가능 여부와 단가를 가입 전에 확인할 것.
  광고성 문구는 수신 동의·표시 의무가 있어 예약 안내(정보성)와 섞지 않는다.
- 먼저 할 간단한 방법: 이메일 발송으로 수요를 확인한 뒤 SMS를 붙인다.
  파일럿 단계에서는 운영자가 직접 메신저로 보내는 수동 발송도 충분하다.

### 2.3 결제 PG (부가서비스 온라인 결제)

- 붙일 곳: `service_requests` 승인 흐름 앞뒤. 신청 → 결제창(PG) →
  웹훅으로 결제 확정 → 신청 상태 반영이 일반적인 순서다. 결제 상태·거래
  번호·환불 이력을 담을 컬럼/테이블이 새로 필요하고, 금액은 클라이언트가
  보낸 값이 아니라 `service_items.price_krw` 서버 값으로 검증해야 한다.
- 필요한 키·설정: PG 가맹 계약(사업자 정보), 클라이언트 키와 서버 시크릿 키,
  웹훅 서명 검증 키. 시크릿은 Edge Function secrets에만 둔다.
- 비용 주의: 결제 수수료(거래액 비율), 가입비·연회비, 정산 주기를 계약 전에
  비교할 것. 취소·환불 정책과 숙소 운영자가 직접 정산받는 구조인지,
  플랫폼이 받는 구조인지에 따라 법적 검토 범위가 달라진다.
- 먼저 할 간단한 방법: 지금처럼 `payment_guide`로 계좌이체·현장 결제를
  안내하고 승인만 시스템에서 관리한다. 신청 건수가 쌓이면 PG를 붙인다.

### 2.4 자동 번역 API

- 현재 연동 지점: 기능 플래그 `autoTranslation`은 기본 꺼짐이고, 안내 폼의
  자동 번역 버튼은 비활성이다. Edge Function `ai-assist`는 서버 키 등록 여부만
  boolean으로 알려주며, 키가 없으면 `translate` 요청을 503으로 막는다.
  자세한 순서: [ai-integration.md](ai-integration.md)
- 붙일 곳: 운영자가 번역을 요청하면 Edge Function이 번역 API를 호출해
  운영자 확인용 초안을 돌려준다. 확인 후 저장하면 `content_translations`에 들어가고
  공개 조회는 지금 구조 그대로다.
- 필요한 키·설정: `AI_TRANSLATION_API_KEY`(Supabase Edge Function secrets 전용),
  대상 언어(en/ja/zh) 설정. 클라이언트 키 입력란은 만들지 않는다.
  원문이 바뀌면 번역이 낡으므로, 원문 수정 시 번역 무효화/재번역 표시가
  함께 필요하다.
- 비용 주의: 글자 수 기준 과금이 일반적이다. 같은 콘텐츠를 반복 번역하지
  않도록 저장된 번역을 재사용하고, 운영자별 월 사용량 상한을 둔다.
  자동 번역 결과는 검수 전 공개하지 않는 흐름(운영자 확인 후 저장)이 안전하다.
- 먼저 할 간단한 방법: 운영자가 직접 입력한 번역만으로 시작한다(현재 구조).
  번역 입력이 병목이 되면 그때 API를 붙인다.

### 2.5 AI 챗봇 (안내 질의응답)

- 현재 연동 지점: 기능 플래그 `aiChatbot`은 기본 꺼짐이고, 게스트 안내 검색의
  AI 묻기 버튼은 비활성이다. Edge Function `ai-assist`는 서버 키 등록 여부만
  boolean으로 알려주며, 키가 없으면 `chat` 요청을 503으로 막는다.
  자세한 순서: [ai-integration.md](ai-integration.md)
- 붙일 곳: 공개 안내 화면의 질문 입력 → Edge Function → LLM API.
  답변 근거는 공개+검수 콘텐츠와 주변 장소·부가서비스 항목으로 제한한다.
- 필요한 키·설정: `AI_CHATBOT_API_KEY`(Supabase Edge Function secrets 전용),
  모델 선택, 응답 길이·호출 횟수 제한. 클라이언트 키 입력란은 만들지 않는다.
- 비용 주의: 토큰 단위 과금이라 질문 수가 곧 비용이다. 숙소·IP 기준 호출
  제한과 캐시(같은 질문 재사용), 월 예산 상한·알림을 먼저 정할 것.
- 보안 주의: `access_guide`·`door_code`·예약 정보는 챗봇의 근거 자료와
  프롬프트에 절대 넣지 않는다. 챗봇이 비공개 정보를 추측해 답하는 사고를
  막기 위해, 근거에 없으면 운영자 문의로 넘기는 응답을 기본으로 한다.
- 먼저 할 간단한 방법: 원문·번역 제목·본문을 함께 보는 `searchContents()`
  키워드 검색으로 시작한다(현재 준비됨). 검색으로 해결이 안 되는 질문이 쌓이면
  챗봇을 검토한다.

### 2.6 PMS·채널 매니저 연동 (예약 자동 동기화)

- 붙일 곳: 외부 예약 시스템에서 체크인/체크아웃 일정을 받아 `reservations`를
  자동 생성·폐기한다. 중복 생성 방지용 외부 예약 ID 컬럼이 필요하다.
- 필요한 키·설정: 연동 대상 API 키 또는 iCal 피드 URL, 동기화 주기,
  취소·변경 반영 규칙.
- 비용 주의: 채널 매니저는 숙소당 월 과금이 일반적이다. 연동 개발보다
  운영자당 비용이 먼저 결정 사항이다.
- 먼저 할 간단한 방법: iCal 가져오기(읽기 전용, 키 불필요)부터 검토하고,
  양방향 API 연동은 수요가 확인된 뒤에 한다. 그전까지는 운영자가 예약
  링크를 수동으로 만든다(현재 구조).

### 2.7 지도

- 현재는 키 없는 검색 링크(카카오·네이버·구글)만 쓴다. 지도 임베드나
  좌표 변환이 필요해지면 각 지도 API 키와 무료 호출 한도를 확인한 뒤 붙인다.

## 3. 적용 순서

1. 개발 Supabase 프로젝트에 `20261217011000_competitor_features.sql` 적용.
2. 개발 DB에서 `supabase/tests/run_all.sql` 실행(9번 파일이 이 기능 검증).
   운영 DB에서는 실행하지 않는다.
3. 실제 계정으로 흐름 확인: 숙소 와이파이·출입 정보 입력 → 주변 장소·
   부가서비스·템플릿·번역 입력 → 예약 생성·링크 구간 안팎 확인 →
   부가서비스 신청·승인 확인.
4. 사용자 승인 후 운영 프로젝트에 같은 마이그레이션을 적용하고, 그 뒤 앱을
   배포한다(새 앱이 새 스키마를 전제하므로 마이그레이션이 먼저다).
5. 예약 메시지 자동 발송은 발송 워커(2.1)를 배포한 뒤부터 동작한다.
   워커가 없으면 `scheduled_messages`는 `pending`으로 쌓이기만 한다.
   SMS·PG·자동 번역·챗봇·PMS는 각각 가입·키·비용 결정 후 별도 작업으로 붙인다.

되돌리기: 이 마이그레이션은 컬럼·테이블·함수 추가와
`notification_logs` 출처 확장, claim/retry 함수 교체로 이뤄져 있다.
문제가 생기면 앱 배포를 먼저 되돌리고, DB는 새 마이그레이션으로 고치는
것이 기본이다(이미 적용된 파일 수정 금지). `claim_pending_notifications`
반환 컬럼은 바꾸지 않았으므로 기존 알림 Edge Function은 그대로 동작한다.
