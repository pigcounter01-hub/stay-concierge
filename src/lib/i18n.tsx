import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ko } from './locales/ko'
import {
  formatMessage,
  getMessages,
  initialLocale,
  isLocaleLoaded,
  loadLocale,
  LOCALE_STORAGE_KEY,
  type Locale,
  type MessageKey,
  type MessageParams,
} from './i18nCore'


export type Translate = (key: MessageKey, params?: MessageParams) => string

interface I18nValue {
  locale: Locale
  setLocale: (locale: Locale) => void
  t: (key: MessageKey, params?: MessageParams) => string
}

const I18nContext = createContext<I18nValue>({
  locale: 'ko',
  setLocale: () => undefined,
  t: (key, params) => formatMessage(ko[key], params),
})

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale)
  // 사전이 늦게 도착하면 다시 그리기 위한 카운터
  const [, setLoadedTick] = useState(0)

  useEffect(() => {
    document.documentElement.lang = locale
    if (!isLocaleLoaded(locale)) {
      let cancelled = false
      loadLocale(locale)
        .then(() => {
          if (!cancelled) setLoadedTick((n) => n + 1)
        })
        .catch(() => undefined)
      return () => {
        cancelled = true
      }
    }
  }, [locale])

  const value = useMemo<I18nValue>(
    () => ({
      locale,
      setLocale: (next) => {
        try {
          localStorage.setItem(LOCALE_STORAGE_KEY, next)
        } catch {
          // 저장소가 막힌 브라우저에서도 언어 전환 자체는 동작한다.
        }
        // 새 사전이 준비된 뒤에 바꿔서 중간에 한국어가 번쩍이지 않게 한다.
        // 로드 실패 시에도 선택은 반영하고 한국어 폴백으로 보여준다.
        loadLocale(next)
          .catch(() => undefined)
          .finally(() => setLocaleState(next))
      },
      t: (key, params) => formatMessage(getMessages(locale)[key], params),
    }),
    [locale],
  )
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nValue {
  return useContext(I18nContext)
}

export function LanguageSwitcher() {
  const { locale, setLocale, t } = useI18n()
  return (
    <label className="inline-flex items-center gap-2 text-sm">
      <span className="sr-only">{t('language')}</span>
      <select
        aria-label={t('language')}
        value={locale}
        onChange={(e) => setLocale(e.target.value as Locale)}
        className="min-h-11 rounded-lg border bg-white px-2 py-2"
      >
        <option value="ko">한국어</option>
        <option value="en">English</option>
        <option value="ja">日本語</option>
        <option value="zh">中文</option>
      </select>
    </label>
  )
}
