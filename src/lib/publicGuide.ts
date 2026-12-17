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
  | { kind: 'guide'; slug: string }
  | { kind: 'guideContent'; slug: string; contentId: string }
  | { kind: 'requestForm'; slug: string }
  | { kind: 'myRequest'; slug: string }
  | { kind: 'checkout'; slug: string }
  | { kind: 'feedback'; slug: string }

export function parseRoute(pathname: string, basePath: string = BASE_PATH): Route {
  const parts = stripBasePath(pathname, basePath).split('/').filter(Boolean).map(decodeURIComponent)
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
  return { kind: 'operator' }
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
