import { appUrl, BASE_PATH } from './basePath'
import { validateSpamRules } from './spam'

export const REQUEST_TYPES = ['생활용품', '청결', '시설', '기타'] as const
export type RequestType = (typeof REQUEST_TYPES)[number]

export type RequestStatus = 'received' | 'in_progress' | 'completed'

export const STATUS_LABELS: Record<RequestStatus, string> = {
  received: '접수',
  in_progress: '처리 중',
  completed: '완료',
}

export interface GuestRequest {
  id: string
  propertyId: string
  type: RequestType
  body: string
  status: RequestStatus
  createdAt: string
  updatedAt: string
}

export interface RequestEvent {
  actorType: 'guest' | 'operator' | 'system'
  status: RequestStatus
  message: string
  createdAt: string
}

export const MAX_BODY_LENGTH = 1000
export const MAX_PHOTOS = 3
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']

export function validateRequest(input: { type: string; body: string }): string | null {
  if (!REQUEST_TYPES.includes(input.type as RequestType)) {
    return '요청 유형을 선택해 주세요.'
  }
  const body = input.body.trim()
  if (body.length < 1) return '요청 내용을 입력해 주세요.'
  if (body.length > MAX_BODY_LENGTH) return `요청 내용은 ${MAX_BODY_LENGTH}자 이하로 입력해 주세요.`
  return validateSpamRules(body)
}

export function validatePhotos(
  files: Array<{ type: string; size: number; name?: string }>,
): string | null {
  if (files.length > MAX_PHOTOS) return `사진은 최대 ${MAX_PHOTOS}장까지 올릴 수 있어요.`
  for (const file of files) {
    if (!PHOTO_TYPES.includes(file.type)) {
      return '사진은 JPEG, PNG, WebP만 올릴 수 있어요.'
    }
    if (file.size <= 0 || file.size > MAX_PHOTO_BYTES) {
      return '사진은 장당 5MB 이하만 올릴 수 있어요.'
    }
  }
  return null
}

/** 상태 전이: 접수 → 처리 중 → 완료. 완료에서 되돌릴 수 없다. */
export function canTransition(from: RequestStatus, to: RequestStatus): boolean {
  if (from === to) return true
  if (from === 'received') return to === 'in_progress' || to === 'completed'
  if (from === 'in_progress') return to === 'completed'
  return false
}

export function nextStatuses(from: RequestStatus): RequestStatus[] {
  return (['received', 'in_progress', 'completed'] as RequestStatus[]).filter(
    (to) => to !== from && canTransition(from, to),
  )
}

/** 셀프 해결 미해결 시 요청 폼 유형 자동 선택 */
export function requestTypeForCategory(category: string): RequestType {
  if (['냉난방', '온수', '세탁', '주방', 'TV', '주차'].includes(category)) return '시설'
  if (['분리수거', '음식물', '청결'].includes(category)) return '청결'
  if (['와이파이', '생활용품'].includes(category)) return '생활용품'
  return '기타'
}

/** 서버가 발급하는 토큰 형식: 32바이트 hex */
export function isTokenFormat(token: string): boolean {
  return /^[0-9a-f]{64}$/.test(token)
}

/** 확인 링크: 토큰은 서버 로그에 남지 않게 URL 해시에 둔다. */
export function requestStatusUrl(
  origin: string,
  slug: string,
  token: string,
  basePath: string = BASE_PATH,
): string {
  return `${appUrl(origin, `/g/${encodeURIComponent(slug)}/my-request`, basePath)}#${token}`
}

export function requestFormUrl(
  origin: string,
  slug: string,
  type?: RequestType,
  basePath: string = BASE_PATH,
): string {
  const base = appUrl(origin, `/g/${encodeURIComponent(slug)}/request`, basePath)
  return type ? `${base}?type=${encodeURIComponent(type)}` : base
}

/** 숙소별 미처리(접수+처리 중) 건수 */
export function unprocessedCounts(
  requests: Array<{ propertyId: string; status: RequestStatus }>,
): Map<string, number> {
  const counts = new Map<string, number>()
  for (const request of requests) {
    if (request.status === 'completed') continue
    counts.set(request.propertyId, (counts.get(request.propertyId) ?? 0) + 1)
  }
  return counts
}

/** 토큰 해시(SHA-256 hex). 서버 저장값과 같은 방식이며 테스트·표시용이다. */
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}
