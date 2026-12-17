import { ko, type MessageKey } from './locales/ko'

export type { MessageKey }
export type Locale = 'ko' | 'en' | 'ja' | 'zh'
export const LOCALE_STORAGE_KEY = 'stay-concierge-locale'
export type MessageParams = Record<string, string | number | null | undefined>
export type Messages = Record<MessageKey, string>

export function detectLocale(
  stored: string | null,
  navigatorLanguage: string | undefined,
): Locale {
  if (stored === 'ko' || stored === 'en' || stored === 'ja' || stored === 'zh') {
    return stored
  }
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

