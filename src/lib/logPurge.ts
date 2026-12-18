/**
 * 관리자 로그 정리 규칙.
 * 서버 RPC(master_purge_logs)도 같은 규칙을 강제하므로 화면 규칙은 안내용이다.
 * - 오류 로그: 30일/90일 이전, 전체 삭제 허용
 * - 감사 로그: 90일/1년(365일) 이전만, 전체 삭제 금지
 * - 알림 로그: 발송 완료(sent) 90일 이전만
 * olderThanDays 0은 전체 삭제를 뜻한다(오류 로그만).
 */

export type LogKind = 'error' | 'audit' | 'notification'

export interface LogCounts {
  errorTotal: number
  errorOlder30: number
  errorOlder90: number
  auditTotal: number
  auditOlder90: number
  auditOlder365: number
  notificationSentTotal: number
  notificationSentOlder90: number
}

export const EMPTY_LOG_COUNTS: LogCounts = {
  errorTotal: 0,
  errorOlder30: 0,
  errorOlder90: 0,
  auditTotal: 0,
  auditOlder90: 0,
  auditOlder365: 0,
  notificationSentTotal: 0,
  notificationSentOlder90: 0,
}

export interface LogPurgeOption {
  /** 0이면 전체 삭제 */
  olderThanDays: number
}

export const LOG_PURGE_OPTIONS: Record<LogKind, LogPurgeOption[]> = {
  error: [{ olderThanDays: 30 }, { olderThanDays: 90 }, { olderThanDays: 0 }],
  audit: [{ olderThanDays: 90 }, { olderThanDays: 365 }],
  notification: [{ olderThanDays: 90 }],
}

export function isAllowedLogPurge(kind: LogKind, olderThanDays: number): boolean {
  return LOG_PURGE_OPTIONS[kind].some(
    (option) => option.olderThanDays === olderThanDays,
  )
}

/** 선택한 정리 범위에 해당하는 삭제 예정 건수 */
export function logPurgeTargetCount(
  counts: LogCounts,
  kind: LogKind,
  olderThanDays: number,
): number {
  if (!isAllowedLogPurge(kind, olderThanDays)) return 0
  if (kind === 'error') {
    if (olderThanDays === 0) return counts.errorTotal
    if (olderThanDays === 30) return counts.errorOlder30
    return counts.errorOlder90
  }
  if (kind === 'audit') {
    return olderThanDays === 90 ? counts.auditOlder90 : counts.auditOlder365
  }
  return counts.notificationSentOlder90
}

export function logKindTotal(counts: LogCounts, kind: LogKind): number {
  if (kind === 'error') return counts.errorTotal
  if (kind === 'audit') return counts.auditTotal
  return counts.notificationSentTotal
}

/** 서버 응답(jsonb)을 건수 구조로 바꾼다. 누락·이상값은 0으로 본다. */
export function parseLogCounts(data: unknown): LogCounts {
  const row = (data ?? {}) as Record<string, unknown>
  const num = (key: string) => {
    const value = Number(row[key] ?? 0)
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
  }
  return {
    errorTotal: num('error_total'),
    errorOlder30: num('error_older_30'),
    errorOlder90: num('error_older_90'),
    auditTotal: num('audit_total'),
    auditOlder90: num('audit_older_90'),
    auditOlder365: num('audit_older_365'),
    notificationSentTotal: num('notification_sent_total'),
    notificationSentOlder90: num('notification_sent_older_90'),
  }
}
