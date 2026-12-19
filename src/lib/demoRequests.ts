import type { GuestRequest, RequestEvent, RequestStatus, RequestType } from './requests'
import { generateReceiptCode, normalizeReceiptCode } from './guestRecovery'

/** 로컬 데모 모드 전용 요청 저장소. 실제 모드에서는 서버 RPC를 쓴다. */
export const DEMO_REQUESTS_KEY = 'stay-concierge-demo-requests'

export interface DemoRequest extends GuestRequest {
  slug: string
  propertyName: string
  token: string
  events: RequestEvent[]
  attachmentCount: number
  /** 데모 전용 접수번호·PIN. 실제 모드는 서버가 발급·해시 저장한다. */
  receiptCode?: string
  recoveryPin?: string
}

export function loadDemoRequests(): DemoRequest[] {
  try {
    return JSON.parse(localStorage.getItem(DEMO_REQUESTS_KEY) ?? '[]') as DemoRequest[]
  } catch {
    return []
  }
}

export function saveDemoRequests(requests: DemoRequest[]): void {
  localStorage.setItem(DEMO_REQUESTS_KEY, JSON.stringify(requests))
}

export function createDemoRequest(input: {
  slug: string
  propertyId: string
  propertyName: string
  type: RequestType
  body: string
  photoCount: number
  pin: string
}): DemoRequest {
  const now = new Date().toISOString()
  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
  const request: DemoRequest = {
    id: crypto.randomUUID(),
    propertyId: input.propertyId,
    slug: input.slug,
    propertyName: input.propertyName,
    type: input.type,
    body: input.body,
    status: 'received',
    token,
    events: [{ actorType: 'guest', status: 'received', message: '', createdAt: now }],
    attachmentCount: input.photoCount,
    receiptCode: generateReceiptCode(),
    recoveryPin: input.pin,
    createdAt: now,
    updatedAt: now,
  }
  saveDemoRequests([request, ...loadDemoRequests()])
  return request
}

export function updateDemoRequest(
  id: string,
  status: RequestStatus,
  message: string,
): DemoRequest[] {
  const now = new Date().toISOString()
  const next = loadDemoRequests().map((r) =>
    r.id === id
      ? {
          ...r,
          status,
          updatedAt: now,
          events: [
            ...r.events,
            { actorType: 'operator' as const, status, message, createdAt: now },
          ],
        }
      : r,
  )
  saveDemoRequests(next)
  return next
}

/** 데모 전용 본인 재발급: 접수번호+PIN이 맞으면 토큰을 교체한다. */
export function reissueDemoRequest(input: {
  slug: string
  receiptCode: string
  pin: string
}): string | null {
  const code = normalizeReceiptCode(input.receiptCode)
  const requests = loadDemoRequests()
  const target = requests.find(
    (r) => r.slug === input.slug && r.receiptCode === code,
  )
  if (!target || target.recoveryPin !== input.pin) return null
  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
  const now = new Date().toISOString()
  saveDemoRequests(
    requests.map((r) =>
      r.id === target.id
        ? {
            ...r,
            token,
            updatedAt: now,
            events: [
              ...r.events,
              {
                actorType: 'guest' as const,
                status: r.status,
                message: '본인 확인으로 확인 링크 재발급',
                createdAt: now,
              },
            ],
          }
        : r,
    ),
  )
  return token
}
