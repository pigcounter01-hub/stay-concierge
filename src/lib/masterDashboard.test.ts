import { describe, expect, it } from 'vitest'
import {
  MASTER_MENUS,
  expiringSoon,
  groupBySubscription,
  recentOperators,
  subscriptionDistribution,
} from './masterDashboard'
import type { OperatorSummary } from './master'

function op(partial: Partial<OperatorSummary>): OperatorSummary {
  return {
    id: 'x',
    email: 'a@example.com',
    displayName: '',
    role: 'operator',
    createdAt: '2026-12-01',
    subscriptionStatus: 'TRIAL',
    subscriptionExpiresAt: null,
    propertyLimit: 1,
    propertyCount: 0,
    suspendedAt: null,
    ...partial,
  }
}

describe('masterDashboard', () => {
  it('메뉴는 요약을 맨 앞에 둔다', () => {
    expect(MASTER_MENUS[0]).toBe('summary')
    expect(MASTER_MENUS).toHaveLength(8)
    expect(MASTER_MENUS).toContain('community')
  })

  it('구독 분포와 그룹을 센다', () => {
    const ops = [
      op({ subscriptionStatus: 'ACTIVE' }),
      op({ subscriptionStatus: 'ACTIVE' }),
      op({ subscriptionStatus: 'EXPIRED' }),
    ]
    expect(subscriptionDistribution(ops)).toEqual({ TRIAL: 0, ACTIVE: 2, EXPIRED: 1 })
    expect(groupBySubscription(ops).ACTIVE).toHaveLength(2)
  })

  it('최근 가입 순으로 정렬한다', () => {
    const ops = [op({ createdAt: '2026-11-01' }), op({ createdAt: '2026-12-10' })]
    expect(recentOperators(ops)[0].createdAt).toBe('2026-12-10')
  })

  it('만료 임박만 골라낸다', () => {
    const now = new Date('2026-12-18T00:00:00Z')
    const ops = [
      op({ subscriptionExpiresAt: '2026-12-31' }),
      op({ subscriptionExpiresAt: '2027-06-30' }),
      op({ subscriptionExpiresAt: '2026-11-30' }),
      op({ subscriptionExpiresAt: null }),
    ]
    expect(expiringSoon(ops, now)).toHaveLength(1)
  })
})
