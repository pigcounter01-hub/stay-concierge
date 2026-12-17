// Stay Concierge LITE 이메일 알림 발송 Edge Function (4주차)
//
// 동작: notification_logs의 pending 건을 claim RPC로 원자적으로 가져와
// 운영자 설정 이메일로 발송하고 성공/실패를 기록한다.
// 중복 발송 방지는 unique(요청/퇴실 신고, event_type, channel) + claim 상태 전이와
// Resend Idempotency-Key(알림 id)로 이중 방어한다.
//
// 필요한 환경변수 (Supabase Edge Function secrets):
// - SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (Supabase가 자동 주입)
// - RESEND_API_KEY: 이메일 제공자(Resend) API 키. 없으면 발송하지 않고
//   실패 사유(email_not_configured)를 기록한다. 키를 넣은 뒤 현황판에서 재발송.
// - NOTIFICATION_FROM_EMAIL: 발신 주소 (예: Stay Concierge <notify@example.com>)
//   제공자에서 도메인 인증이 필요하다.
// - APP_URL (선택): 현황판 링크에 쓸 앱 주소
// - CRON_SECRET (선택): 설정하면 x-cron-secret 헤더가 일치할 때만 실행한다.
//
// 호출: 스케줄러(cron)에서 주기 호출하거나 수동 POST. 실제 배포·스케줄 설정은
// 사용자 승인 후 별도 단계에서 한다.

interface ClaimedNotification {
  notification_id: string
  request_id: string | null
  checkout_report_id: string | null
  event_type: string
  recipient: string | null
  property_name: string
  property_slug: string
  request_type: string
  request_body: string
  request_created_at: string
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
  })
  if (!res.ok) {
    throw new Error(`RPC ${name} 실패 (${res.status}): ${await res.text()}`)
  }
  return (await res.json()) as T
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

async function sendEmail(
  apiKey: string,
  from: string,
  item: ClaimedNotification,
  appUrl: string,
): Promise<string> {
  const isCheckout = item.event_type === 'checkout_report'
  const subject = isCheckout
    ? `[Stay Concierge] ${item.property_name} 퇴실 신고가 접수됐어요`
    : `[Stay Concierge] ${item.property_name} 새 도움 요청 (${item.request_type})`
  const link = appUrl ? `${appUrl.replace(/\/$/, '')}/` : ''
  const text = [
    isCheckout
      ? `${item.property_name}에 퇴실 신고가 접수됐어요. 운영자 확인이 필요합니다.`
      : `${item.property_name}에 새 도움 요청이 접수됐어요.`,
    '',
    `유형: ${item.request_type}`,
    `내용: ${item.request_body}`,
    `접수 시각: ${item.request_created_at}`,
    '',
    link ? `현황판에서 확인하세요: ${link}` : '운영자 현황판에서 확인하세요.',
    '긴급 상황은 이 메일이 아니라 전화로 대응해 주세요.',
  ].join('\n')
  const html = `<p><strong>${escapeHtml(item.property_name)}</strong>에 ${isCheckout ? '퇴실 신고가 접수됐어요. 운영자 확인이 필요합니다.' : '새 도움 요청이 접수됐어요.'}</p>
<p>유형: ${escapeHtml(item.request_type)}<br>내용: ${escapeHtml(item.request_body)}<br>접수 시각: ${escapeHtml(item.request_created_at)}</p>
${link ? `<p><a href="${escapeHtml(link)}">현황판에서 확인하기</a></p>` : '<p>운영자 현황판에서 확인하세요.</p>'}
<p>긴급 상황은 이 메일이 아니라 전화로 대응해 주세요.</p>`

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      // 같은 알림 건을 다시 보내도 제공자가 중복 발송하지 않게 한다.
      'Idempotency-Key': `stay-concierge-notification-${item.notification_id}`,
    },
    body: JSON.stringify({ from, to: [item.recipient], subject, text, html }),
  })
  if (!res.ok) {
    throw new Error(`이메일 제공자 오류 (${res.status}): ${await res.text()}`)
  }
  const data = (await res.json()) as { id?: string }
  return data.id ?? ''
}

async function handler(req: Request): Promise<Response> {
  const cronSecret = env('CRON_SECRET')
  if (cronSecret && req.headers.get('x-cron-secret') !== cronSecret) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const supabaseUrl = env('SUPABASE_URL')
  const serviceRoleKey = env('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'supabase_not_configured' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const apiKey = env('RESEND_API_KEY')
  const from = env('NOTIFICATION_FROM_EMAIL')
  const appUrl = env('APP_URL')

  const claimed = await rpc<ClaimedNotification[]>(
    supabaseUrl,
    serviceRoleKey,
    'claim_pending_notifications',
    { p_limit: 20 },
  )

  let sent = 0
  let failed = 0
  for (const item of claimed) {
    let success = false
    let providerId: string | null = null
    let errorMessage: string | null = null
    try {
      if (!apiKey || !from) {
        // 키가 없으면 발송하지 않고 실패 사유를 남긴다. 키 설정 후 재발송 가능.
        throw new Error('email_not_configured: RESEND_API_KEY 또는 NOTIFICATION_FROM_EMAIL이 없습니다.')
      }
      if (!item.recipient) {
        throw new Error('no_recipient: 운영자 알림 이메일이 설정되지 않았거나 꺼져 있습니다.')
      }
      providerId = await sendEmail(apiKey, from, item, appUrl)
      success = true
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : '알 수 없는 발송 오류'
    }
    await rpc<boolean>(supabaseUrl, serviceRoleKey, 'complete_notification', {
      p_notification_id: item.notification_id,
      p_success: success,
      p_provider_id: providerId,
      p_error_message: errorMessage,
    })
    if (success) sent += 1
    else failed += 1
  }

  return new Response(
    JSON.stringify({ claimed: claimed.length, sent, failed }),
    { headers: { 'Content-Type': 'application/json' } },
  )
}

// Deno.serve는 Supabase Edge Function 런타임이 제공한다.
;(globalThis as { Deno?: { serve: (h: (req: Request) => Promise<Response>) => void } })
  .Deno?.serve(handler)
