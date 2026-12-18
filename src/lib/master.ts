import { getMessages, type Locale } from './i18nCore'
import type { Property, PropertyType } from './properties'

export type Role = 'operator' | 'master'
export type SubscriptionStatus = 'TRIAL' | 'ACTIVE' | 'EXPIRED'

export const SUBSCRIPTION_LABELS: Record<SubscriptionStatus, string> = {
  TRIAL: '체험',
  ACTIVE: '유료',
  EXPIRED: '만료',
}

/** 무료 안내서 1개 + 유료 숙소당 월 9,900원 (2026-12-17 결정) */
export const FREE_PROPERTY_LIMIT = 1
export const PAID_PRICE_PER_PROPERTY_KRW = 9900

export interface OperatorSummary {
  id: string
  email: string
  displayName: string
  role: Role
  createdAt: string
  subscriptionStatus: SubscriptionStatus
  subscriptionExpiresAt: string | null
  propertyLimit: number
  propertyCount: number
  suspendedAt?: string | null
}

export interface AuditLog {
  id: string
  actorId: string
  action: string
  targetOperatorId: string | null
  propertyId: string | null
  targetType: string
  targetId: string
  reason: string
  beforeValue: unknown
  afterValue: unknown
  createdAt: string
}

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  view_operator: '운영자 열람',
  view_property: '숙소 열람',
  update_property: '숙소 수정',
  update_content: '안내 수정',
  subscription_change: '구독 변경',
  notification_retry: '알림 재발송',
  operator_suspend: '운영자 정지',
  operator_unsuspend: '운영자 정지 해제',
  log_purge: '로그 정리',
}

/**
 * 마스터 접근 판정: role=master 이고 MFA(aal2) 세션이어야 한다.
 * 서버 RPC도 같은 규칙을 강제하므로 화면 판정은 안내용이다.
 */
export function masterAccess(
  role: Role | null | undefined,
  aal: string | null | undefined,
): 'allowed' | 'not_master' | 'mfa_required' {
  if (role !== 'master') return 'not_master'
  if (aal !== 'aal2') return 'mfa_required'
  return 'allowed'
}

/** 마스터 수정 사유: 서버와 같은 규칙(2~500자) */
export function validateReason(reason: string, locale: Locale = 'ko'): string | null {
  const trimmed = reason.trim()
  if (trimmed.length < 2) return getMessages(locale).masterReasonTooShort
  if (trimmed.length > 500) return getMessages(locale).masterReasonTooLong
  return null
}

/**
 * 구독 상태 전이(수동 관리): 체험→유료/만료, 유료→만료, 만료→체험/유료(재개),
 * 같은 상태는 한도·만료일 조정으로 허용한다.
 */
export function canChangeSubscription(
  from: SubscriptionStatus,
  to: SubscriptionStatus,
): boolean {
  if (from === to) return true
  if (from === 'TRIAL') return to === 'ACTIVE' || to === 'EXPIRED'
  if (from === 'ACTIVE') return to === 'EXPIRED'
  return to === 'TRIAL' || to === 'ACTIVE'
}

export function validateSubscription(
  input: {
    status: string
    propertyLimit: number
  },
  locale: Locale = 'ko',
): string | null {
  if (!['TRIAL', 'ACTIVE', 'EXPIRED'].includes(input.status)) {
    return getMessages(locale).masterSubscriptionInvalid
  }
  if (
    !Number.isInteger(input.propertyLimit) ||
    input.propertyLimit < 0 ||
    input.propertyLimit > 10000
  ) {
    return getMessages(locale).masterPropertyLimitInvalid
  }
  return null
}

/** 운영자 목록 검색·필터 (서버 조회 결과에 대한 화면 필터와 같은 규칙) */
export function filterOperators(
  operators: OperatorSummary[],
  search: string,
  status: '' | SubscriptionStatus,
): OperatorSummary[] {
  const keyword = search.trim().toLowerCase()
  return operators.filter((operator) => {
    if (status && operator.subscriptionStatus !== status) return false
    if (!keyword) return true
    return (
      operator.email.toLowerCase().includes(keyword) ||
      operator.displayName.toLowerCase().includes(keyword) ||
      operator.id === keyword
    )
  })
}

export interface MasterProperty extends Property {
  unprocessedRequests: number
}

export function propertyTypeLabel(type: PropertyType): string {
  return type
}
