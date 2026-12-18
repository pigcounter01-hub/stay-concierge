// Stay Concierge LITE 이메일 발송 Edge Function
//
// 한 번 호출하면 두 큐를 모두 처리한다.
// 1. 운영자 알림(notification_logs): 도움 요청·퇴실 신고·부가서비스 신청·
//    청소 완료 제출. claim_pending_notifications로 원자적으로 claim한다.
// 2. 게스트 자동 메시지(scheduled_messages): 체크인 전날 등 예약 메시지.
//    claim_due_messages로 발송 시각이 지난 건만 claim한다.
//
// 중복 발송 방지: DB 부분 unique(출처, event_type, channel) +
// claim 상태 전이(pending→sending, 15분 넘은 sending 재claim) +
// Resend Idempotency-Key(알림/메시지 id). 발송 후 완료 기록이 실패해도
// 재claim 때 같은 멱등 키로 보내 제공자가 중복 발송하지 않는다.
//
// 실패 처리: 제공자 429·5xx·네트워크 오류는 같은 호출 안에서 최대 3회
// 재시도하고, 그래도 안 되면 failed + 사유를 기록한다(현황판에서 재발송).
// 수신처 없음·SMS 채널·너무 오래된 예약 메시지도 사유와 함께 failed로 남긴다.
//
// 키가 없을 때(RESEND_API_KEY·NOTIFICATION_FROM_EMAIL 미설정): claim하지
// 않는다. pending을 failed로 소모하면 키를 넣은 뒤 건마다 수동 재발송해야
// 하기 때문이다. 대신 응답에 configured:false를 남기고, 운영자 설정
// 화면이 오래 대기 중인 건을 보고 키 미설정을 안내한다. 키를 넣으면
// 다음 호출에서 대기 건이 그대로 발송된다(예약 메시지는 48시간 지난 건 제외).
//
// 필요한 환경변수 (Supabase Edge Function secrets):
// - SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (Supabase가 자동 주입)
// - RESEND_API_KEY: 이메일 제공자(Resend) API 키
// - NOTIFICATION_FROM_EMAIL: 발신 주소 (예: Stay Concierge <notify@example.com>)
//   제공자에서 도메인 인증이 필요하다.
// - APP_URL (선택): 현황판 링크에 쓸 앱 주소
// - CRON_SECRET (강력 권장): 설정하면 x-cron-secret 헤더가 일치할 때만
//   실행한다. 없으면 anon 키를 아는 누구나 발송을 촉발할 수 있다.
//
// 호출: 스케줄러(cron)에서 5분 간격 POST 권장. 본문 {"limit": 20} 선택.
// 배포 절차는 docs/email-notifications.md 참고.

import {
  PROVIDER_MAX_ATTEMPTS,
  isEmailAddress,
  isRetryableProviderStatus,
  isScheduledExpired,
  notificationEmailContent,
  retryDelayMs,
  scheduledEmailContent,
  type ClaimedNotification,
  type ClaimedScheduledMessage,
  type EmailContent,
} from './logic.ts'

interface QueueSummary {
  claimed: number
  sent: number
  failed: number
  /** 발송은 했으나 완료 기록 RPC가 실패한 건. sending으로 남아 재claim된다. */
  completeFailed: number
  error?: string
}

function env(name: string): string {
  // Deno 런타임 전용. 타입체크 대상(src)이 아니라 배포 시 Deno가 해석한다.
  return (globalThis as { Deno?: { env: { get: (n: string) => string | undefined } } })
    .Deno?.env.get(name) ?? ''
}

async function rpc<T>(
  supabaseUrl: string,
  serviceRoleKey: string,
  name: string,
  body: Record<string, unknown>,
): Promise<T> {
  const res = await fetch(`${supabaseUrl}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) {
    throw new Error(`RPC ${name} 실패 (${res.status}): ${(await res.text()).slice(0, 500)}`)
  }
  return (await res.json()) as T
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Resend 발송. 일시 오류만 재시도하고, 같은 멱등 키를 써 중복 발송을 막는다. */
async function sendEmail(
  apiKey: string,
  from: string,
  to: string,
  content: EmailContent,
  idempotencyKey: string,
): Promise<string> {
  let lastError: Error = new Error('이메일 제공자 오류')
  for (let attempt = 0; attempt < PROVIDER_MAX_ATTEMPTS; attempt += 1) {
    let res: Response
    try {
      res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({ from, to: [to], ...content }),
        signal: AbortSignal.timeout(15_000),
      })
    } catch (e) {
      lastError = new Error(
        `이메일 제공자 연결 실패: ${e instanceof Error ? e.message : '알 수 없는 오류'}`,
      )
      if (attempt < PROVIDER_MAX_ATTEMPTS - 1) await sleep(retryDelayMs(attempt, null))
      continue
    }
    if (res.ok) {
      const data = (await res.json()) as { id?: string }
      return data.id ?? ''
    }
    lastError = new Error(
      `이메일 제공자 오류 (${res.status}): ${(await res.text()).slice(0, 500)}`,
    )
    if (!isRetryableProviderStatus(res.status)) break
    if (attempt < PROVIDER_MAX_ATTEMPTS - 1) {
      await sleep(retryDelayMs(attempt, res.headers.get('retry-after')))
    }
  }
  throw lastError
}

async function processNotifications(
  supabaseUrl: string,
  serviceRoleKey: string,
  apiKey: string,
  from: string,
  appUrl: string,
  limit: number,
): Promise<QueueSummary> {
  const summary: QueueSummary = { claimed: 0, sent: 0, failed: 0, completeFailed: 0 }
  const claimed = await rpc<ClaimedNotification[]>(
    supabaseUrl,
    serviceRoleKey,
    'claim_pending_notifications',
    { p_limit: limit },
  )
  summary.claimed = claimed.length
  for (const item of claimed) {
    let success = false
    let providerId: string | null = null
    let errorMessage: string | null = null
    try {
      if (!isEmailAddress(item.recipient)) {
        throw new Error('no_recipient: 운영자 알림 이메일이 설정되지 않았거나 꺼져 있습니다.')
      }
      providerId = await sendEmail(
        apiKey,
        from,
        item.recipient as string,
        notificationEmailContent(item, appUrl),
        `stay-concierge-notification-${item.notification_id}`,
      )
      success = true
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : '알 수 없는 발송 오류'
    }
    try {
      await rpc<boolean>(supabaseUrl, serviceRoleKey, 'complete_notification', {
        p_notification_id: item.notification_id,
        p_success: success,
        p_provider_id: providerId,
        p_error_message: errorMessage,
      })
      if (success) summary.sent += 1
      else summary.failed += 1
    } catch (e) {
      // 완료 기록 실패 시 sending으로 남아 15분 뒤 재claim되고,
      // 같은 멱등 키라 제공자가 중복 발송하지 않는다. 나머지 건은 계속 처리한다.
      summary.completeFailed += 1
      console.error('complete_notification 실패', item.notification_id, e)
    }
  }
  return summary
}

async function processScheduledMessages(
  supabaseUrl: string,
  serviceRoleKey: string,
  apiKey: string,
  from: string,
  limit: number,
): Promise<QueueSummary> {
  const summary: QueueSummary = { claimed: 0, sent: 0, failed: 0, completeFailed: 0 }
  const claimed = await rpc<ClaimedScheduledMessage[]>(
    supabaseUrl,
    serviceRoleKey,
    'claim_due_messages',
    { p_limit: limit },
  )
  summary.claimed = claimed.length
  for (const message of claimed) {
    let success = false
    let errorMessage: string | null = null
    try {
      if (message.channel !== 'email') {
        throw new Error('sms_not_configured: SMS 발송은 아직 연결되지 않았습니다.')
      }
      if (!isEmailAddress(message.recipient)) {
        throw new Error('invalid_recipient: 게스트 이메일 수신처가 올바르지 않습니다.')
      }
      if (isScheduledExpired(message.send_at, Date.now())) {
        throw new Error('expired: 발송 시각이 48시간 넘게 지나 보내지 않았습니다.')
      }
      await sendEmail(
        apiKey,
        from,
        message.recipient as string,
        scheduledEmailContent(message),
        `stay-concierge-scheduled-${message.id}`,
      )
      success = true
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : '알 수 없는 발송 오류'
    }
    try {
      await rpc<boolean>(supabaseUrl, serviceRoleKey, 'complete_scheduled_message', {
        p_id: message.id,
        p_ok: success,
        p_error: errorMessage,
      })
      if (success) summary.sent += 1
      else summary.failed += 1
    } catch (e) {
      summary.completeFailed += 1
      console.error('complete_scheduled_message 실패', message.id, e)
    }
  }
  return summary
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'method_not_allowed' }, 405)
  }
  const cronSecret = env('CRON_SECRET')
  if (cronSecret && req.headers.get('x-cron-secret') !== cronSecret) {
    return jsonResponse({ error: 'unauthorized' }, 401)
  }

  const supabaseUrl = env('SUPABASE_URL')
  const serviceRoleKey = env('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'supabase_not_configured' }, 500)
  }

  const apiKey = env('RESEND_API_KEY')
  const from = env('NOTIFICATION_FROM_EMAIL')
  if (!apiKey || !from) {
    // claim하지 않고 대기 건을 그대로 둔다. 키를 넣으면 다음 호출에서 발송된다.
    console.error('email_not_configured: RESEND_API_KEY 또는 NOTIFICATION_FROM_EMAIL이 없습니다.')
    return jsonResponse({
      configured: false,
      reason: 'email_not_configured',
      notifications: { claimed: 0, sent: 0, failed: 0, completeFailed: 0 },
      scheduled: { claimed: 0, sent: 0, failed: 0, completeFailed: 0 },
    })
  }

  let limit = 20
  try {
    const body = (await req.json()) as { limit?: unknown }
    if (typeof body?.limit === 'number' && Number.isFinite(body.limit)) {
      limit = Math.min(Math.max(Math.trunc(body.limit), 1), 100)
    }
  } catch {
    // 본문 없는 cron 호출도 허용한다.
  }

  // 한 큐의 claim 실패가 다른 큐를 막지 않게 따로 처리한다.
  const runQueue = async (
    run: () => Promise<QueueSummary>,
  ): Promise<QueueSummary> => {
    try {
      return await run()
    } catch (e) {
      const message = e instanceof Error ? e.message : '알 수 없는 오류'
      console.error('발송 큐 처리 실패', message)
      return { claimed: 0, sent: 0, failed: 0, completeFailed: 0, error: message }
    }
  }
  const notifications = await runQueue(() =>
    processNotifications(supabaseUrl, serviceRoleKey, apiKey, from, env('APP_URL'), limit),
  )
  const scheduled = await runQueue(() =>
    processScheduledMessages(supabaseUrl, serviceRoleKey, apiKey, from, limit),
  )

  const bothFailed = Boolean(notifications.error && scheduled.error)
  return jsonResponse(
    { configured: true, notifications, scheduled },
    bothFailed ? 500 : 200,
  )
}

// Deno.serve는 Supabase Edge Function 런타임이 제공한다.
;(globalThis as { Deno?: { serve: (h: (req: Request) => Promise<Response>) => void } })
  .Deno?.serve(handler)
