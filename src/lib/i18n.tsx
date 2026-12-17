import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

export type Locale = 'ko' | 'en'
export const LOCALE_STORAGE_KEY = 'stay-concierge-locale'

export function detectLocale(
  stored: string | null,
  navigatorLanguage: string | undefined,
): Locale {
  if (stored === 'ko' || stored === 'en') return stored
  return navigatorLanguage?.toLowerCase().startsWith('ko') ? 'ko' : 'en'
}

const ko = {
  language: '언어',
  loadingGuide: '안내를 불러오는 중…',
  guideLoadFailed: '안내를 불러오지 못했어요',
  networkRetry: '네트워크를 확인하고 다시 시도해 주세요. 급한 일은 예약 플랫폼 메시지로 운영자에게 연락해 주세요.',
  retry: '다시 시도',
  guideUnavailable: '안내가 종료됐거나 아직 발행되지 않았어요',
  contactOperator: '숙소 운영자에게 예약 플랫폼 메시지로 문의해 주세요.',
  backToGuide: '안내로 돌아가기',
  product: '제품',
  referenceLink: '참고 링크 열기',
  watchVideo: '안내 동영상',
  resolvedQuestion: '이 안내로 해결됐나요?',
  resolvedThanks: '다행이에요. 응답해 주셔서 감사합니다.',
  resolved: '해결됐어요',
  unresolvedRequest: '해결 안 됐어요 · 도움 요청',
  emergency: '화재·가스 냄새·누수 등 긴급 상황에서는 안전한 곳으로 이동한 뒤 119와 운영자에게 연락하세요.',
  contentUnavailable: '이 안내는 공개되지 않았거나 삭제됐어요.',
  livingGuide: '생활 안내',
  frequentGuides: '자주 찾는 안내',
  helpRequest: '도움 요청',
  requestOperator: '운영자에게 요청하기',
  requestHint: '사진 첨부 가능, 접수 후 확인 링크를 드려요.',
  allGuides: '전체 안내',
  noGuides: '아직 공개된 안내가 없어요.',
  checkout: '퇴실',
  checkoutAction: '퇴실 체크·신고하기',
  checkoutHint: '체크리스트를 확인하고 퇴실을 알려 주세요.',
  feedback: '만족도',
  feedbackAction: '만족도 남기기',
  feedbackHint: '익명으로 남길 수 있어요.',
  requestTitle: '도움 요청',
  requestIntro: '회원가입 없이 접수할 수 있어요. 접수 후 비공개 확인 링크를 드립니다.',
  requestPlaceholder: '무엇이 불편한지 적어 주세요 (최대 1000자)',
  submitting: '접수 중…',
  submitRequest: '요청 접수하기',
  requestDone: '요청이 접수됐어요',
  myRequest: '내 요청',
  checkoutTitle: '퇴실 체크',
  feedbackTitle: '만족도',
  submit: '제출하기',
  thanks: '감사합니다',
} as const

export type MessageKey = keyof typeof ko

const en: Record<MessageKey, string> = {
  language: 'Language',
  loadingGuide: 'Loading the guide…',
  guideLoadFailed: 'Could not load the guide',
  networkRetry: 'Check your connection and try again. For urgent matters, contact the host through your booking platform.',
  retry: 'Try again',
  guideUnavailable: 'This guide has ended or has not been published yet',
  contactOperator: 'Please contact the host through your booking platform.',
  backToGuide: 'Back to guide',
  product: 'Product',
  referenceLink: 'Open reference link',
  watchVideo: 'Guide video',
  resolvedQuestion: 'Did this guide solve your problem?',
  resolvedThanks: 'Glad to hear it. Thank you for your response.',
  resolved: 'Yes, solved',
  unresolvedRequest: 'Not solved · Ask for help',
  emergency: 'In an emergency such as fire, gas smell, or flooding, move to a safe place and call 119 and the host.',
  contentUnavailable: 'This guide is not published or has been removed.',
  livingGuide: 'living guide',
  frequentGuides: 'Frequently used guides',
  helpRequest: 'Help request',
  requestOperator: 'Ask the host for help',
  requestHint: 'You can attach photos. You will receive a private status link.',
  allGuides: 'All guides',
  noGuides: 'No guides have been published yet.',
  checkout: 'Checkout',
  checkoutAction: 'Checkout checklist and report',
  checkoutHint: 'Review the checklist and let the host know you have checked out.',
  feedback: 'Feedback',
  feedbackAction: 'Leave feedback',
  feedbackHint: 'You can respond anonymously.',
  requestTitle: 'Help request',
  requestIntro: 'No sign-up is required. You will receive a private status link after submitting.',
  requestPlaceholder: 'Describe the problem (up to 1,000 characters)',
  submitting: 'Submitting…',
  submitRequest: 'Submit request',
  requestDone: 'Your request has been received',
  myRequest: 'My request',
  checkoutTitle: 'Checkout checklist',
  feedbackTitle: 'Feedback',
  submit: 'Submit',
  thanks: 'Thank you',
}

export const MESSAGES: Record<Locale, Record<MessageKey, string>> = { ko, en }

interface I18nValue {
  locale: Locale
  setLocale: (locale: Locale) => void
  t: (key: MessageKey) => string
}

const I18nContext = createContext<I18nValue>({
  locale: 'ko',
  setLocale: () => undefined,
  t: (key) => ko[key],
})

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() =>
    detectLocale(
      typeof localStorage === 'undefined' ? null : localStorage.getItem(LOCALE_STORAGE_KEY),
      typeof navigator === 'undefined' ? undefined : navigator.language,
    ),
  )
  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])
  const value = useMemo<I18nValue>(
    () => ({
      locale,
      setLocale: (next) => {
        localStorage.setItem(LOCALE_STORAGE_KEY, next)
        setLocaleState(next)
      },
      t: (key) => MESSAGES[locale][key],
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
      </select>
    </label>
  )
}
