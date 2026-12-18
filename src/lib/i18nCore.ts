import { ko, type MessageKey } from './locales/ko'

export type { MessageKey }
export type Locale = 'ko' | 'en' | 'ja' | 'zh'
export const LOCALE_STORAGE_KEY = 'stay-concierge-locale'
export type MessageParams = Record<string, string | number | null | undefined>
export type Messages = Record<MessageKey, string>

/**
 * 기본 언어 정책:
 * - 저장된 선택이 항상 우선한다.
 * - 첫 방문: 운영자·관리자·로그인 화면은 한국어 기본(한국 운영자 대상).
 * - 게스트 공개 안내(/g/...)만 외국인 대상이라 브라우저 언어를 자동 감지한다.
 */
export function isGuestPath(pathname: string | undefined): boolean {
  // 게스트 안내(/g/...)와 청소 담당자 링크(/cleaning)는 브라우저 언어를 따른다.
  return /(^|\/)g\/[^/]+/.test(pathname ?? '') || /(^|\/)cleaning\/?$/.test(pathname ?? '')
}

export function detectLocale(
  stored: string | null,
  navigatorLanguage: string | undefined,
  pathname?: string,
): Locale {
  if (stored === 'ko' || stored === 'en' || stored === 'ja' || stored === 'zh') {
    return stored
  }
  if (!isGuestPath(pathname)) return 'ko'
  const lang = navigatorLanguage?.toLowerCase() ?? ''
  if (lang.startsWith('ko')) return 'ko'
  if (lang.startsWith('ja')) return 'ja'
  if (lang.startsWith('zh')) return 'zh'
  return 'en'
}

export function initialLocale(): Locale {
  return detectLocale(
    typeof localStorage === 'undefined' ? null : localStorage.getItem(LOCALE_STORAGE_KEY),
    typeof navigator === 'undefined' ? undefined : navigator.language,
    typeof window === 'undefined' ? undefined : window.location.pathname,
  )
}

// 한국어 사전만 기본 번들에 넣고, 다른 언어는 필요할 때 동적 import로 받는다.
// 로드 전에는 한국어로 폴백하므로 화면이 비지 않는다.
const loaded = new Map<Locale, Messages>([['ko', ko]])
const loading = new Map<Locale, Promise<Messages>>()

const LOADERS: Record<Exclude<Locale, 'ko'>, () => Promise<{ default: Messages }>> = {
  en: () => import('./locales/en'),
  ja: () => import('./locales/ja'),
  zh: () => import('./locales/zh'),
}

export function getMessages(locale: Locale): Messages {
  return loaded.get(locale) ?? ko
}

export function isLocaleLoaded(locale: Locale): boolean {
  return loaded.has(locale)
}

export function loadLocale(locale: Locale): Promise<Messages> {
  const cached = loaded.get(locale)
  if (cached) return Promise.resolve(cached)
  let pending = loading.get(locale)
  if (!pending) {
    pending = LOADERS[locale as Exclude<Locale, 'ko'>]()
      .then((mod) => {
        loaded.set(locale, mod.default)
        return mod.default
      })
      .finally(() => loading.delete(locale))
    loading.set(locale, pending)
  }
  return pending
}

export function formatMessage(template: string, params?: MessageParams): string {
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name] ?? '') : match,
  )
}

