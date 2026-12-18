# 이메일 알림·자동 메시지 배포 절차

발송 워커는 Supabase Edge Function `send-notifications` 하나다. 한 번 호출하면
두 큐를 모두 처리한다.

| 큐 | 대상 | claim RPC | 완료 RPC |
| --- | --- | --- | --- |
| 운영자 알림 `notification_logs` | 도움 요청, 퇴실 신고, 부가서비스 신청, 청소 완료 제출 | `claim_pending_notifications` | `complete_notification` |
| 게스트 자동 메시지 `scheduled_messages` | 체크인 전날·당일, 체크아웃 전날·당일 템플릿 | `claim_due_messages` | `complete_scheduled_message` |

청소 완료 제출 알림은 마이그레이션 `20261219000000_cleaning_notification.sql`
적용 후부터 쌓인다. 그 전에도 나머지 세 종류와 자동 메시지는 동작한다.

## 동작 원칙

- 중복 발송 방지: DB 부분 unique(출처, event_type, channel) + claim 상태 전이
  (pending→sending, 15분 넘은 sending 재claim) + Resend `Idempotency-Key`
  (알림/메시지 id). 발송 후 완료 기록이 실패해도 재claim 때 같은 멱등 키로
  보내 제공자가 중복 발송하지 않는다.
- 실패: 제공자 429·5xx·네트워크 오류는 같은 호출에서 최대 3회 재시도
  (Retry-After 존중, 상한 10초). 그래도 안 되면 `failed` + 사유 기록.
  운영자 알림은 현황판에서 재발송할 수 있다.
- 수신처 없음(운영자 이메일 미설정·꺼짐), SMS 채널(SMS 미연결), 잘못된
  게스트 이메일, 발송 시각이 48시간 넘게 지난 자동 메시지는 사유와 함께
  `failed`로 남긴다. 오래된 자동 메시지를 늦게 보내는 것보다 낫기 때문이다.
- **키가 없을 때**: claim하지 않고 대기 건을 그대로 둔다. 응답은
  `{"configured": false, "reason": "email_not_configured", ...}`다.
  pending을 failed로 소모하면 키를 넣은 뒤 건마다 수동 재발송해야 하므로,
  대기 상태로 두어 키 연결 후 다음 호출에서 자동 발송되게 했다.
  운영자 알림 설정 화면은 30분 넘게 대기 중인 건이 있으면 키·스케줄
  미연결로 안내한다.
- 게스트 자동 메시지는 수신처(예약 게스트 표시가 이메일 형식일 때만 채워짐)가
  없으면 claim 대상에서 제외되고 pending으로 남는다. SMS 템플릿은 claim 후
  `sms_not_configured` 실패로 기록된다.

## 실제 발송을 켜는 순서 (사용자 계정 작업 포함)

돈이 드는 단계는 Resend 유료 전환뿐이다. 무료 한도(월 3,000건, 일 100건
수준, 가입 시점 정책 확인 필요) 안에서는 무료로 시작할 수 있지만,
**도메인 인증 전에는 가입 이메일 본인에게만** 보낼 수 있어 실제 운영자·
게스트 발송에는 발신 도메인이 필요하다.

1. Resend 가입 → API 키 발급. (사용자 직접)
2. 발신 도메인 인증: Resend에 도메인 추가 → 안내되는 DNS 레코드
   (SPF/DKIM, 필요 시 DMARC)를 도메인 DNS에 등록 → 인증 완료 확인.
   (사용자 직접, 도메인 소유 필요)
3. Supabase 프로젝트 `stay-concierge`에 Edge Function 배포:
   ```bash
   supabase functions deploy send-notifications --project-ref <stay-concierge 프로젝트 ref>
   ```
   Supabase 대시보드 Edge Functions 화면에서 `index.ts`와 `logic.ts`를
   올려 배포해도 된다. 두 파일이 같은 폴더에 있어야 한다.
4. secrets 설정 (Supabase 대시보드 Edge Functions → Secrets, 또는 CLI):
   ```bash
   supabase secrets set \
     RESEND_API_KEY=<Resend API 키> \
     NOTIFICATION_FROM_EMAIL="Stay Concierge <notify@인증한도메인>" \
     APP_URL="https://pigcounter01-hub.github.io/stay-concierge" \
     CRON_SECRET=<임의의 긴 문자열>
   ```
   `SUPABASE_URL`·`SUPABASE_SERVICE_ROLE_KEY`는 자동 주입되므로 넣지 않는다.
   `CRON_SECRET`을 빼면 anon 키를 아는 누구나 발송을 촉발할 수 있으니 꼭 넣는다.
5. 스케줄러 등록: 5분 간격으로 함수를 POST 호출한다. Supabase Cron
   (pg_cron + pg_net) 예시 — `<...>`는 실제 값으로 바꾼다.
   ```sql
   select cron.schedule(
     'send-notifications-5min',
     '*/5 * * * *',
     $$
     select net.http_post(
       url := 'https://<프로젝트 ref>.supabase.co/functions/v1/send-notifications',
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'Authorization', 'Bearer <anon 또는 service role 키>',
         'x-cron-secret', '<CRON_SECRET과 같은 값>'
       ),
       body := '{"limit": 20}'::jsonb
     );
     $$
   );
   ```
   pg_cron·pg_net 확장이 꺼져 있으면 대시보드 Database → Extensions에서 켠다.
   외부 cron 서비스로 같은 POST를 보내도 된다.
6. 검증: 운영자 알림 이메일을 설정한 계정으로 도움 요청을 접수하고,
   5분 안에 메일 수신 + 설정 화면 "발송 연결 상태"가 연결됨으로 바뀌는지,
   예약 자동 메시지(체크인 전날)가 게스트 이메일로 가는지 확인한다.
   실패하면 `notification_logs.error_message`와 함수 로그를 본다.

## 키 없이 배포만 해 둔 상태

앱(GitHub Pages)과 Edge Function은 키 없이 배포해도 안전하다. 워커는
`configured: false`로 응답하며 아무것도 claim·발송하지 않고, 알림은
pending으로 쌓이며 설정 화면이 미연결을 안내한다. 키·도메인·cron을
연결하면 쌓인 운영자 알림은 다음 호출에서 발송되고, 자동 메시지는
발송 시각 48시간 이내 건만 발송된다.

## 남은 외부 작업

- Resend 가입·API 키·발신 도메인 인증 (사용자)
- Edge Function 배포 + secrets + cron 등록 (배포 권한 필요)
- 실제 메일 수신 검증 (운영자·게스트 각 1건)
- 청소 알림 마이그레이션 `20261219000000` 운영 적용
