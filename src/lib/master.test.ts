import { describe, expect, it } from 'vitest'
import {
  canChangeSubscription,
  filterOperators,
  masterAccess,
  validateReason,
  validateSubscription,
  type OperatorSummary,
} from './master'
import {
  canRetryNotification,
  dedupeNotifications,
  failedNotifications,
  notificationDedupeKey,
  notificationErrorLabel,
  validateNotificationEmail,
  type NotificationLog,
} from './notifications'

describe('마스터 권한 판정', () => {
  it('마스터 + MFA(aal2)만 허용한다', () => {
    expect(masterAccess('master', 'aal2')).toBe('allowed')
    expect(masterAccess('master', 'aal1')).toBe('mfa_required')
    expect(masterAccess('master', null)).toBe('mfa_required')
    expect(masterAccess('operator', 'aal2')).toBe('not_master')
    expect(masterAccess(null, 'aal2')).toBe('not_master')
  })
})

describe('수정 사유 필수', () => {
  it('2자 미만과 500자 초과를 막는다', () => {
    expect(validateReason('')).not.toBeNull()
    expect(validateReason('x')).not.toBeNull()
    expect(validateReason('오류 수정')).toBeNull()
    expect(validateReason('가'.repeat(501))).not.toBeNull()
  })
})

describe('구독 상태 전이', () => {
  it('체험→유료/만료, 유료→만료, 만료→재개를 허용한다', () => {
    expect(canChangeSubscription('TRIAL', 'ACTIVE')).toBe(true)
    expect(canChangeSubscription('TRIAL', 'EXPIRED')).toBe(true)
    expect(canChangeSubscription('ACTIVE', 'EXPIRED')).toBe(true)
    expect(canChangeSubscription('EXPIRED', 'ACTIVE')).toBe(true)
    expect(canChangeSubscription('ACTIVE', 'ACTIVE')).toBe(true)
  })

  it('잘못된 상태와 한도를 막는다', () => {
    expect(validateSubscription({ status: 'FREE', propertyLimit: 1 })).not.toBeNull()
    expect(validateSubscription({ status: 'ACTIVE', propertyLimit: -1 })).not.toBeNull()
    expect(validateSubscription({ status: 'ACTIVE', propertyLimit: 1.5 })).not.toBeNull()
    expect(validateSubscription({ status: 'TRIAL', propertyLimit: 1 })).toBeNull()
  })
})

const operators: OperatorSummary[] = [
  {
    id: 'op-1',
    email: 'host@example.com',
    displayName: '호스트',
    role: 'operator',
    createdAt: '2026-12-17T00:00:00Z',
    subscriptionStatus: 'TRIAL',
    subscriptionExpiresAt: null,
    propertyLimit: 1,
    propertyCount: 1,
  },
  {
    id: 'op-2',
    email: 'stay@example.com',
    displayName: '업체',
    role: 'operator',
    createdAt: '2026-12-17T00:00:00Z',
    subscriptionStatus: 'ACTIVE',
    subscriptionExpiresAt: null,
    propertyLimit: 10,
    propertyCount: 5,
  },
]

describe('운영자 목록 필터', () => {
  it('검색어와 구독 상태로 거른다', () => {
    expect(filterOperators(operators, 'host', '')).toHaveLength(1)
    expect(filterOperators(operators, '', 'ACTIVE')[0].id).toBe('op-2')
    expect(filterOperators(operators, '없는사람', '')).toHaveLength(0)
  })
})

function log(partial: Partial<NotificationLog>): NotificationLog {
  return {
    id: 'n1',
    requestId: 'r1',
    eventType: 'new_request',
    channel: 'email',
    status: 'pending',
    attempts: 0,
    errorMessage: null,
    createdAt: '2026-12-17T00:00:00Z',
    updatedAt: '2026-12-17T00:00:00Z',
    ...partial,
  }
}

describe('알림 중복 방지', () => {
  it('같은 요청·이벤트·채널은 최신 상태 하나로 합친다', () => {
    const logs = [
      log({ id: 'old', status: 'pending', updatedAt: '2026-12-17T00:00:00Z' }),
      log({ id: 'new', status: 'sent', updatedAt: '2026-12-17T01:00:00Z' }),
      log({ id: 'sms', channel: 'sms', status: 'pending' }),
    ]
    const deduped = dedupeNotifications(logs)
    expect(deduped).toHaveLength(2)
    expect(deduped.find((n) => n.channel === 'email')?.status).toBe('sent')
    expect(notificationDedupeKey(logs[0])).toBe('r1:new_request:email')
  })

  it('재발송은 실패 건만 가능하다', () => {
    expect(canRetryNotification(log({ status: 'failed' }))).toBe(true)
    expect(canRetryNotification(log({ status: 'pending' }))).toBe(false)
    expect(canRetryNotification(log({ status: 'sending' }))).toBe(false)
    expect(canRetryNotification(log({ status: 'sent' }))).toBe(false)
    expect(failedNotifications([log({ status: 'failed' }), log({ status: 'sent' })]))
      .toHaveLength(1)
  })

  it('이메일 형식과 실패 사유 문구를 검증한다', () => {
    expect(validateNotificationEmail('host@example.com')).toBeNull()
    expect(validateNotificationEmail('host@')).not.toBeNull()
    expect(validateNotificationEmail('')).not.toBeNull()
    expect(notificationErrorLabel('email_not_configured: 키 없음')).toContain('설정')
    expect(notificationErrorLabel('no_recipient: 없음')).toContain('설정되지 않았거나')
  })
})
