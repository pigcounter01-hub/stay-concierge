import { getMessages, type Locale } from './i18nCore'
/** 알림 채널. SMS 등 새 채널은 여기에 추가하고 Edge Function 발송기를 붙인다. */
export type NotificationChannel = 'email' | 'sms'

export type NotificationStatus = 'pending' | 'sending' | 'sent' | 'failed'

export interface NotificationLog {
  id: string
  requestId: string | null
  checkoutReportId?: string | null
  serviceRequestId?: string | null
  cleaningJobId?: string | null
  eventType: string
  channel: NotificationChannel
  status: NotificationStatus
  attempts: number
  errorMessage: string | null
  sentAt?: string | null
  createdAt: string
  updatedAt: string
}

export const NOTIFICATION_STATUS_LABELS: Record<NotificationStatus, string> = {
  pending: '발송 대기',
  sending: '발송 중',
  sent: '발송 완료',
  failed: '발송 실패',
}

/**
 * 중복 발송 방지 키: 서버 부분 unique(출처, event_type, channel)와 같은 규칙.
 * 출처는 도움 요청·퇴실 신고·부가서비스 신청·청소 업무 중 하나다.
 * requestId만 쓰면 퇴실·청소 알림이 전부 같은 키가 돼 하나로 합쳐진다.
 */
export function notificationDedupeKey(input: {
  requestId: string | null
  checkoutReportId?: string | null
  serviceRequestId?: string | null
  cleaningJobId?: string | null
  eventType: string
  channel: string
}): string {
  const sourceId =
    input.requestId ??
    input.checkoutReportId ??
    input.serviceRequestId ??
    input.cleaningJobId ??
    'unknown'
  return `${sourceId}:${input.eventType}:${input.channel}`
}

/** 같은 요청·이벤트·채널 알림은 하나로 합친다(최신 상태 우선). */
export function dedupeNotifications(logs: NotificationLog[]): NotificationLog[] {
  const byKey = new Map<string, NotificationLog>()
  for (const log of logs) {
    const key = notificationDedupeKey(log)
    const existing = byKey.get(key)
    if (!existing || log.updatedAt > existing.updatedAt) byKey.set(key, log)
  }
  return [...byKey.values()]
}

/** 재발송은 실패 건만. 대기·발송 중·완료 건은 다시 보내지 않는다. */
export function canRetryNotification(log: Pick<NotificationLog, 'status'>): boolean {
  return log.status === 'failed'
}

export function failedNotifications(logs: NotificationLog[]): NotificationLog[] {
  return dedupeNotifications(logs).filter((log) => log.status === 'failed')
}

export function validateNotificationEmail(email: string, locale: Locale = 'ko'): string | null {
  const trimmed = email.trim()
  if (!trimmed) return getMessages(locale).notifyEmailRequired
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmed)) {
    return getMessages(locale).notifyEmailInvalid
  }
  return null
}

/** 실패 사유를 운영자가 이해할 문구로 바꾼다. */
export function notificationErrorLabel(
  errorMessage: string | null,
  locale: Locale = 'ko',
): string {
  if (!errorMessage) return ''
  if (errorMessage.startsWith('email_not_configured')) {
    return getMessages(locale).notifyErrNotConfigured
  }
  if (errorMessage.startsWith('no_recipient')) {
    return getMessages(locale).notifyErrNoRecipient
  }
  if (errorMessage.startsWith('sms_not_configured')) {
    return getMessages(locale).notifyErrSmsNotConfigured
  }
  if (errorMessage.startsWith('invalid_recipient')) {
    return getMessages(locale).notifyErrInvalidRecipient
  }
  if (errorMessage.startsWith('expired')) {
    return getMessages(locale).notifyErrExpired
  }
  return errorMessage
}

/** 발송 연결 상태. 클라이언트는 제공자 키를 볼 수 없어 기록으로 추정한다. */
export type NotificationDeliveryState =
  /** 최근 발송 성공 기록이 있어 연결된 것으로 본다. */
  | 'connected'
  /** 대기 건이 오래 쌓여 있어 키·스케줄 미설정이 의심된다. */
  | 'stalled'
  /** 실패 건만 있고 성공 기록이 없다. */
  | 'failing'
  /** 판단할 기록이 없다(아직 알림이 없었거나 대기 초기). */
  | 'unknown'

export interface NotificationDeliverySummary {
  state: NotificationDeliveryState
  pendingCount: number
  failedCount: number
  sentCount: number
  lastSentAt: string | null
  oldestPendingAt: string | null
}

/** 이 시간 넘게 pending이면 발송 키·스케줄이 안 붙은 것으로 안내한다. */
export const NOTIFICATION_STALLED_AFTER_MS = 30 * 60 * 1000

/**
 * 운영자 본인 알림 기록으로 발송 연결 상태를 요약한다.
 * 키가 없으면 워커가 claim하지 않아 pending이 쌓이므로, 오래된 pending이
 * 곧 키 미설정 신호다. 최근 성공이 있으면 연결된 것으로 본다.
 */
export function summarizeNotificationDelivery(
  logs: NotificationLog[],
  nowMs: number,
): NotificationDeliverySummary {
  const deduped = dedupeNotifications(logs)
  const pending = deduped.filter(
    (log) => log.status === 'pending' || log.status === 'sending',
  )
  const failed = deduped.filter((log) => log.status === 'failed')
  const sent = deduped.filter((log) => log.status === 'sent')
  const lastSentAt =
    sent
      .map((log) => log.sentAt ?? log.updatedAt)
      .sort()
      .at(-1) ?? null
  const oldestPendingAt =
    pending
      .map((log) => log.createdAt)
      .sort()
      .at(0) ?? null
  const stalled =
    oldestPendingAt !== null &&
    nowMs - Date.parse(oldestPendingAt) > NOTIFICATION_STALLED_AFTER_MS
  const state: NotificationDeliveryState = stalled
    ? 'stalled'
    : lastSentAt
      ? 'connected'
      : failed.length > 0
        ? 'failing'
        : 'unknown'
  return {
    state,
    pendingCount: pending.length,
    failedCount: failed.length,
    sentCount: sent.length,
    lastSentAt,
    oldestPendingAt,
  }
}
