// send-notifications Edge Function의 순수 로직 (Deno·네트워크 의존 없음).
// 앱 테스트(vitest)가 이 파일을 직접 import해 검증한다.
// Deno 배포 시에는 index.ts가 상대 경로로 함께 번들한다.

export interface ClaimedNotification {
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

export interface ClaimedScheduledMessage {
  id: string
  reservation_id: string
  template_id: string
  channel: string
  recipient: string | null
  subject: string
  body: string
  send_at: string
  attempts: number
}

export interface EmailContent {
  subject: string
  text: string
  html: string
}

/** 제공자 일시 오류(429·5xx·네트워크) 재시도 횟수. 멱등 키가 같아 중복 발송되지 않는다. */
export const PROVIDER_MAX_ATTEMPTS = 3

/**
 * 예약 메시지가 발송 시각보다 이만큼 오래 지나면 보내지 않는다.
 * 키를 늦게 연결했을 때 체크인 전날 안내가 퇴실 뒤에 도착하는 일을 막는다.
 */
export const SCHEDULED_MAX_AGE_MS = 48 * 60 * 60 * 1000

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

export function isEmailAddress(value: string | null | undefined): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test((value ?? '').trim())
}

/** 운영자 알림 이벤트별 제목·안내 문구. 새 이벤트는 여기에 추가한다. */
const EVENT_META: Record<string, { label: string; headline: string }> = {
  new_request: {
    label: '새 도움 요청',
    headline: '새 도움 요청이 접수됐어요.',
  },
  checkout_report: {
    label: '퇴실 신고',
    headline: '퇴실 신고가 접수됐어요. 운영자 확인이 필요합니다.',
  },
  service_request: {
    label: '부가서비스 신청',
    headline: '부가서비스 신청이 접수됐어요.',
  },
  cleaning_submitted: {
    label: '청소 완료 제출',
    headline: '청소 담당자가 완료를 제출했어요. 확인해 주세요.',
  },
}

export function notificationEmailContent(
  item: ClaimedNotification,
  appUrl: string,
): EmailContent {
  const meta = EVENT_META[item.event_type] ?? {
    label: item.request_type || '새 알림',
    headline: '새 알림이 접수됐어요.',
  }
  const typeSuffix =
    item.request_type && item.request_type !== meta.label
      ? ` (${item.request_type})`
      : ''
  const subject = `[Stay Concierge] ${item.property_name} ${meta.label}${typeSuffix}`
  const link = appUrl ? `${appUrl.replace(/\/$/, '')}/` : ''
  const text = [
    `${item.property_name}에 ${meta.headline}`,
    '',
    `유형: ${item.request_type}`,
    `내용: ${item.request_body}`,
    `접수 시각: ${item.request_created_at}`,
    '',
    link ? `현황판에서 확인하세요: ${link}` : '운영자 현황판에서 확인하세요.',
    '긴급 상황은 이 메일이 아니라 전화로 대응해 주세요.',
  ].join('\n')
  const html = `<p><strong>${escapeHtml(item.property_name)}</strong>에 ${escapeHtml(meta.headline)}</p>
<p>유형: ${escapeHtml(item.request_type)}<br>내용: ${escapeHtml(item.request_body)}<br>접수 시각: ${escapeHtml(item.request_created_at)}</p>
${link ? `<p><a href="${escapeHtml(link)}">현황판에서 확인하기</a></p>` : '<p>운영자 현황판에서 확인하세요.</p>'}
<p>긴급 상황은 이 메일이 아니라 전화로 대응해 주세요.</p>`
  return { subject, text, html }
}

/** 게스트 자동 메시지(체크인 전날 등). 제목이 비면 기본 제목을 쓴다. */
export function scheduledEmailContent(
  message: ClaimedScheduledMessage,
): EmailContent {
  const subject = message.subject.trim() || '[Stay Concierge] 숙소 안내'
  const text = message.body
  const html = message.body
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replaceAll('\n', '<br>')}</p>`)
    .join('\n')
  return { subject, text, html }
}

/** 429·5xx만 재시도한다. 4xx(주소·도메인 오류 등)는 다시 보내도 같으므로 즉시 실패 기록. */
export function isRetryableProviderStatus(status: number): boolean {
  return status === 429 || status >= 500
}

/** 재시도 대기 시간. Retry-After(초)를 존중하되 함수 실행 시간을 넘기지 않게 상한을 둔다. */
export function retryDelayMs(attempt: number, retryAfterHeader: string | null): number {
  const retryAfterSeconds = Number(retryAfterHeader)
  if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
    return Math.min(retryAfterSeconds * 1000, 10_000)
  }
  return Math.min(500 * 2 ** attempt, 5_000)
}

export function isScheduledExpired(
  sendAt: string,
  nowMs: number,
  maxAgeMs: number = SCHEDULED_MAX_AGE_MS,
): boolean {
  const sendAtMs = Date.parse(sendAt)
  if (!Number.isFinite(sendAtMs)) return true
  return nowMs - sendAtMs > maxAgeMs
}
