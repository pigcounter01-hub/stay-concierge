import type { OperatorSummary, SubscriptionStatus } from './master'

export type MasterMenu =
  | 'summary'
  | 'operators'
  | 'properties'
  | 'requests'
  | 'community'
  | 'subscriptions'
  | 'audit'
  | 'errors'

export const MASTER_MENUS: MasterMenu[] = [
  'summary',
  'operators',
  'properties',
  'requests',
  'community',
  'subscriptions',
  'audit',
  'errors',
]

export function subscriptionDistribution(
  operators: Pick<OperatorSummary, 'subscriptionStatus'>[],
): Record<SubscriptionStatus, number> {
  const result: Record<SubscriptionStatus, number> = { TRIAL: 0, ACTIVE: 0, EXPIRED: 0 }
  for (const operator of operators) result[operator.subscriptionStatus] += 1
  return result
}

export function recentOperators<T extends { createdAt: string }>(operators: T[], limit = 5): T[] {
  return [...operators]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit)
}

/** 만료일이 days일 안에 든 운영자 (이미 만료된 건 제외) */
export function expiringSoon<T extends { subscriptionExpiresAt: string | null }>(
  operators: T[],
  now: Date,
  days = 30,
): T[] {
  const limit = now.getTime() + days * 24 * 60 * 60 * 1000
  return operators.filter((operator) => {
    if (!operator.subscriptionExpiresAt) return false
    const expires = new Date(operator.subscriptionExpiresAt).getTime()
    return Number.isFinite(expires) && expires >= now.getTime() && expires <= limit
  })
}

export function groupBySubscription<T extends { subscriptionStatus: SubscriptionStatus }>(
  operators: T[],
): Record<SubscriptionStatus, T[]> {
  const result: Record<SubscriptionStatus, T[]> = { TRIAL: [], ACTIVE: [], EXPIRED: [] }
  for (const operator of operators) result[operator.subscriptionStatus].push(operator)
  return result
}
