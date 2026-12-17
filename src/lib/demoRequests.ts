import type { GuestRequest, RequestEvent, RequestStatus, RequestType } from './requests'

/** 로컬 데모 모드 전용 요청 저장소. 실제 모드에서는 서버 RPC를 쓴다. */
export const DEMO_REQUESTS_KEY = 'stay-concierge-demo-requests'

export interface DemoRequest extends GuestRequest {
  slug: string
  propertyName: string
  token: string
  events: RequestEvent[]
  attachmentCount: number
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
