import type { SubscriptionStatus } from './master'
import type { CleaningStatus } from './cleaning'
import type { LogCounts } from './logPurge'

/**
 * 관리자(마스터) 대시보드 미리보기용 샘플 데이터.
 * 실제 DB를 조회하지 않으며, 화면 구조를 보여주기 위한 고정 예시다.
 */

export interface PreviewGuide {
  id: string
  category: string
  title: string
  visibility: 'public' | 'hidden'
  reviewed: boolean
}

export interface PreviewRequest {
  id: string
  type: string
  title: string
  status: 'received' | 'processing' | 'done'
  createdAt: string
}

export interface PreviewProperty {
  id: string
  name: string
  type: string
  operatorName: string
  address: string
  operatorPhone: string
  checkInTime: string
  checkOutTime: string
  maxGuests: number
  published: boolean
  active: boolean
  guides: PreviewGuide[]
  requests: PreviewRequest[]
}

export interface PreviewOperator {
  id: string
  name: string
  email: string
  role: 'master' | 'operator'
  subscription: SubscriptionStatus
  propertyLimit: number
  expiresAt: string | null
  joinedAt: string
  suspended: boolean
  notificationEmail: string
  properties: PreviewProperty[]
}

export interface PreviewAuditLog {
  id: string
  action: string
  target: string
  reason: string
  createdAt: string
}

export interface PreviewErrorLog {
  id: string
  message: string
  path: string
  createdAt: string
}

export const SAMPLE_OPERATORS: PreviewOperator[] = [
  {
    id: 'sample-op-1',
    name: '샘플 운영자 A',
    email: 'operator-a@example.com',
    role: 'operator',
    subscription: 'ACTIVE',
    propertyLimit: 5,
    expiresAt: '2027-01-31',
    joinedAt: '2026-11-02',
    suspended: false,
    notificationEmail: 'operator-a@example.com',
    properties: [
      {
        id: 'sample-prop-1',
        name: '샘플 한강 레지던스',
        type: '레지던스',
        operatorName: '샘플 운영자 A',
        address: '서울특별시 마포구 연남동 연남로 12길 3',
        operatorPhone: '010-0000-0001',
        checkInTime: '15:00',
        checkOutTime: '11:00',
        maxGuests: 4,
        published: true,
        active: true,
        guides: [
          { id: 'g1', category: '와이파이', title: '와이파이 연결하기', visibility: 'public', reviewed: true },
          { id: 'g2', category: '냉난방', title: '보일러·난방 사용법', visibility: 'public', reviewed: true },
          { id: 'g3', category: '분리수거', title: '분리수거·음식물 쓰레기', visibility: 'hidden', reviewed: false },
        ],
        requests: [
          { id: 'r1', type: '시설', title: '온수가 안 나와요', status: 'received', createdAt: '2026-12-17T09:12:00+09:00' },
          { id: 'r2', type: '청소', title: '추가 침구 부탁드려요', status: 'processing', createdAt: '2026-12-16T18:40:00+09:00' },
          { id: 'r3', type: '기타', title: '택배 보관 문의', status: 'done', createdAt: '2026-12-15T11:05:00+09:00' },
        ],
      },
      {
        id: 'sample-prop-2',
        name: '샘플 홍대 오피스텔',
        type: '오피스텔',
        operatorName: '샘플 운영자 A',
        address: '서울특별시 마포구 서교동',
        operatorPhone: '010-0000-0001',
        checkInTime: '15:00',
        checkOutTime: '11:00',
        maxGuests: 2,
        published: true,
        active: true,
        guides: [
          { id: 'g4', category: '와이파이', title: '와이파이 연결하기', visibility: 'public', reviewed: true },
          { id: 'g5', category: '세탁', title: '세탁기 사용법', visibility: 'public', reviewed: true },
        ],
        requests: [
          { id: 'r4', type: '시설', title: '에어컨 리모컨이 안 돼요', status: 'received', createdAt: '2026-12-17T21:03:00+09:00' },
        ],
      },
    ],
  },
  {
    id: 'sample-op-2',
    name: '샘플 운영자 B',
    email: 'operator-b@example.com',
    role: 'operator',
    subscription: 'TRIAL',
    propertyLimit: 1,
    expiresAt: '2026-12-31',
    joinedAt: '2026-12-01',
    suspended: false,
    notificationEmail: '',
    properties: [
      {
        id: 'sample-prop-3',
        name: '샘플 강남 원룸',
        type: '원룸',
        operatorName: '샘플 운영자 B',
        address: '서울특별시 강남구 역삼동',
        operatorPhone: '010-0000-0002',
        checkInTime: '16:00',
        checkOutTime: '11:00',
        maxGuests: 2,
        published: false,
        active: true,
        guides: [
          { id: 'g6', category: '와이파이', title: '와이파이 연결하기', visibility: 'hidden', reviewed: false },
        ],
        requests: [],
      },
    ],
  },
  {
    id: 'sample-op-3',
    name: '샘플 운영자 C',
    email: 'operator-c@example.com',
    role: 'operator',
    subscription: 'EXPIRED',
    propertyLimit: 3,
    expiresAt: '2026-11-30',
    joinedAt: '2026-08-14',
    suspended: false,
    notificationEmail: 'operator-c@example.com',
    properties: [
      {
        id: 'sample-prop-4',
        name: '샘플 부산 투룸',
        type: '투룸',
        operatorName: '샘플 운영자 C',
        address: '부산광역시 해운대구 우동',
        operatorPhone: '010-0000-0003',
        checkInTime: '15:00',
        checkOutTime: '10:00',
        maxGuests: 6,
        published: true,
        active: false,
        guides: [
          { id: 'g7', category: '퇴실', title: '퇴실할 때', visibility: 'public', reviewed: true },
        ],
        requests: [],
      },
    ],
  },
  {
    id: 'sample-op-4',
    name: '샘플 운영자 D',
    email: 'operator-d@example.com',
    role: 'operator',
    subscription: 'ACTIVE',
    propertyLimit: 10,
    expiresAt: '2027-06-30',
    joinedAt: '2026-09-20',
    suspended: true,
    notificationEmail: 'operator-d@example.com',
    properties: [],
  },
]

export const SAMPLE_AUDIT_LOGS: PreviewAuditLog[] = [
  { id: 'a1', action: 'view_operator', target: 'operator sample-op-1', reason: '', createdAt: '2026-12-17T10:02:00+09:00' },
  { id: 'a2', action: 'subscription_change', target: 'operator sample-op-1', reason: '샘플: 유료 전환 확인', createdAt: '2026-12-16T15:30:00+09:00' },
  { id: 'a3', action: 'operator_suspend', target: 'operator sample-op-4', reason: '샘플: 정책 위반 신고 확인', createdAt: '2026-12-15T09:44:00+09:00' },
]

export const SAMPLE_ERROR_LOGS: PreviewErrorLog[] = [
  { id: 'e1', message: '샘플 오류: 네트워크 연결이 끊겼어요', path: '/g/sample', createdAt: '2026-12-17T08:21:00+09:00' },
  { id: 'e2', message: '샘플 오류: 사진 용량이 너무 커요', path: '/', createdAt: '2026-12-16T22:10:00+09:00' },
]

export function filterPreviewOperators(
  operators: PreviewOperator[],
  search: string,
  status: '' | SubscriptionStatus,
): PreviewOperator[] {
  const keyword = search.trim().toLowerCase()
  return operators.filter((operator) => {
    if (status && operator.subscription !== status) return false
    if (!keyword) return true
    return [operator.name, operator.email, operator.id]
      .join(' ')
      .toLowerCase()
      .includes(keyword)
  })
}

export function previewStats(operators: PreviewOperator[]) {
  const properties = operators.flatMap((operator) => operator.properties)
  return {
    operators: operators.length,
    properties: properties.length,
    activeSubscriptions: operators.filter((operator) => operator.subscription === 'ACTIVE').length,
    unprocessedRequests: properties
      .flatMap((property) => property.requests)
      .filter((request) => request.status !== 'done').length,
  }
}

export function unprocessedCount(property: PreviewProperty): number {
  return property.requests.filter((request) => request.status !== 'done').length
}

/** 미리보기 로그 정리 패널용 샘플 건수 */
export const SAMPLE_LOG_COUNTS: LogCounts = {
  errorTotal: 128,
  errorOlder30: 64,
  errorOlder90: 21,
  auditTotal: 940,
  auditOlder90: 310,
  auditOlder365: 45,
  notificationSentTotal: 260,
  notificationSentOlder90: 88,
}

export interface PreviewCleaningJob {
  id: string
  propertyName: string
  operatorEmail: string
  assigneeName: string
  scheduledAt: string
  status: CleaningStatus
  checkedCount: number
  checklistTotal: number
  photoCount: number
}

/** 청소 샘플: 담당자 연락처는 관리자 미리보기에도 넣지 않는다(운영자만 조회). */
export const SAMPLE_CLEANING_JOBS: PreviewCleaningJob[] = [
  {
    id: 'clean-1',
    propertyName: '샘플 한강 레지던스',
    operatorEmail: 'operator-a@example.com',
    assigneeName: '샘플 담당자 김청소',
    scheduledAt: '2026-12-18T11:00:00+09:00',
    status: 'submitted',
    checkedCount: 8,
    checklistTotal: 8,
    photoCount: 6,
  },
  {
    id: 'clean-2',
    propertyName: '샘플 홍대 오피스텔',
    operatorEmail: 'operator-a@example.com',
    assigneeName: '샘플 담당자 이청소',
    scheduledAt: '2026-12-18T13:30:00+09:00',
    status: 'in_progress',
    checkedCount: 3,
    checklistTotal: 8,
    photoCount: 2,
  },
  {
    id: 'clean-3',
    propertyName: '샘플 한강 레지던스',
    operatorEmail: 'operator-a@example.com',
    assigneeName: '샘플 담당자 김청소',
    scheduledAt: '2026-12-19T11:00:00+09:00',
    status: 'scheduled',
    checkedCount: 0,
    checklistTotal: 8,
    photoCount: 0,
  },
  {
    id: 'clean-4',
    propertyName: '샘플 홍대 오피스텔',
    operatorEmail: 'operator-a@example.com',
    assigneeName: '샘플 담당자 박청소',
    scheduledAt: '2026-12-17T11:00:00+09:00',
    status: 'confirmed',
    checkedCount: 8,
    checklistTotal: 8,
    photoCount: 4,
  },
]
