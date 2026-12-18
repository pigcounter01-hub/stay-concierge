import { describe, expect, it } from 'vitest'
import {
  isAllowedLogPurge,
  logKindTotal,
  logPurgeTargetCount,
  parseLogCounts,
  type LogCounts,
} from './logPurge'

const counts: LogCounts = {
  errorTotal: 100,
  errorOlder30: 40,
  errorOlder90: 10,
  auditTotal: 500,
  auditOlder90: 200,
  auditOlder365: 50,
  notificationSentTotal: 80,
  notificationSentOlder90: 30,
}

describe('로그 정리 허용 범위', () => {
  it('오류 로그는 30일/90일/전체, 감사 로그는 90일/1년만 허용한다', () => {
    expect(isAllowedLogPurge('error', 30)).toBe(true)
    expect(isAllowedLogPurge('error', 90)).toBe(true)
    expect(isAllowedLogPurge('error', 0)).toBe(true)
    expect(isAllowedLogPurge('audit', 90)).toBe(true)
    expect(isAllowedLogPurge('audit', 365)).toBe(true)
    // 감사 로그 전체 삭제와 30일 삭제는 금지
    expect(isAllowedLogPurge('audit', 0)).toBe(false)
    expect(isAllowedLogPurge('audit', 30)).toBe(false)
    expect(isAllowedLogPurge('notification', 90)).toBe(true)
    expect(isAllowedLogPurge('notification', 0)).toBe(false)
  })
})

describe('삭제 예정 건수', () => {
  it('범위별 건수를 돌려주고 금지 범위는 0이다', () => {
    expect(logPurgeTargetCount(counts, 'error', 30)).toBe(40)
    expect(logPurgeTargetCount(counts, 'error', 90)).toBe(10)
    expect(logPurgeTargetCount(counts, 'error', 0)).toBe(100)
    expect(logPurgeTargetCount(counts, 'audit', 90)).toBe(200)
    expect(logPurgeTargetCount(counts, 'audit', 365)).toBe(50)
    expect(logPurgeTargetCount(counts, 'audit', 0)).toBe(0)
    expect(logPurgeTargetCount(counts, 'notification', 90)).toBe(30)
  })

  it('종류별 전체 건수', () => {
    expect(logKindTotal(counts, 'error')).toBe(100)
    expect(logKindTotal(counts, 'audit')).toBe(500)
    expect(logKindTotal(counts, 'notification')).toBe(80)
  })
})

describe('서버 건수 응답 변환', () => {
  it('snake_case를 읽고 누락·이상값은 0으로 본다', () => {
    expect(
      parseLogCounts({
        error_total: 12,
        error_older_30: '5',
        audit_total: -3,
        notification_sent_older_90: 2.9,
      }),
    ).toEqual({
      errorTotal: 12,
      errorOlder30: 5,
      errorOlder90: 0,
      auditTotal: 0,
      auditOlder90: 0,
      auditOlder365: 0,
      notificationSentTotal: 0,
      notificationSentOlder90: 2,
    })
    expect(parseLogCounts(null).errorTotal).toBe(0)
  })
})
