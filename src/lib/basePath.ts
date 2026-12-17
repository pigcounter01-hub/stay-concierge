/**
 * 배포 base 경로 처리.
 * - 루트 배포(로컬·Cloudflare 등): '/'
 * - GitHub Pages 프로젝트 사이트: '/stay-concierge/'
 * Vite가 빌드 시 import.meta.env.BASE_URL에 실제 base를 넣어준다.
 */
export function normalizeBasePath(raw: string | undefined | null): string {
  const trimmed = (raw ?? '').trim()
  if (!trimmed || trimmed === '/') return '/'
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`
}

export const BASE_PATH = normalizeBasePath(import.meta.env.BASE_URL)

/** pathname에서 base 경로를 제거해 앱 내부 경로로 만든다. */
export function stripBasePath(pathname: string, basePath: string = BASE_PATH): string {
  const base = normalizeBasePath(basePath)
  if (base === '/') return pathname
  const bare = base.slice(0, -1) // '/stay-concierge'
  if (pathname === bare) return '/'
  if (pathname.startsWith(base)) return `/${pathname.slice(base.length)}`
  return pathname
}

/** origin + base + 앱 내부 경로로 절대 URL을 만든다. (QR·공유 링크용) */
export function appUrl(origin: string, path: string, basePath: string = BASE_PATH): string {
  const base = normalizeBasePath(basePath)
  const cleanPath = path.replace(/^\/+/, '')
  return `${origin.replace(/\/+$/, '')}${base}${cleanPath}`
}

/** 앱 루트 URL. 인증 메일 리다이렉트 등에 쓴다. */
export function appRootUrl(origin: string, basePath: string = BASE_PATH): string {
  return appUrl(origin, '', basePath)
}
