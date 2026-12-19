import { appUrl, BASE_PATH, stripBasePath } from './basePath'
import type { ContentItem } from './properties'

/** 공개 안내에 나갈 수 있는 항목: 공개 설정 + 검수 완료만 */
export function isPublicContent(item: ContentItem): boolean {
  return item.visibility === 'public' && item.reviewedAt !== null
}

export function filterPublicContents(items: ContentItem[]): ContentItem[] {
  return items.filter(isPublicContent).sort((a, b) => a.sortOrder - b.sortOrder)
}

/** 디지털 홈 첫 화면 우선 카테고리 */
export const PRIORITY_CATEGORIES = ['와이파이', '냉난방', '온수', '세탁', '분리수거']

export function priorityContents(items: ContentItem[]): ContentItem[] {
  const publicItems = filterPublicContents(items)
  const picked: ContentItem[] = []
  for (const category of PRIORITY_CATEGORIES) {
    const first = publicItems.find((item) => item.category === category)
    if (first) picked.push(first)
  }
  return picked
}

export type Route =
  | { kind: 'operator' }
  | { kind: 'notFound' }
  | { kind: 'sample' }
  | { kind: 'masterPreview' }
  | { kind: 'admin' }
  | { kind: 'adminPreview' }
  | { kind: 'guide'; slug: string }
  | { kind: 'guideContent'; slug: string; contentId: string }
  | { kind: 'requestForm'; slug: string }
  | { kind: 'myRequest'; slug: string }
  | { kind: 'checkout'; slug: string }
  | { kind: 'feedback'; slug: string }
  | { kind: 'stay'; slug: string }
  | { kind: 'services'; slug: string }
  | { kind: 'myService'; slug: string }
  | { kind: 'cleaning' }

export function parseRoute(pathname: string, basePath: string = BASE_PATH): Route {
  // 잘못된 % 인코딩이 섞인 주소에서 decodeURIComponent가 던져 흰 화면이 되지 않게 한다.
  const parts = stripBasePath(pathname, basePath)
    .split('/')
    .filter(Boolean)
    .map((part) => {
      try {
        return decodeURIComponent(part)
      } catch {
        return part
      }
    })
  if (parts.length === 0) return { kind: 'operator' }
  if (parts[0] === 'sample' && parts.length === 1) {
    return { kind: 'sample' }
  }
  if (parts[0] === 'master-preview' && parts.length === 1) {
    return { kind: 'masterPreview' }
  }
  if (parts[0] === 'admin' && parts.length === 1) {
    return { kind: 'admin' }
  }
  if (parts[0] === 'admin' && parts[1] === 'preview' && parts.length === 2) {
    return { kind: 'adminPreview' }
  }
  if (parts[0] === 'g' && parts[1] && parts.length === 2) {
    return { kind: 'guide', slug: parts[1] }
  }
  if (parts[0] === 'g' && parts[1] && parts[2] === 'c' && parts[3] && parts.length === 4) {
    return { kind: 'guideContent', slug: parts[1], contentId: parts[3] }
  }
  if (parts[0] === 'g' && parts[1] && parts[2] === 'request' && parts.length === 3) {
    return { kind: 'requestForm', slug: parts[1] }
  }
  if (parts[0] === 'g' && parts[1] && parts[2] === 'my-request' && parts.length === 3) {
    return { kind: 'myRequest', slug: parts[1] }
  }
  if (parts[0] === 'g' && parts[1] && parts[2] === 'checkout' && parts.length === 3) {
    return { kind: 'checkout', slug: parts[1] }
  }
  if (parts[0] === 'g' && parts[1] && parts[2] === 'feedback' && parts.length === 3) {
    return { kind: 'feedback', slug: parts[1] }
  }
  if (parts[0] === 'g' && parts[1] && parts[2] === 'stay' && parts.length === 3) {
    return { kind: 'stay', slug: parts[1] }
  }
  if (parts[0] === 'g' && parts[1] && parts[2] === 'services' && parts.length === 3) {
    return { kind: 'services', slug: parts[1] }
  }
  if (parts[0] === 'g' && parts[1] && parts[2] === 'my-service' && parts.length === 3) {
    return { kind: 'myService', slug: parts[1] }
  }
  // 청소 담당자 전용 링크. 토큰은 해시에 있어 경로에는 업무 식별자가 없다.
  if (parts[0] === 'cleaning' && parts.length === 1) {
    return { kind: 'cleaning' }
  }
  // 알 수 없는 경로는 운영자 로그인으로 보내지 않고 찾을 수 없음을 알린다.
  return { kind: 'notFound' }
}

export function guideUrl(origin: string, slug: string, basePath: string = BASE_PATH): string {
  return appUrl(origin, `/g/${encodeURIComponent(slug)}`, basePath)
}

export function guideContentUrl(
  origin: string,
  slug: string,
  contentId: string,
  basePath: string = BASE_PATH,
): string {
  return appUrl(origin, `/g/${encodeURIComponent(slug)}/c/${encodeURIComponent(contentId)}`, basePath)
}

/**
 * 예약자 전용 안내 링크. 토큰은 서버 로그에 남지 않게 URL 해시에 둔다.
 * (해시는 서버로 전송되지 않는다.)
 */
export function stayUrl(
  origin: string,
  slug: string,
  token?: string,
  basePath: string = BASE_PATH,
): string {
  const base = appUrl(origin, `/g/${encodeURIComponent(slug)}/stay`, basePath)
  return token ? `${base}#${token}` : base
}

/** 부가서비스 신청 페이지 링크. */
export function servicesUrl(
  origin: string,
  slug: string,
  basePath: string = BASE_PATH,
): string {
  return appUrl(origin, `/g/${encodeURIComponent(slug)}/services`, basePath)
}

/** 부가서비스 신청 확인 링크. 토큰은 해시에 둔다. */
export function myServiceUrl(
  origin: string,
  slug: string,
  token?: string,
  basePath: string = BASE_PATH,
): string {
  const base = appUrl(origin, `/g/${encodeURIComponent(slug)}/my-service`, basePath)
  return token ? `${base}#${token}` : base
}

/** 샘플 숙소 둘러보기 주소. 로그인 없이 게스트 안내를 미리 본다. */
export function sampleUrl(origin: string, basePath: string = BASE_PATH): string {
  return appUrl(origin, '/sample', basePath)
}

/** 관리자 대시보드 미리보기 주소. 샘플 데이터만 보여준다. */
export function masterPreviewUrl(origin: string, basePath: string = BASE_PATH): string {
  return appUrl(origin, '/admin/preview', basePath)
}

/** 관리자 전용 주소. 운영자 화면과 분리한다. */
export function adminUrl(origin: string, basePath: string = BASE_PATH): string {
  return appUrl(origin, '/admin', basePath)
}

/** 공개 안내 분류 목록: 공개+검수 항목에서 등장 순서대로 중복 없이. */
export function guideCategories(items: ContentItem[]): string[] {
  return [...new Set(filterPublicContents(items).map((item) => item.category).filter(Boolean))]
}

/** 분류 필터: 빈 문자열이면 전체. */
export function filterContentsByCategory(items: ContentItem[], category: string): ContentItem[] {
  const publicItems = filterPublicContents(items)
  return category ? publicItems.filter((item) => item.category === category) : publicItems
}

export interface QuickLink {
  id: 'wifi' | 'frequent' | 'allGuides' | 'nearby' | 'services' | 'checkout'
  /** 페이지 안 앵커 id */
  anchor: string
}

/** 게스트 안내 빠른 이동: 실제 섹션이 있는 것만 노출한다. */
export function quickLinksFor(input: {
  hasWifi: boolean
  hasPriority: boolean
  hasContents: boolean
  hasPlaces: boolean
  hasServices: boolean
}): QuickLink[] {
  const links: QuickLink[] = []
  if (input.hasWifi) links.push({ id: 'wifi', anchor: 'wifi' })
  if (input.hasPriority) links.push({ id: 'frequent', anchor: 'frequent-guides' })
  if (input.hasContents) links.push({ id: 'allGuides', anchor: 'all-guides' })
  if (input.hasPlaces) links.push({ id: 'nearby', anchor: 'nearby-places' })
  if (input.hasServices) links.push({ id: 'services', anchor: 'services' })
  links.push({ id: 'checkout', anchor: 'checkout-feedback' })
  return links
}
