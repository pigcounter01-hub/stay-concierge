/** 알림 채널. SMS 등 새 채널은 여기에 추가하고 Edge Function 발송기를 붙인다. */
export type NotificationChannel = 'email' | 'sms'

export type NotificationStatus = 'pending' | 'sending' | 'sent' | 'failed'

export interface NotificationLog {
  id: string
  requestId: string | null
  checkoutReportId?: string | null
  eventType: string
  channel: NotificationChannel
  status: NotificationStatus
  attempts: number
  errorMessage: string | null
  createdAt: string
  updatedAt: string
}

export const NOTIFICATION_STATUS_LABELS: Record<NotificationStatus, string> = {
  pending: '발송 대기',
  sending: '발송 중',
  sent: '발송 완료',
  failed: '발송 실패',
}

/** 중복 발송 방지 키: 서버 부분 unique(요청/퇴실 신고, event_type, channel)와 같은 규칙 */
export function notificationDedupeKey(input: {
  requestId: string | null
  checkoutReportId?: string | null
  eventType: string
  channel: string
}): string {
  return `${input.requestId}:${input.eventType}:${input.channel}`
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

export function validateNotificationEmail(email: string): string | null {
  const trimmed = email.trim()
  if (!trimmed) return '알림 받을 이메일을 입력해 주세요.'
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmed)) {
    return '이메일 형식이 올바르지 않습니다.'
  }
  return null
}

/** 실패 사유를 운영자가 이해할 문구로 바꾼다. */
export function notificationErrorLabel(errorMessage: string | null): string {
  if (!errorMessage) return ''
  if (errorMessage.startsWith('email_not_configured')) {
    return '이메일 발송 설정이 아직 안 됐어요. 설정 후 재발송해 주세요.'
  }
  if (errorMessage.startsWith('no_recipient')) {
    return '알림 이메일이 설정되지 않았거나 꺼져 있어요.'
  }
  return errorMessage
}
