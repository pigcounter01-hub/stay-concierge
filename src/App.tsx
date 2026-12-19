import { friendlyErrorMessage } from './lib/friendlyError'
import { onboardingProgress, onboardingSteps } from './lib/onboarding'
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react'
import {
  DEMO_CONTENTS_KEY,
  DEMO_PROPERTIES_KEY,
  loadDemoAccess,
  saveDemoAccess,
} from './lib/demoGuide'
import AuthPanel from './components/AuthPanel'
import TermsReconsentModal from './components/TermsReconsentModal'
import { isStaleReview, needsTermsReconsent, staleReviewAgeDays } from './lib/edgeCases'
import { LogoSymbol } from './components/Logo'
import OperatorShell, { OPERATOR_MENU_LABEL_KEYS, type OperatorMenu } from './components/OperatorShell'
import {
  BackToSummaryButton,
  MenuErrorBoundary,
  MenuLoadError,
  MenuLoading,
  NoPropertyNotice,
} from './components/OperatorMenuState'
import {
  menuFromHistoryState,
  OPERATOR_MENU_STORAGE_KEY,
  operatorMenuView,
  parseOperatorMenu,
  showsBackToSummary,
} from './lib/operatorMenu'
import { appRootUrl } from './lib/basePath'
import { Badge, SectionCard, StatCard } from './components/dashboardUi'
import { formatDateTime } from './lib/format'
import { requestTone } from './lib/dashboardTone'
import { messageText } from './lib/messageText'
import type { GuestRequest } from './lib/requests'
import PasswordInput from './components/PasswordInput'
import PropertyBasicsFields from './components/PropertyBasicsFields'
import {
  cleanPropertyBasics,
  DEFAULT_PROPERTY_BASICS,
  normalizePropertyBasics,
  validatePropertyBasics,
  type PropertyBasics,
} from './lib/propertyBasics'
import { TERMS_VERSION, isRecoveryHash, parseAuthHashError } from './lib/auth'
import {
  copyCoverPhoto,
  copyGuidePhoto,
  copyGuideVideo,
  deleteContent,
  EMPTY_PROPERTY_ACCESS,
  fetchContentTranslations,
  fetchPropertyAccess,
  saveContentTranslations,
  savePropertyAccess,
  type ContentTranslation,
  type PropertyAccess,
  type TranslationLocale,
  deleteCoverPhoto,
  deleteGuidePhoto,
  deleteGuideVideo,
  fetchContents,
  fetchMyCheckoutReports,
  fetchMyFeedback,
  fetchMyProfile,
  fetchMyRequests,
  fetchMyTermsVersion,
  fetchMyProperties,
  fetchMySubscription,
  fetchServiceRequests,
  type ServiceRequest,
  insertContents,
  insertProperty,
  reissuePropertyQr,
  saveContent,
  updateProperty,
  uploadCoverPhoto,
  uploadGuidePhoto,
  uploadGuideVideo,
} from './lib/api'
import {
  duplicateProperty,
  uniqueSlug,
  validateProperty,
  visibleProperties,
  type ContentItem,
  type Property,
  type PropertyType,
} from './lib/properties'
import { guideContentUrl, guideUrl, isPublicContent, parseRoute } from './lib/publicGuide'
import type { Role } from './lib/master'
import { appEnv, isSupabaseConfigured, supabase } from './lib/supabase'
import { APP_ENV_LABEL_KEYS } from './lib/env'
import { LanguageSwitcher, useI18n } from './lib/i18n'
import { validateVideoUrl } from './lib/media'
import { validateReferenceUrl } from './lib/security'
import { isFeatureEnabled } from './lib/features'
import {
  prepareCoverPhoto,
  prepareGuidePhoto,
  validateGuidePhotoFile,
} from './lib/guidePhoto'
import { validateGuideVideo } from './lib/guideVideo'
import { reportError } from './lib/errors'
import {
  MAX_COVER_PHOTOS,
  normalizeCoverPhotos,
  type CoverPhoto,
} from './lib/boardFeatures'
import { needsMfaStepUp } from './lib/mfa'
import Toast from './components/Toast'
import ListTruncatedNotice from './components/ListNotice'
import { guideCategoryLabel } from './lib/categories'
import { CHECKOUT_LIST_LIMIT, LIST_LIMIT } from './lib/listLimit'
import NewAlertToast from './components/NewAlertToast'
import { useNewAlerts } from './components/useNewAlerts'
import { cleaningAlertItems, type CleaningJob } from './lib/cleaning'
import { fetchCleaningJobs } from './lib/cleaningApi'
import {
  communityAlertItems,
  openHelpBadgeCount,
  type HelpPost,
  type MarketPost,
} from './lib/community'
import { fetchHelpPosts, fetchMarketPosts } from './lib/communityApi'
import {
  BRANCH_ALL,
  branchNameOf,
  defaultBranch,
  filterPropertiesByBranch,
  moveBranch,
  sortBranches,
  summarizeBranches,
  validateBranchName,
  type Branch,
  type BranchFilter,
} from './lib/branches'
import {
  assignPropertyBranch,
  deleteBranch,
  fetchMyBranches,
  insertBranch,
  renameBranch,
  saveBranchOrder,
} from './lib/branchesApi'
import BranchManager, { BranchFilterBar } from './components/BranchManager'
import type { CheckoutReport, Feedback } from './lib/checkout'
import {
  STICKY_SAVE_BAR_CLASS,
  scrollToElementById,
  scrollToFormAndFocus,
} from './lib/formUx'

const QrCode = lazy(() => import('./components/QrCode'))
const PublicGuidePage = lazy(() => import('./components/PublicGuidePage'))
const GuestRequestPages = lazy(() => import('./components/GuestRequestPage'))
const CheckoutPages = lazy(() => import('./components/CheckoutPage'))
const OperatorRequests = lazy(() => import('./components/OperatorRequests'))
const OperatorCheckout = lazy(() => import('./components/OperatorCheckout'))
const OperatorSettings = lazy(() => import('./components/OperatorSettings'))
const DeleteAccount = lazy(() => import('./components/DeleteAccount'))
const AdminPage = lazy(() => import('./components/AdminPage'))
const MasterPreviewPage = lazy(() => import('./components/MasterPreviewPage'))
const MfaSettings = lazy(() => import('./components/MfaSettings'))
const MfaChallenge = lazy(() => import('./components/MfaChallenge'))
const ReservationPage = lazy(() => import('./components/ReservationPage'))
const OperatorExtras = lazy(() => import('./components/OperatorExtras'))
const OperatorCleaning = lazy(() => import('./components/OperatorCleaning'))
const OperatorCommunity = lazy(() => import('./components/OperatorCommunity'))
const CleaningTaskPage = lazy(() => import('./components/CleaningTaskPage'))
const GuestExtrasPages = lazy(() =>
  import('./components/GuestExtras').then((m) => ({
    default: ({ kind, slug }: { kind: 'services' | 'myService'; slug: string }) =>
      kind === 'services' ? <m.ServicesPage slug={slug} /> : <m.MyServicePage slug={slug} />,
  })),
)

function PageFallback() {
  const { t } = useI18n()
  return (
    <main className="mx-auto max-w-xl px-4 py-10" aria-busy="true">
      <div className="h-6 w-40 animate-pulse rounded bg-neutral-200" />
      <div className="mt-4 h-24 animate-pulse rounded-xl bg-neutral-100" />
      <p className="mt-3 text-sm text-neutral-700">{t('loading')}</p>
    </main>
  )
}

function InstallButton() {
  const { t } = useI18n()
  const [promptEvent, setPromptEvent] = useState<Event & {
    prompt: () => Promise<void>
  } | null>(null)
  useEffect(() => {
    if (!isFeatureEnabled('pwaInstall')) return
    const handler = (event: Event) => {
      event.preventDefault()
      setPromptEvent(event as Event & { prompt: () => Promise<void> })
    }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])
  if (!promptEvent) return null
  return (
    <button
      type="button"
      onClick={() => {
        const event = promptEvent
        setPromptEvent(null)
        void event.prompt().catch(() => undefined)
      }}
      className="min-h-11 shrink-0 rounded-lg border px-3 py-2 text-sm font-semibold"
    >
      {t('installApp')}
    </button>
  )
}
import { CATEGORIES, createTemplateContents } from './lib/templates'
import {
  DEFAULT_CHECKOUT_ITEMS,
  parseCheckoutItemsText,
  validateReviewUrl,
} from './lib/checkout'

const TYPES: PropertyType[] = ['원룸', '오피스텔', '투룸', '레지던스']
const DEMO_BRANCHES_KEY = 'stay-concierge-demo-branches'

// 저장값(한국어)은 그대로 두고 표시 라벨만 번역한다.
const TYPE_LABEL_KEYS: Record<PropertyType, import('./lib/i18nCore').MessageKey> = {
  원룸: 'typeStudio',
  오피스텔: 'typeOfficetel',
  투룸: 'typeTwoRoom',
  레지던스: 'typeResidence',
}

function loadDemo<T>(key: string): T[] {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '[]') as T[]
  } catch {
    return []
  }
}

/** 데모 저장값에 5주차 필드가 없으면 기본값으로 채운다. */
function loadDemoProperties(): Property[] {
  return loadDemo<Property>(DEMO_PROPERTIES_KEY).map((p) => ({
    ...p,
    checkoutItems: p.checkoutItems?.length
      ? p.checkoutItems
      : [...DEFAULT_CHECKOUT_ITEMS],
    reviewUrl: p.reviewUrl ?? '',
    coverImageStoragePath: p.coverImageStoragePath ?? '',
    coverImageUrls: normalizeCoverPhotos({
      urls: p.coverImageUrls,
      storagePaths: p.coverImageStoragePaths,
      fallbackUrl: p.coverImageUrl,
      fallbackStoragePath: p.coverImageStoragePath,
    }).map((photo) => photo.url),
    coverImageStoragePaths: normalizeCoverPhotos({
      urls: p.coverImageUrls,
      storagePaths: p.coverImageStoragePaths,
      fallbackUrl: p.coverImageUrl,
      fallbackStoragePath: p.coverImageStoragePath,
    }).map((photo) => photo.storagePath),
  }))
}


export default function App() {
  const { t } = useI18n()
  const route = parseRoute(window.location.pathname)
  useEffect(() => {
    // 게스트 안내 제목은 PublicGuidePage가 숙소명으로 덮어쓴다.
    document.title =
      route.kind === 'admin' || route.kind === 'adminPreview' || route.kind === 'masterPreview'
        ? `${t('mstTitle')} · Stay Concierge`
        : route.kind === 'sample'
          ? `${t('sampleBadge')} · Stay Concierge`
          : route.kind === 'notFound'
            ? `${t('pageNotFoundTitle')} · Stay Concierge`
            : 'Stay Concierge'
  }, [route.kind, t])
  let page: import('react').ReactNode
  if (route.kind === 'sample') page = <PublicGuidePage slug="sample" sample />
  else if (route.kind === 'masterPreview' || route.kind === 'adminPreview') {
    page = <MasterPreviewPage />
  } else if (route.kind === 'admin') page = <AdminPage />
  else if (route.kind === 'guide') page = <PublicGuidePage slug={route.slug} />
  else if (route.kind === 'guideContent') {
    page = <PublicGuidePage slug={route.slug} contentId={route.contentId} />
  } else if (route.kind === 'requestForm' || route.kind === 'myRequest') {
    page = (
      <GuestRequestPages
        kind={route.kind}
        slug={route.slug}
      />
    )
  } else if (route.kind === 'checkout' || route.kind === 'feedback') {
    page = <CheckoutPages kind={route.kind} slug={route.slug} />
  } else if (route.kind === 'stay') {
    page = <ReservationPage slug={route.slug} />
  } else if (route.kind === 'cleaning') {
    page = <CleaningTaskPage />
  } else if (route.kind === 'services' || route.kind === 'myService') {
    page = <GuestExtrasPages kind={route.kind} slug={route.slug} />
  } else if (route.kind === 'notFound') page = <NotFoundPage />
  else page = <OperatorApp />
  return (
    <>
      <OfflineBanner />
      <Suspense fallback={<PageFallback />}>{page}</Suspense>
    </>
  )
}

function NotFoundPage() {
  const { t } = useI18n()
  return (
    <main className="mx-auto max-w-xl px-4 py-10">
      <div className="flex items-center justify-between gap-3">
        <LogoSymbol className="h-6 w-auto text-black" />
        <LanguageSwitcher />
      </div>
      <h1 className="mt-8 text-2xl font-extrabold tracking-tight text-neutral-950 break-words">
        {t('pageNotFoundTitle')}
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-neutral-700 break-words">
        {t('pageNotFoundBody')}
      </p>
      <a
        href={appRootUrl(window.location.origin)}
        className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white"
      >
        {t('goToHome')}
      </a>
    </main>
  )
}

function OfflineBanner() {
  const { t } = useI18n()
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  if (online) return null
  return (
    <p role="alert" className="sticky top-0 z-50 mx-auto mt-4 max-w-3xl rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-800 shadow">
      {t('offlineNotice')}
    </p>
  )
}

function OnboardingChecklist({
  userId,
  propertyCount,
  publicGuideCount,
  published,
}: {
  userId: string
  propertyCount: number
  publicGuideCount: number
  published: boolean
}) {
  const { t, locale } = useI18n()
  // 닫음 상태는 계정별로 둔다. 같은 브라우저의 다른 계정 온보딩을 숨기지 않는다.
  const dismissedKey = `stay-concierge-onboarding-dismissed:${userId}`
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(dismissedKey) === '1'
    } catch {
      return false
    }
  })
  const steps = onboardingSteps({ propertyCount, publicGuideCount, published }, locale)
  const progress = onboardingProgress(steps)
  if (dismissed || progress.complete) return null
  return (
    <section aria-label={t('gettingStarted')} className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-extrabold tracking-tight text-neutral-950">{t('gettingStarted')} ({progress.doneCount}/{progress.total})</h2>
        <button
          type="button"
          onClick={() => {
            try {
              localStorage.setItem(dismissedKey, '1')
            } catch {
              // 저장소가 막혀 있어도 닫기는 동작한다.
            }
            setDismissed(true)
          }}
          className="min-h-11 rounded-lg px-3 py-2 text-sm font-semibold text-neutral-600"
        >
          {t('close')}
        </button>
      </div>
      <ol className="mt-2 space-y-2">
        {steps.map((step, i) => (
          <li key={step.id} className="flex gap-2 text-sm">
            <span aria-hidden="true">{step.done ? '✓' : `${i + 1}.`}</span>
            <span>
              <span className={step.done ? 'text-neutral-500 line-through' : 'font-semibold'}>
                {step.label}
              </span>
              {!step.done && progress.next?.id === step.id && (
                <span className="block text-neutral-600">{step.hint}</span>
              )}
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

function OperatorApp() {
  const { t, locale } = useI18n()
  const errorMessage = useCallback((e: unknown) => friendlyErrorMessage(e, locale), [locale])
  const [userId, setUserId] = useState<string | null>(null)
  const [userEmail, setUserEmail] = useState('')
  const [recovery, setRecovery] = useState(() => isRecoveryHash(window.location.hash))
  const [authMessage] = useState(() => parseAuthHashError(window.location.hash, locale) ?? '')
  const [properties, setProperties] = useState<Property[]>(() =>
    isSupabaseConfigured ? [] : loadDemoProperties(),
  )
  const [contents, setContents] = useState<ContentItem[]>(() =>
    isSupabaseConfigured ? [] : loadDemo<ContentItem>(DEMO_CONTENTS_KEY),
  )
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [branches, setBranches] = useState<Branch[]>(() =>
    isSupabaseConfigured ? [] : loadDemo<Branch>(DEMO_BRANCHES_KEY),
  )
  const [branchFilter, setBranchFilter] = useState<BranchFilter>(BRANCH_ALL)
  const [formBranchId, setFormBranchId] = useState('')
  const [editing, setEditing] = useState<Property | null>(null)
  const [name, setName] = useState('')
  const [type, setType] = useState<PropertyType>('원룸')
  const [contactGuide, setContactGuide] = useState('')
  const [basics, setBasics] = useState<PropertyBasics>({ ...DEFAULT_PROPERTY_BASICS })
  // 대표사진 초안: 기존 사진(url/path)과 새로 고른 파일(file/preview)을
  // 한 목록으로 다룬다. 첫 장이 대표 사진이다.
  const [coverDrafts, setCoverDrafts] = useState<
    Array<CoverPhoto & { key: string; file?: File }>
  >([])
  const [coverPhotoStatus, setCoverPhotoStatus] = useState('')
  const [reviewUrl, setReviewUrl] = useState('')
  const [checkoutItemsText, setCheckoutItemsText] = useState(
    DEFAULT_CHECKOUT_ITEMS.join('\n'),
  )
  const [useTemplate, setUseTemplate] = useState(true)
  const [access, setAccess] = useState<PropertyAccess>({ ...EMPTY_PROPERTY_ACCESS })
  // 출입 정보를 불러오지 못했으면 저장 때 빈 값으로 덮어쓰지 않는다.
  const [accessLoaded, setAccessLoaded] = useState(true)
  const [message, setMessage] = useState('')
  // 숙소 폼 근처(하단 고정 저장 바)에 보여주는 인라인 알림.
  // 페이지 위쪽 메시지만으로는 긴 폼 아래에서 결과를 못 본다.
  const [propertyFormNotice, setPropertyFormNotice] = useState('')
  const propertyFormRef = useRef<HTMLFormElement>(null)
  const propertyNameRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [publishConfirmed, setPublishConfirmed] = useState(false)
  const [role, setRole] = useState<Role | null>(null)
  const [suspendedReason, setSuspendedReason] = useState<string | null>(null)
  const [mfaRequired, setMfaRequired] = useState<boolean | null>(null)
  // 새로고침 후에도 보던 메뉴를 유지한다.
  const [opMenu, setOpMenu] = useState<OperatorMenu>(() => {
    // 관리자 화면의 MFA 설정 링크(#mfa-settings)로 오면 설정 메뉴를 연다.
    if (window.location.hash === '#mfa-settings') return 'settings'
    try {
      return parseOperatorMenu(sessionStorage.getItem(OPERATOR_MENU_STORAGE_KEY))
    } catch {
      return 'summary'
    }
  })
  const [summaryRequests, setSummaryRequests] = useState<GuestRequest[]>([])
  const [summaryCheckouts, setSummaryCheckouts] = useState<CheckoutReport[]>([])
  const [summaryFeedback, setSummaryFeedback] = useState<Feedback[]>([])
  const [summaryServiceRequests, setSummaryServiceRequests] = useState<ServiceRequest[]>([])
  const [summaryCleaning, setSummaryCleaning] = useState<CleaningJob[]>([])
  const [summaryHelpPosts, setSummaryHelpPosts] = useState<HelpPost[]>([])
  const [summaryMarketPosts, setSummaryMarketPosts] = useState<MarketPost[]>([])
  const [checkoutPending, setCheckoutPending] = useState(0)
  const [feedbackAverage, setFeedbackAverage] = useState<number | null>(null)
  const [propertiesError, setPropertiesError] = useState('')
  const [summaryError, setSummaryError] = useState('')
  const [propertyLimit, setPropertyLimit] = useState<number | null>(null)
  // undefined: 아직 모름(조회 전/실패) — 모달을 띄우지 않는다.
  const [termsVersion, setTermsVersion] = useState<string | null | undefined>(
    undefined,
  )

  useEffect(() => {
    try {
      sessionStorage.setItem(OPERATOR_MENU_STORAGE_KEY, opMenu)
    } catch {
      // 저장 못 해도 메뉴 이동 자체는 동작한다.
    }
  }, [opMenu])

  // 메뉴를 바꾸면 새 화면 맨 위부터 보여준다.
  // (아래쪽에서 누른 뒤 스크롤이 남아 폼을 못 찾는 문제 방지)
  const firstMenuRender = useRef(true)
  useEffect(() => {
    if (firstMenuRender.current) {
      firstMenuRender.current = false
      return
    }
    window.scrollTo({ top: 0 })
  }, [opMenu])

  // 브라우저 뒤로/앞으로가 운영자 메뉴 이동을 따라가게 한다.
  // URL은 바꾸지 않아 인증 해시·새로고침 메뉴 유지와 충돌하지 않는다.
  const menuFromHistory = useRef(false)
  const firstHistorySync = useRef(true)
  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      menuFromHistory.current = true
      setOpMenu(menuFromHistoryState(event.state))
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])
  useEffect(() => {
    if (menuFromHistory.current) {
      menuFromHistory.current = false
      firstHistorySync.current = false
      return
    }
    if (firstHistorySync.current) {
      firstHistorySync.current = false
      window.history.replaceState({ opMenu }, '')
      return
    }
    if (menuFromHistoryState(window.history.state) !== opMenu) {
      window.history.pushState({ opMenu }, '')
    }
  }, [opMenu])

  const demo = !isSupabaseConfigured

  useEffect(() => {
    if (!supabase) return
    void supabase.auth.getSession().then(({ data }) => {
      setUserId(data.session?.user.id ?? null)
      setUserEmail(data.session?.user.email ?? '')
    })
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      setUserId(session?.user.id ?? null)
      setUserEmail(session?.user.email ?? '')
      // 재설정 링크로 돌아오면 세션이 생겨도 새 비밀번호 화면을 먼저 보여준다.
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  // MFA 등록 계정은 세션이 생길 때마다 aal2 승급이 필요한지 확인한다.
  useEffect(() => {
    if (!userId || demo || recovery) {
      setMfaRequired(false)
      return
    }
    let cancelled = false
    needsMfaStepUp()
      .then((required) => {
        if (!cancelled) setMfaRequired(required)
      })
      .catch(() => {
        // 확인 실패 시 막는 쪽으로 둔다.
        if (!cancelled) setMfaRequired(true)
      })
    return () => {
      cancelled = true
    }
  }, [userId, demo, recovery])

  useEffect(() => {
    if (demo) localStorage.setItem(DEMO_PROPERTIES_KEY, JSON.stringify(properties))
  }, [demo, properties])

  useEffect(() => {
    if (demo) localStorage.setItem(DEMO_CONTENTS_KEY, JSON.stringify(contents))
  }, [demo, contents])

  useEffect(() => {
    if (demo) localStorage.setItem(DEMO_BRANCHES_KEY, JSON.stringify(branches))
  }, [demo, branches])

  const reloadProperties = useCallback(async (uid: string) => {
    if (!isSupabaseConfigured) return
    setLoading(true)
    setPropertiesError('')
    try {
      const rows = await fetchMyProperties(uid)
      setProperties(rows)
      // 지점 마이그레이션 적용 전이면 지점 없이도 화면이 동작하게 한다.
      const branchRows = await fetchMyBranches(uid).catch(() => [] as Branch[])
      setBranches(branchRows)
      setSelectedId((prev) => prev ?? rows[0]?.id ?? null)
    } catch (e) {
      // 숙소 0개로 오인하지 않게 실패를 따로 남겨 오류+재시도를 보여준다.
      setPropertiesError(errorMessage(e))
      setMessage(t('loadPropertiesFailed', { error: errorMessage(e) }))
    } finally {
      setLoading(false)
    }
  }, [t, errorMessage])

  useEffect(() => {
    if (userId && isSupabaseConfigured) void reloadProperties(userId)
  }, [userId, reloadProperties])

  useEffect(() => {
    if (!userId || !isSupabaseConfigured) {
      setPropertyLimit(null)
      return
    }
    let cancelled = false
    fetchMySubscription(userId)
      .then((sub) => {
        if (!cancelled) setPropertyLimit(sub?.propertyLimit ?? null)
      })
      .catch(() => {
        // 한도 조회 실패 시 서버 트리거가 최종 강제하므로 등록을 막지 않는다.
        if (!cancelled) setPropertyLimit(null)
      })
    return () => {
      cancelled = true
    }
  }, [userId])

  useEffect(() => {
    if (!userId || !isSupabaseConfigured) {
      setRole(null)
      return
    }
    let cancelled = false
    fetchMyProfile(userId)
      .then((profile) => {
        if (cancelled) return
        setRole(profile?.role ?? 'operator')
        setSuspendedReason(
          profile?.suspendedAt ? profile.suspensionReason || t('policyViolation') : null,
        )
      })
      .catch(() => {
        if (!cancelled) setRole('operator')
      })
    return () => {
      cancelled = true
    }
  }, [userId, t])

  // 로그인 후 약관 버전이 바뀌었으면 재동의 모달을 띄운다.
  useEffect(() => {
    if (!userId || demo || recovery) {
      setTermsVersion(undefined)
      return
    }
    let cancelled = false
    fetchMyTermsVersion(userId)
      .then((version) => {
        if (!cancelled) setTermsVersion(version)
      })
      .catch(() => {
        // 조회 실패 시 화면을 막지 않는다. 다음 로그인 때 다시 확인한다.
        if (!cancelled) setTermsVersion(undefined)
      })
    return () => {
      cancelled = true
    }
  }, [userId, demo, recovery])

  const mine = useMemo(
    () => (userId ? visibleProperties(userId, properties) : []),
    [userId, properties],
  )
  const mineFiltered = useMemo(
    () => filterPropertiesByBranch(mine, branchFilter),
    [mine, branchFilter],
  )
  const branchSummaries = useMemo(
    () => summarizeBranches(branches, mine, summaryRequests, summaryCleaning),
    [branches, mine, summaryRequests, summaryCleaning],
  )
  const mineIdsKey = mine.map((p) => p.id).join(',')
  const reloadSummary = useCallback(async () => {
    if (demo || !userId || !mineIdsKey) return
    const ids = mineIdsKey.split(',')
    try {
      const [requests, checkouts, feedback, serviceRequests] = await Promise.all([
        fetchMyRequests(ids),
        fetchMyCheckoutReports(ids),
        fetchMyFeedback(ids),
        fetchServiceRequests(ids),
      ])
      // 청소 마이그레이션 적용 전이면 조회가 실패할 수 있어 요약 전체를 막지 않는다.
      const cleaning = await fetchCleaningJobs(ids).catch(() => [] as CleaningJob[])
      // 커뮤니티도 마이그레이션 적용 전이면 실패할 수 있어 강조만 건너뛴다.
      const [helpPosts, marketPosts] = await Promise.all([
        fetchHelpPosts().catch(() => [] as HelpPost[]),
        fetchMarketPosts().catch(() => [] as MarketPost[]),
      ])
      // 검수 방치(3일+) 안내를 요약에서 세려면 전체 숙소 안내가 필요하다.
      const allContents = await Promise.all(
        ids.map((id) => fetchContents(id).catch(() => null)),
      )
      if (allContents.every((rows) => rows !== null)) {
        setContents((prev) => [
          ...prev.filter((c) => !ids.includes(c.propertyId)),
          ...allContents.flatMap((rows) => rows ?? []),
        ])
      }
      setSummaryRequests(requests)
      setSummaryCheckouts(checkouts)
      setSummaryFeedback(feedback)
      setSummaryServiceRequests(serviceRequests)
      setSummaryCleaning(cleaning)
      setSummaryHelpPosts(helpPosts)
      setSummaryMarketPosts(marketPosts)
      setCheckoutPending(checkouts.filter((c) => c.status === 'reported').length)
      setFeedbackAverage(
        feedback.length
          ? feedback.reduce((sum, f) => sum + f.overallScore, 0) / feedback.length
          : null,
      )
      setSummaryError('')
    } catch (e) {
      // 요약 조회 실패가 운영 화면 전체를 막지 않게, 요약 안에 오류+재시도만 보여준다.
      setSummaryError(errorMessage(e))
    }
  }, [demo, userId, mineIdsKey, errorMessage])
  useEffect(() => {
    void reloadSummary()
  }, [reloadSummary])

  // 새 도움 요청·퇴실·부가서비스 신청을 30초마다 확인해 메뉴를 강조한다.
  // 화면이 숨겨져 있으면 쉬어 과부하를 막는다.
  useEffect(() => {
    if (demo || !userId) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void reloadSummary()
    }, 30000)
    return () => window.clearInterval(timer)
  }, [demo, userId, reloadSummary])

  const alertItems = useMemo(
    () => ({
      summary: [],
      properties: [],
      requests: summaryRequests,
      // 새 커뮤니티 글(내 글 제외 모집 중)이 메뉴 강조·토스트 대상이다.
      community: communityAlertItems(summaryHelpPosts, summaryMarketPosts),
      checkout: [...summaryCheckouts, ...summaryFeedback],
      // 새 청소 완료 제출은 제출 시각 기준으로 메뉴를 강조한다.
      cleaning: cleaningAlertItems(summaryCleaning),
      extras: summaryServiceRequests,
      settings: [],
    }),
    [
      summaryRequests,
      summaryCheckouts,
      summaryFeedback,
      summaryServiceRequests,
      summaryCleaning,
      summaryHelpPosts,
      summaryMarketPosts,
    ],
  )
  const {
    newCounts: opNewCounts,
    alert: opAlert,
    dismissAlert: dismissOpAlert,
  } = useNewAlerts({
    scope: userId ? `operator:${userId}` : '',
    itemsBySection: alertItems,
    activeSection: opMenu,
    enabled: Boolean(userId) && !demo,
  })

  const selected = mine.find((p) => p.id === selectedId) ?? null
  const selectedContents = useMemo(
    () =>
      contents
        .filter((c) => c.propertyId === selectedId)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [contents, selectedId],
  )

  useEffect(() => {
    if (!selectedId || !isSupabaseConfigured || !userId) return
    let cancelled = false
    setLoading(true)
    fetchContents(selectedId)
      .then((rows) => {
        if (cancelled) return
        setContents((prev) => [
          ...prev.filter((c) => c.propertyId !== selectedId),
          ...rows,
        ])
      })
      .catch((e: unknown) => {
        if (!cancelled) setMessage(t('loadGuidesFailed', { error: errorMessage(e) }))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedId, userId, t, errorMessage])

  function clearCoverDrafts() {
    setCoverDrafts((prev) => {
      prev.forEach((draft) => {
        if (draft.file) URL.revokeObjectURL(draft.url)
      })
      return []
    })
    setCoverPhotoStatus('')
  }

  function resetPropertyForm() {
    setEditing(null)
    setFormBranchId(defaultBranch(branches)?.id ?? '')
    setAccess({ ...EMPTY_PROPERTY_ACCESS })
    setAccessLoaded(true)
    setName('')
    setContactGuide('')
    setBasics({ ...DEFAULT_PROPERTY_BASICS })
    setReviewUrl('')
    setCheckoutItemsText(DEFAULT_CHECKOUT_ITEMS.join('\n'))
    clearCoverDrafts()
  }

  function handleCoverPhotoSelect(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length === 0) return
    if (demo) {
      setPropertyFormNotice(t('demoCoverUploadUnavailable'))
      return
    }
    const room = MAX_COVER_PHOTOS - coverDrafts.length
    if (room <= 0) {
      setPropertyFormNotice(t('coverPhotoLimit', { max: MAX_COVER_PHOTOS }))
      return
    }
    const accepted: Array<CoverPhoto & { key: string; file: File }> = []
    for (const file of files.slice(0, room)) {
      const error = validateGuidePhotoFile(file, 'original', locale)
      if (error) {
        accepted.forEach((draft) => URL.revokeObjectURL(draft.url))
        setPropertyFormNotice(error)
        return
      }
      accepted.push({
        key: crypto.randomUUID(),
        url: URL.createObjectURL(file),
        storagePath: '',
        file,
      })
    }
    setCoverDrafts((prev) => [...prev, ...accepted].slice(0, MAX_COVER_PHOTOS))
    setCoverPhotoStatus(
      files.length > room
        ? t('coverPhotoPartialAdded', { max: MAX_COVER_PHOTOS, count: room })
        : t('photoUploadOnSave'),
    )
  }

  function removeCoverDraft(key: string) {
    setCoverDrafts((prev) => {
      const target = prev.find((draft) => draft.key === key)
      if (target?.file) URL.revokeObjectURL(target.url)
      return prev.filter((draft) => draft.key !== key)
    })
    setCoverPhotoStatus(t('coverListAppliedOnSave'))
  }

  function makeCoverFirst(key: string) {
    setCoverDrafts((prev) => {
      const target = prev.find((draft) => draft.key === key)
      if (!target) return prev
      return [target, ...prev.filter((draft) => draft.key !== key)]
    })
  }

  async function cleanupCoverPhoto(path: string): Promise<boolean> {
    if (!path || demo) return true
    const ok = await deleteCoverPhoto(path)
    if (!ok) {
      void reportError(
        'cover_photo_cleanup_failed',
        new Error('이전 대표사진 파일을 정리하지 못했습니다.'),
      )
    }
    return ok
  }


  // 지점 생성·이름 변경·순서·삭제. 데모는 localStorage 상태만 바꾼다.
  async function createBranch(name: string): Promise<boolean> {
    if (!userId || busy) return false
    const error = validateBranchName(name, branches, null, locale)
    if (error) {
      setMessage(error)
      return false
    }
    const branch: Branch = {
      id: crypto.randomUUID(),
      ownerId: userId,
      name: name.trim(),
      sortOrder: branches.length,
      isDefault: branches.length === 0,
      createdAt: new Date().toISOString(),
    }
    setBusy(true)
    try {
      const saved = demo ? branch : await insertBranch(branch)
      setBranches((prev) => sortBranches([...prev, saved]))
      setMessage(t('brnCreated'))
      return true
    } catch (e) {
      setMessage(t('brnSaveFailed', { message: errorMessage(e) }))
      return false
    } finally {
      setBusy(false)
    }
  }

  async function renameBranchHandler(branch: Branch, name: string): Promise<boolean> {
    if (busy) return false
    const error = validateBranchName(name, branches, branch.id, locale)
    if (error) {
      setMessage(error)
      return false
    }
    setBusy(true)
    try {
      const saved = demo
        ? { ...branch, name: name.trim() }
        : await renameBranch({ ...branch, name })
      setBranches((prev) => prev.map((b) => (b.id === saved.id ? saved : b)))
      setMessage(t('brnRenamed'))
      return true
    } catch (e) {
      setMessage(t('brnSaveFailed', { message: errorMessage(e) }))
      return false
    } finally {
      setBusy(false)
    }
  }

  async function moveBranchHandler(branch: Branch, direction: -1 | 1) {
    if (busy) return
    const changed = moveBranch(branches, branch.id, direction)
    if (changed.length === 0) return
    const next = sortBranches(
      branches.map((b) => changed.find((c) => c.id === b.id) ?? b),
    )
    setBranches(next)
    if (demo) return
    try {
      await saveBranchOrder(changed)
    } catch (e) {
      setMessage(t('brnSaveFailed', { message: errorMessage(e) }))
      if (userId) void reloadProperties(userId)
    }
  }

  async function deleteBranchHandler(branch: Branch) {
    if (busy) return
    if (branch.isDefault) {
      setMessage(t('brnDeleteDefaultBlocked'))
      return
    }
    if (!window.confirm(t('brnDeleteConfirm', { name: branch.name }))) return
    setBusy(true)
    try {
      if (!demo) await deleteBranch(branch)
      const fallback = defaultBranch(branches.filter((b) => b.id !== branch.id))
      setBranches((prev) => prev.filter((b) => b.id !== branch.id))
      // 소속 숙소는 기본 지점으로 옮긴다(서버도 같은 규칙).
      setProperties((prev) =>
        prev.map((p) =>
          p.branchId === branch.id ? { ...p, branchId: fallback?.id ?? null } : p,
        ),
      )
      if (branchFilter === branch.id) setBranchFilter(BRANCH_ALL)
      setMessage(t('brnDeleted'))
    } catch (e) {
      setMessage(t('brnSaveFailed', { message: errorMessage(e) }))
    } finally {
      setBusy(false)
    }
  }

  async function assignBranchHandler(property: Property, branchId: string) {
    if (!userId || busy) return
    const next = branchId || null
    setBusy(true)
    try {
      if (!demo) await assignPropertyBranch(property.id, userId, next)
      setProperties((prev) =>
        prev.map((p) => (p.id === property.id ? { ...p, branchId: next } : p)),
      )
    } catch (e) {
      setMessage(t('brnSaveFailed', { message: errorMessage(e) }))
    } finally {
      setBusy(false)
    }
  }

  async function saveProperty(e: FormEvent) {
    e.preventDefault()
    if (!userId || busy) return
    const error =
      validateProperty({ name }, locale) ??
      validatePropertyBasics(basics, locale) ??
      validateReviewUrl(reviewUrl, locale)
    if (error) {
      // 저장 바 근처에 보여주고, 숙소 이름 문제면 그 칸으로 데려간다.
      setPropertyFormNotice(error)
      if (!name.trim()) {
        scrollToFormAndFocus(propertyFormRef.current, propertyNameRef.current)
      }
      return
    }
    if (!editing && !demo && propertyLimit !== null && mine.length >= propertyLimit) {
      setPropertyFormNotice(t('propertyLimitReached', { limit: propertyLimit }))
      return
    }
    const cleanedBasics = cleanPropertyBasics(basics)
    const hasNewCoverPhoto = coverDrafts.some((draft) => draft.file)
    if (hasNewCoverPhoto && demo) {
      setPropertyFormNotice(t('demoCoverUploadUnavailable'))
      return
    }
    const oldCoverPhotos = editing
      ? normalizeCoverPhotos({
          urls: editing.coverImageUrls,
          storagePaths: editing.coverImageStoragePaths,
          fallbackUrl: editing.coverImageUrl,
          fallbackStoragePath: editing.coverImageStoragePath,
        })
      : []
    // 업로드 정책은 숙소 행이 있어야 열리므로 먼저 숙소를 저장한다.
    // 새 사진을 올리는 동안에는 기존 사진 목록을 그대로 둬서 실패해도 깨지지 않는다.
    const baseCoverPhotos: CoverPhoto[] = hasNewCoverPhoto
      ? oldCoverPhotos
      : coverDrafts.map(({ url, storagePath }) => ({ url, storagePath }))
    const baseCoverFields = {
      coverImageUrl: baseCoverPhotos[0]?.url ?? '',
      coverImageStoragePath: baseCoverPhotos[0]?.storagePath ?? '',
      coverImageUrls: baseCoverPhotos.map((photo) => photo.url),
      coverImageStoragePaths: baseCoverPhotos.map((photo) => photo.storagePath),
    }
    setBusy(true)
    setMessage('')
    setPropertyFormNotice('')
    setCoverPhotoStatus(hasNewCoverPhoto ? t('savingProperty') : coverPhotoStatus)
    let saved: Property
    let insertedProperty: Property | null = null
    let templateCount: number | null = null
    try {
      if (editing) {
        const updated: Property = {
          ...editing,
          branchId: formBranchId || editing.branchId || null,
          name: name.trim(),
          type,
          contactGuide,
          basics: cleanedBasics,
          ...baseCoverFields,
          reviewUrl: reviewUrl.trim(),
          checkoutItems: parseCheckoutItemsText(checkoutItemsText),
        }
        saved = demo ? updated : await updateProperty(updated)
      } else {
        const property: Property = {
          id: crypto.randomUUID(),
          ownerId: userId,
          branchId: formBranchId || defaultBranch(branches)?.id || null,
          name: name.trim(),
          type,
          publicSlug: uniqueSlug(name, properties.map((p) => p.publicSlug)),
          contactGuide,
          basics: cleanedBasics,
          ...baseCoverFields,
          published: false,
          isActive: true,
          createdAt: new Date().toISOString(),
          reviewUrl: reviewUrl.trim(),
          checkoutItems: parseCheckoutItemsText(checkoutItemsText),
        }
        saved = demo ? property : await insertProperty(property)
        insertedProperty = saved
        if (useTemplate) {
          const drafts = createTemplateContents(type, saved.id, () => crypto.randomUUID())
          const inserted = demo ? drafts : await insertContents(drafts)
          setContents((prev) => [...prev, ...inserted])
          templateCount = inserted.length
        }
      }
    } catch (err) {
      // 입력값과 선택한 사진은 그대로 두고 오류만 알린다.
      setCoverPhotoStatus('')
      if (insertedProperty) {
        // 숙소는 이미 생겼다. 재시도가 중복 숙소를 만들지 않게 수정 모드로 전환한다.
        const partial = insertedProperty
        setProperties((prev) =>
          prev.some((p) => p.id === partial.id) ? prev : [...prev, partial],
        )
        setSelectedId(partial.id)
        setEditing(partial)
        setPropertyFormNotice(
          t('propertySavedPartialRetry', { error: errorMessage(err) }),
        )
      } else {
        setPropertyFormNotice(t('saveFailed', { error: errorMessage(err) }))
      }
      setBusy(false)
      return
    }

    setProperties((prev) =>
      prev.some((p) => p.id === saved.id)
        ? prev.map((p) => (p.id === saved.id ? saved : p))
        : [...prev, saved],
    )
    setSelectedId(saved.id)

    let accessSuffix = ''
    if (accessLoaded) {
      try {
        if (demo) saveDemoAccess(saved.id, access)
        else await savePropertyAccess(saved.id, access)
      } catch (err) {
        accessSuffix = t('accessSaveFailedSuffix', { error: errorMessage(err) })
      }
    }

    try {
      let cleanupOk = true
      if (hasNewCoverPhoto) {
        const uploadedPaths: string[] = []
        try {
          const finalPhotos: CoverPhoto[] = []
          for (const draft of coverDrafts) {
            if (!draft.file) {
              finalPhotos.push({ url: draft.url, storagePath: draft.storagePath })
              continue
            }
            setCoverPhotoStatus(
              t('coverUploading', {
                current: finalPhotos.length + 1,
                total: coverDrafts.length,
              }),
            )
            const prepared = await prepareCoverPhoto(draft.file)
            const uploaded = await uploadCoverPhoto({
              ownerId: saved.ownerId,
              propertyId: saved.id,
              file: prepared,
            })
            uploadedPaths.push(uploaded.coverImageStoragePath)
            finalPhotos.push({
              url: uploaded.coverImageUrl,
              storagePath: uploaded.coverImageStoragePath,
            })
          }
          saved = await updateProperty({
            ...saved,
            coverImageUrl: finalPhotos[0]?.url ?? '',
            coverImageStoragePath: finalPhotos[0]?.storagePath ?? '',
            coverImageUrls: finalPhotos.map((photo) => photo.url),
            coverImageStoragePaths: finalPhotos.map((photo) => photo.storagePath),
          })
          setProperties((prev) => prev.map((p) => (p.id === saved.id ? saved : p)))
          const keptPaths = new Set(finalPhotos.map((photo) => photo.storagePath))
          for (const old of oldCoverPhotos) {
            if (old.storagePath && !keptPaths.has(old.storagePath)) {
              cleanupOk = (await cleanupCoverPhoto(old.storagePath)) && cleanupOk
            }
          }
        } catch (err) {
          // 숙소에 연결되지 않은 새 파일은 남기지 않는다.
          for (const path of uploadedPaths) await cleanupCoverPhoto(path)
          throw err
        }
      } else {
        const keptPaths = new Set(baseCoverPhotos.map((photo) => photo.storagePath))
        for (const old of oldCoverPhotos) {
          if (old.storagePath && !keptPaths.has(old.storagePath)) {
            cleanupOk = (await cleanupCoverPhoto(old.storagePath)) && cleanupOk
          }
        }
      }
      const wasEditing = Boolean(editing)
      if (accessSuffix) {
        // 출입 정보만 실패하면 입력값을 남겨 다시 저장으로 재시도하게 한다.
        setEditing(saved)
        setPropertyFormNotice(
          t('propertySavedPartialRetry', { error: accessSuffix }),
        )
      } else {
        resetPropertyForm()
        setPropertyFormNotice(
          cleanupOk
            ? templateCount !== null
              ? t('propertyRegisteredWithTemplates', { count: templateCount })
              : wasEditing
                ? t('propertyEdited')
                : t('propertyRegistered')
            : t('propertySavedCoverCleanupFailed'),
        )
      }
    } catch (err) {
      // 숙소 본문은 이미 저장됐고 선택한 사진은 그대로 둬서 다시 저장하면 재시도된다.
      setEditing(saved)
      setCoverPhotoStatus(t('coverSaveFailedRetry'))
      setPropertyFormNotice(t('propertySavedCoverFailed', { error: errorMessage(err) }))
    } finally {
      setBusy(false)
    }
  }

  function startEdit(p: Property) {
    setEditing(p)
    setFormBranchId(p.branchId ?? defaultBranch(branches)?.id ?? '')
    setName(p.name)
    setType(p.type)
    setContactGuide(p.contactGuide)
    setBasics(normalizePropertyBasics(p.basics))
    clearCoverDrafts()
    setCoverDrafts(
      normalizeCoverPhotos({
        urls: p.coverImageUrls,
        storagePaths: p.coverImageStoragePaths,
        fallbackUrl: p.coverImageUrl,
        fallbackStoragePath: p.coverImageStoragePath,
      }).map((photo) => ({ ...photo, key: crypto.randomUUID() })),
    )
    setReviewUrl(p.reviewUrl ?? '')
    setCheckoutItemsText(
      (p.checkoutItems?.length ? p.checkoutItems : DEFAULT_CHECKOUT_ITEMS).join('\n'),
    )
    if (demo) {
      setAccess(loadDemoAccess(p.id))
      setAccessLoaded(true)
    } else {
      setAccess({ ...EMPTY_PROPERTY_ACCESS })
      setAccessLoaded(false)
      fetchPropertyAccess(p.id)
        .then((loaded) => {
          setAccess(loaded)
          setAccessLoaded(true)
        })
        .catch((err: unknown) => {
          setPropertyFormNotice(t('accessLoadFailed', { error: errorMessage(err) }))
        })
    }
    // 목록에서 눌렀으면 폼(화면 위쪽)으로 데려가 저장 버튼을 찾게 한다.
    setPropertyFormNotice('')
    scrollToFormAndFocus(propertyFormRef.current, propertyNameRef.current)
  }

  async function duplicate(p: Property) {
    if (busy) return
    if (!demo && propertyLimit !== null && mine.length >= propertyLimit) {
      setMessage(t('propertyLimitReached', { limit: propertyLimit }))
      return
    }
    setBusy(true)
    setMessage('')
    try {
      const sourceContents = demo
        ? contents.filter((c) => c.propertyId === p.id)
        : await fetchContents(p.id)
      const { property, contents: copied } = duplicateProperty(
        p,
        sourceContents,
        properties.map((x) => x.publicSlug),
        () => crypto.randomUUID(),
        new Date().toISOString(),
      )
      let saved = demo ? property : await insertProperty(property)
      let inserted = demo ? copied : await insertContents(copied)
      let photoCopyFailures = 0
      let videoCopyFailures = 0
      let coverCopyFailures = 0
      if (!demo) {
        const sourcePhotos = normalizeCoverPhotos({
          urls: p.coverImageUrls,
          storagePaths: p.coverImageStoragePaths,
          fallbackUrl: p.coverImageUrl,
          fallbackStoragePath: p.coverImageStoragePath,
        })
        if (sourcePhotos.some((photo) => photo.storagePath)) {
          const finalPhotos: CoverPhoto[] = []
          for (const photo of sourcePhotos) {
            if (!photo.storagePath) {
              finalPhotos.push(photo)
              continue
            }
            try {
              const copiedCover = await copyCoverPhoto({
                sourcePath: photo.storagePath,
                ownerId: saved.ownerId,
                propertyId: saved.id,
              })
              finalPhotos.push({
                url: copiedCover.coverImageUrl,
                storagePath: copiedCover.coverImageStoragePath,
              })
            } catch (err) {
              // 원본 파일을 공유하면 원본 삭제 시 복제본 사진이 깨지므로 그 장만 뺀다.
              coverCopyFailures += 1
              void reportError('cover_photo_cleanup_failed', err)
            }
          }
          saved = await updateProperty({
            ...saved,
            coverImageUrl: finalPhotos[0]?.url ?? '',
            coverImageStoragePath: finalPhotos[0]?.storagePath ?? '',
            coverImageUrls: finalPhotos.map((photo) => photo.url),
            coverImageStoragePaths: finalPhotos.map((photo) => photo.storagePath),
          })
        }
      }
      if (!demo) {
        const sourceByIndex = sourceContents.filter((c) => c.propertyId === p.id)
        const next: ContentItem[] = []
        for (const [index, item] of inserted.entries()) {
          const sourcePhotoPath = sourceByIndex[index]?.imageStoragePath ?? ''
          const sourceVideoPath = sourceByIndex[index]?.videoStoragePath ?? ''
          if (!sourcePhotoPath && !sourceVideoPath) {
            next.push(item)
            continue
          }
          // 원본 파일을 공유하면 원본 삭제 시 복제본이 깨지므로 새 경로로
          // 복사하고, 실패한 미디어만 비운다.
          let copiedItem = item
          if (sourcePhotoPath) {
            try {
              const copiedPhoto = await copyGuidePhoto({
                sourcePath: sourcePhotoPath,
                ownerId: saved.ownerId,
                propertyId: saved.id,
                contentId: item.id,
              })
              copiedItem = {
                ...copiedItem,
                imageUrl: copiedPhoto.imageUrl,
                imageStoragePath: copiedPhoto.imageStoragePath,
              }
            } catch (err) {
              photoCopyFailures += 1
              void reportError('guide_photo_cleanup_failed', err)
              copiedItem = { ...copiedItem, imageUrl: '', imageStoragePath: '' }
            }
          }
          if (sourceVideoPath) {
            try {
              const copiedVideo = await copyGuideVideo({
                sourcePath: sourceVideoPath,
                ownerId: saved.ownerId,
                propertyId: saved.id,
                contentId: item.id,
              })
              copiedItem = {
                ...copiedItem,
                videoUrl: copiedVideo.videoUrl,
                videoStoragePath: copiedVideo.videoStoragePath,
              }
            } catch (err) {
              videoCopyFailures += 1
              void reportError('guide_video_cleanup_failed', err)
              copiedItem = { ...copiedItem, videoUrl: '', videoStoragePath: '' }
            }
          }
          next.push(await saveContent(copiedItem))
        }
        inserted = next
      }
      setProperties((prev) => [...prev, saved])
      setContents((prev) => [...prev, ...inserted])
      setSelectedId(saved.id)
      setMessage(
        photoCopyFailures || coverCopyFailures || videoCopyFailures
          ? t('propertyDuplicatedPartial') +
              (coverCopyFailures
                ? t('coverCopyFailedPart', { count: coverCopyFailures })
                : '') +
              (photoCopyFailures
                ? t('guidePhotoCopyFailedPart', { count: photoCopyFailures })
                : '') +
              (videoCopyFailures
                ? t('guideVideoCopyFailedPart', { count: videoCopyFailures })
                : '')
          : t('propertyDuplicated'),
      )
    } catch (err) {
      setMessage(t('duplicateFailed', { error: errorMessage(err) }))
    } finally {
      setBusy(false)
    }
  }

  async function patchProperty(p: Property, patch: Partial<Property>, doneMessage: string) {
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      const updated = { ...p, ...patch }
      const saved = demo ? updated : await updateProperty(updated)
      setProperties((prev) => prev.map((x) => (x.id === saved.id ? saved : x)))
      setMessage(doneMessage)
    } catch (err) {
      setMessage(t('saveFailed', { error: errorMessage(err) }))
    } finally {
      setBusy(false)
    }
  }

  if (userId && !demo && !recovery && mfaRequired) {
    return (
      <Suspense fallback={<PageFallback />}>
        <MfaChallenge
          onVerified={() => {
            setMfaRequired(false)
          }}
          onCancel={() => {
            void supabase?.auth.signOut()
            setUserId(null)
            setUserEmail('')
            setMfaRequired(false)
          }}
        />
      </Suspense>
    )
  }

  if (userId && suspendedReason !== null && !recovery) {
    return (
      <main className="mx-auto max-w-xl px-4 py-10">
        <h1 className="text-2xl font-bold">{t('suspendedTitle')}</h1>
        <p className="mt-3 text-sm leading-relaxed text-neutral-700">
          {t('suspendedBody')}
        </p>
        <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-900">
          {t('suspendedReasonLabel', { reason: suspendedReason })}
        </p>
        <p className="mt-3 text-sm text-neutral-600">
          {t('suspendedAppeal')}
        </p>
        <button
          onClick={() => {
            void supabase?.auth.signOut()
            setUserId(null)
            setSuspendedReason(null)
          }}
          className="mt-5 min-h-11 rounded-lg border px-4 py-2 font-semibold"
        >
          {t('logout')}
        </button>
      </main>
    )
  }

  if (!userId || recovery) {
    return (
      <AuthPanel
        demo={demo}
        recovery={recovery}
        initialMessage={authMessage || message}
        initialShowResend={Boolean(authMessage)}
        onDemoLogin={() => setUserId('demo-operator')}
        onRecoveryDone={() => {
          setRecovery(false)
          void supabase?.auth.signOut()
          setUserId(null)
          setUserEmail('')
          // 해시에 남은 토큰 흔적을 주소창에서 지운다.
          window.history.replaceState(null, '', window.location.pathname)
        }}
      />
    )
  }

  const publicCount = selectedContents.filter(isPublicContent).length
  const origin = window.location.origin
  // 숙소 필요 메뉴는 상태(없음/로딩/실패)에 따라 안내 화면을 대신 보여준다.
  const menuView = operatorMenuView({
    menu: opMenu,
    propertyCount: mine.length,
    loading,
    loadError: Boolean(propertiesError),
  })
  const retryProperties = () => {
    if (userId) void reloadProperties(userId)
  }
  const menuStateNotice =
    menuView === 'no-property' ? (
      <NoPropertyNotice
        menuLabel={t(OPERATOR_MENU_LABEL_KEYS[opMenu])}
        onRegister={() => setOpMenu('properties')}
      />
    ) : menuView === 'load-error' ? (
      <MenuLoadError detail={propertiesError} onRetry={retryProperties} />
    ) : menuView === 'loading' ? (
      <MenuLoading />
    ) : null

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold text-neutral-500">
            <LogoSymbol className="h-6 w-auto text-black" />
            Stay Concierge · {t(APP_ENV_LABEL_KEYS[appEnv])}
          </p>
          <h1 className="text-2xl font-extrabold tracking-tight text-neutral-950">{t(OPERATOR_MENU_LABEL_KEYS[opMenu])}</h1>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <LanguageSwitcher />
          <InstallButton />
        <button
          onClick={() => {
            void supabase?.auth.signOut()
            setUserId(null)
            setUserEmail('')
            setMessage('')
            setRole(null)
            setPropertiesError('')
            setSummaryError('')
            setProperties(demo ? properties : [])
            setSelectedId(null)
            // 뒤로가기로 돌아와도 이전 계정 데이터가 화면에 남지 않게 비운다.
            if (!demo) {
              setContents([])
              setSummaryRequests([])
              setSummaryCheckouts([])
              setSummaryFeedback([])
              setSummaryServiceRequests([])
              setSummaryCleaning([])
              setSummaryHelpPosts([])
              setSummaryMarketPosts([])
              setBranches([])
              setBranchFilter(BRANCH_ALL)
              resetPropertyForm()
            }
            window.history.replaceState({ authMode: 'login' }, '')
          }}
          className="shrink-0 rounded-lg border px-3 py-2 text-sm"
        >
          {t('logout')}
        </button>
        </div>
      </header>

      {demo && (
        <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {t('demoModeNotice')}
        </p>
      )}
      {!demo &&
        termsVersion !== undefined &&
        needsTermsReconsent(termsVersion, TERMS_VERSION) && (
          <TermsReconsentModal
            onDone={() => setTermsVersion(TERMS_VERSION)}
            onLogout={() => {
              void supabase?.auth.signOut()
              setUserId(null)
              setUserEmail('')
              setTermsVersion(undefined)
            }}
          />
        )}
      <Toast message={message} onClose={() => setMessage('')} />
      <NewAlertToast
        alert={opAlert}
        menuLabel={(section) => t(OPERATOR_MENU_LABEL_KEYS[section])}
        onOpen={setOpMenu}
        onDismiss={dismissOpAlert}
      />
      {loading && (
        <div className="mt-4" aria-busy="true">
          <div className="h-20 animate-pulse rounded-xl bg-neutral-100" />
          <p className="mt-2 text-sm text-neutral-700">{t('loading')}</p>
        </div>
      )}

      <div className="mt-6">
      <OperatorShell
        menu={opMenu}
        onMenu={setOpMenu}
        title={t(OPERATOR_MENU_LABEL_KEYS[opMenu])}
        counts={{
          requests: summaryRequests.filter((r) => r.status !== 'completed').length,
          community: openHelpBadgeCount(summaryHelpPosts),
          checkout: checkoutPending,
          cleaning: summaryCleaning.filter((job) => job.status === 'submitted').length,
        }}
        newCounts={opNewCounts}
      >
      {showsBackToSummary(opMenu) && (
        <BackToSummaryButton onClick={() => setOpMenu('summary')} />
      )}
      {propertiesError && menuView === 'content' && (
        <div className="mb-4">
          <MenuLoadError detail={propertiesError} onRetry={retryProperties} />
        </div>
      )}
      {/* lazy 청크 로딩·실패가 사이드바까지 지우지 않게 메뉴 영역만 감싼다 */}
      <MenuErrorBoundary
        resetKey={opMenu}
        title={t('opChunkErrorTitle')}
        body={t('opChunkErrorBody')}
        reloadLabel={t('opReloadPage')}
      >
      <Suspense fallback={<MenuLoading />}>
      {opMenu === 'summary' && (
        <div className="space-y-6">
          <OnboardingChecklist
            userId={userId}
            propertyCount={mine.length}
            publicGuideCount={
              contents.filter(
                (c) => mine.some((p) => p.id === c.propertyId) && isPublicContent(c),
              ).length || publicCount
            }
            published={mine.some((p) => p.published)}
          />
          {contents.filter((c) => isStaleReview(c)).length > 0 && (
            <button
              type="button"
              onClick={() => setOpMenu('properties')}
              className="block min-h-11 w-full rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-left text-[15px] font-bold break-words text-red-900"
            >
              {t('edgeStaleReviewSummary', {
                count: contents.filter((c) => isStaleReview(c)).length,
              })}
            </button>
          )}
          <div>
            <h2 className="text-2xl font-extrabold tracking-tight text-neutral-950">{t('opSummaryTitle')}</h2>
            <p className="mt-1 text-[15px] text-neutral-600">{t('opSummaryHint')}</p>
          </div>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-6">
            <StatCard label={t('opStatProperties')} value={mine.length} hint={t('opMenuProperties')} onClick={() => setOpMenu('properties')} />
            <StatCard label={t('opStatPublished')} value={mine.filter((p) => p.published).length} hint={t('opMenuProperties')} onClick={() => setOpMenu('properties')} />
            <StatCard label={t('opStatOpenRequests')} value={summaryRequests.filter((r) => r.status !== 'completed').length} hint={t('opMenuRequests')} tone={summaryRequests.some((r) => r.status !== 'completed') ? 'danger' : 'neutral'} onClick={() => setOpMenu('requests')} />
            <StatCard label={t('opStatCheckoutPending')} value={checkoutPending} hint={t('opMenuCheckout')} tone={checkoutPending > 0 ? 'danger' : 'neutral'} onClick={() => setOpMenu('checkout')} />
            <StatCard label={t('opStatFeedback')} value={feedbackAverage === null ? '—' : feedbackAverage.toFixed(1)} hint={t('opMenuCheckout')} onClick={() => setOpMenu('checkout')} />
            <StatCard label={t('clnStatusSubmitted')} value={summaryCleaning.filter((job) => job.status === 'submitted').length} hint={t('opMenuCleaning')} tone={summaryCleaning.some((job) => job.status === 'submitted') ? 'danger' : 'neutral'} onClick={() => setOpMenu('cleaning')} />
          </div>
          {branches.length > 0 && (
            <SectionCard title={t('brnSummaryTitle')}>
              <ul className="divide-y divide-neutral-200">
                {branchSummaries.map((summary) => (
                  <li key={summary.branchId}>
                    <button
                      type="button"
                      onClick={() => {
                        setBranchFilter(summary.branchId)
                        setOpMenu('properties')
                      }}
                      className="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 py-3 text-left"
                    >
                      <span className="font-extrabold text-neutral-950">
                        {branchNameOf(branches, summary.branchId)}
                      </span>
                      <span className="text-sm font-semibold text-neutral-600">
                        {t('brnSummaryLine', {
                          properties: summary.propertyCount,
                          published: summary.publishedCount,
                          requests: summary.openRequestCount,
                          cleaning: summary.cleaningSubmittedCount,
                        })}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </SectionCard>
          )}
          <SectionCard
            title={t('opRecentRequests')}
            action={<button type="button" onClick={() => setOpMenu('requests')} className="min-h-11 text-sm font-extrabold text-blue-900 underline underline-offset-4">{t('dashViewAll')}</button>}
          >
            {summaryError ? (
              <MenuLoadError detail={summaryError} onRetry={() => void reloadSummary()} />
            ) : summaryRequests.length === 0 ? (
              <p className="rounded-xl border border-dashed border-neutral-300 px-4 py-8 text-center text-[15px] font-semibold text-neutral-600">{t('opNoRecentRequests')}</p>
            ) : (
              <ul className="divide-y divide-neutral-200">
                {summaryRequests.slice(0, 5).map((request) => (
                  <li key={request.id} className="py-3">
                    <button type="button" onClick={() => setOpMenu('requests')} className="flex w-full flex-wrap items-center justify-between gap-2 text-left">
                      <span className="min-w-0">
                        <span className="block truncate text-[15px] font-extrabold text-neutral-950">{request.body}</span>
                        <span className="mt-0.5 block text-sm font-semibold text-neutral-600">
                          {mine.find((p) => p.id === request.propertyId)?.name ?? ''} · {formatDateTime(request.createdAt, locale)}
                        </span>
                      </span>
                      <Badge tone={requestTone(request.status)}>{messageText(locale, `mstStatus${request.status}`)}</Badge>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <ListTruncatedNotice count={summaryCheckouts.length} limit={CHECKOUT_LIST_LIMIT} />
            <ListTruncatedNotice count={summaryFeedback.length} limit={LIST_LIMIT} />
            <ListTruncatedNotice count={summaryServiceRequests.length} limit={LIST_LIMIT} />
          </SectionCard>
        </div>
      )}

      {opMenu === 'properties' && (
      <>
      <form ref={propertyFormRef} onSubmit={saveProperty} className="scroll-mt-4 space-y-3 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5">
        <h2 className="text-lg font-extrabold tracking-tight text-neutral-950">{editing ? t('propertyEdit') : t('propertyRegister')}</h2>
        {!demo && propertyLimit !== null && (
          <p role="note" className={`rounded-lg px-3 py-2 text-sm font-semibold break-words ${mine.length >= propertyLimit ? 'bg-amber-50 text-amber-900' : 'bg-neutral-50 text-neutral-700'}`}>
            {t('propertyLimitUsage', { count: mine.length, limit: propertyLimit })}
            {mine.length >= propertyLimit && <> · {t('propertyLimitReached', { limit: propertyLimit })}</>}
          </p>
        )}
        <input
          ref={propertyNameRef}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('propertyName')}
          aria-label={t('propertyName')}
          className="w-full rounded-lg border p-3"
        />
        <select
          aria-label={t('propertyType')}
          value={type}
          onChange={(e) => setType(e.target.value as PropertyType)}
          className="w-full rounded-lg border p-3"
        >
          {TYPES.map((typeValue) => (
            <option key={typeValue} value={typeValue}>
              {t(TYPE_LABEL_KEYS[typeValue])}
            </option>
          ))}
        </select>
        {branches.length > 0 && (
          <label className="block text-sm">
            <span className="font-semibold">{t('brnFieldBranch')}</span>
            <select
              aria-label={t('brnFieldBranch')}
              value={formBranchId || defaultBranch(branches)?.id || ''}
              onChange={(e) => setFormBranchId(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-lg border p-3"
            >
              {sortBranches(branches).map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                  {branch.isDefault ? ` (${t('brnDefaultBadge')})` : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        <input
          value={contactGuide}
          onChange={(e) => setContactGuide(e.target.value)}
          placeholder={t('contactGuide')}
          aria-label={t('contactGuide')}
          className="w-full rounded-lg border p-3"
        />
        <PropertyBasicsFields value={basics} onChange={setBasics} disabled={busy} />
        <fieldset className="rounded-lg border p-3">
          <legend className="px-1 text-sm font-semibold">{t('wifiAccessInfo')}</legend>
          <p className="text-sm text-neutral-600 break-words">
            {t('wifiAccessNotice')}
          </p>
          {editing && !accessLoaded && (
            <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900 break-words">
              {t('accessLoadingNotice')}
            </p>
          )}
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              value={access.ssid}
              disabled={!accessLoaded}
              onChange={(e) => setAccess({ ...access, ssid: e.target.value })}
              placeholder={t('wifiNamePlaceholder')}
              aria-label={t('wifiNameLabel')}
              className="min-h-11 w-full rounded-lg border p-3 disabled:opacity-50"
            />
            <PasswordInput
              value={access.password}
              disabled={!accessLoaded}
              onChange={(e) => setAccess({ ...access, password: e.target.value })}
              placeholder={t('wifiPasswordPlaceholder')}
              aria-label={t('wifiPasswordPlaceholder')}
              className="min-h-11 w-full rounded-lg border p-3 disabled:opacity-50"
            />
            <select
              value={access.security || 'WPA'}
              disabled={!accessLoaded}
              onChange={(e) => setAccess({ ...access, security: e.target.value })}
              aria-label={t('wifiSecurityLabel')}
              className="min-h-11 w-full rounded-lg border p-3 disabled:opacity-50"
            >
              <option value="WPA">WPA/WPA2</option>
              <option value="WEP">WEP</option>
              <option value="nopass">{t('noPassword')}</option>
            </select>
            <PasswordInput
              value={access.doorCode}
              disabled={!accessLoaded}
              onChange={(e) => setAccess({ ...access, doorCode: e.target.value })}
              placeholder={t('doorCodePlaceholder')}
              aria-label={t('doorCodeLabel')}
              className="min-h-11 w-full rounded-lg border p-3 disabled:opacity-50"
            />
          </div>
          <textarea
            value={access.accessGuide}
            disabled={!accessLoaded}
            onChange={(e) => setAccess({ ...access, accessGuide: e.target.value })}
            placeholder={t('accessGuidePlaceholder')}
            aria-label={t('accessGuideLabel')}
            rows={3}
            className="mt-3 w-full rounded-lg border p-3 disabled:opacity-50"
          />
          <p className="mt-2 text-xs text-red-700 break-words">
            {t('accessPrivateWarning')}
          </p>
        </fieldset>
        <fieldset className="rounded-lg border p-3">
          <legend className="px-1 text-sm font-semibold">
            {t('coverPhotoLegend', { max: MAX_COVER_PHOTOS, count: coverDrafts.length })}
          </legend>
          <p className="text-sm text-neutral-600 break-words">
            {t('coverPhotoHint')}
          </p>
          {demo && (
            <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900 break-words">
              {t('demoCoverDisabled')}
            </p>
          )}
          <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
            {coverDrafts.map((draft, index) => (
              <figure key={draft.key} className="min-w-0">
                <div className="relative">
                  <img
                    src={draft.url}
                    alt={t('coverPhotoPreviewAlt', { index: index + 1 })}
                    decoding="async"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none'
                    }}
                    className="aspect-square w-full rounded-lg border object-cover"
                  />
                  {index === 0 && (
                    <span className="absolute left-1 top-1 rounded-full bg-neutral-900 px-2 py-0.5 text-xs font-semibold text-white">
                      {t('mainBadge')}
                    </span>
                  )}
                </div>
                <figcaption className="mt-1 flex flex-wrap gap-1">
                  {index !== 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => makeCoverFirst(draft.key)}
                      aria-label={t('makeMainAria', { index: index + 1 })}
                      className="min-h-11 rounded-lg border px-2 py-1 text-xs font-semibold disabled:opacity-50"
                    >
                      {t('makeMain')}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => removeCoverDraft(draft.key)}
                    aria-label={t('deletePhotoAria', { index: index + 1 })}
                    className="min-h-11 rounded-lg border px-2 py-1 text-xs font-semibold text-red-700 disabled:opacity-50"
                  >
                    {t('delete')}
                  </button>
                </figcaption>
              </figure>
            ))}
            {coverDrafts.length < MAX_COVER_PHOTOS && (
              <label
                className={`flex aspect-square min-h-11 flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-sm font-semibold ${
                  demo || busy ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
                }`}
              >
                <span aria-hidden="true" className="text-3xl leading-none">
                  +
                </span>
                {t('addPhoto')}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  disabled={demo || busy}
                  onChange={handleCoverPhotoSelect}
                  className="sr-only"
                  aria-label={t('coverPhotoFileLabel')}
                />
              </label>
            )}
          </div>
          {coverDrafts.length >= MAX_COVER_PHOTOS && (
            <p className="mt-2 text-sm text-neutral-600 break-words">
              {t('coverPhotosFull', { max: MAX_COVER_PHOTOS })}
            </p>
          )}
          <p className="mt-2 text-xs text-neutral-600 break-words">
            {t('photoRules')}
          </p>
          {coverPhotoStatus && (
            <p className="mt-2 text-sm text-neutral-700 break-words" aria-live="polite">
              {coverPhotoStatus}
            </p>
          )}
        </fieldset>
        <input
          value={reviewUrl}
          onChange={(e) => setReviewUrl(e.target.value)}
          placeholder={t('reviewUrl')}
          aria-label={t('reviewUrl')}
          className="w-full rounded-lg border p-3"
        />
        <label className="block text-sm">
          <span className="font-semibold">{t('checkoutItemsLabel')}</span>
          <span className="mt-0.5 block text-neutral-600">
            {t('checkoutItemsHint')}
          </span>
          <textarea
            value={checkoutItemsText}
            onChange={(e) => setCheckoutItemsText(e.target.value)}
            rows={6}
            className="mt-2 w-full rounded-lg border p-3"
          />
        </label>
        {!editing && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={useTemplate}
              onChange={(e) => setUseTemplate(e.target.checked)}
              className="mt-0.5"
            />
            {t('templateDraftLabel')}
          </label>
        )}
        {/* 긴 폼에서도 저장 버튼과 결과가 항상 보이게 하단 고정 */}
        <div className={STICKY_SAVE_BAR_CLASS}>
          <button
            disabled={busy}
            className="min-h-11 rounded-lg bg-neutral-900 px-5 py-2 font-semibold text-white disabled:opacity-50"
          >
            {busy ? t('saving') : editing ? t('saveChanges') : t('register')}
          </button>
          {editing && (
            <button
              type="button"
              onClick={resetPropertyForm}
              disabled={busy}
              className="min-h-11 rounded-lg border px-4 py-2 disabled:opacity-50"
            >
              {t('cancel')}
            </button>
          )}
          {propertyFormNotice && (
            <p role="status" aria-live="polite" className="min-w-0 flex-1 text-sm font-semibold break-words">
              {propertyFormNotice}
            </p>
          )}
        </div>
      </form>

      <div className="mt-6">
        <BranchManager
          branches={branches}
          properties={mine}
          busy={busy}
          onCreate={createBranch}
          onRename={renameBranchHandler}
          onMove={(branch, direction) => void moveBranchHandler(branch, direction)}
          onDelete={(branch) => void deleteBranchHandler(branch)}
        />
      </div>
      <section className="mt-6 space-y-3">
        <BranchFilterBar
          branches={branches}
          properties={mine}
          value={branchFilter}
          onChange={setBranchFilter}
        />
        {mine.length === 0 && !loading && (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600">
            {t('noPropertiesYet')}
          </p>
        )}
        {mine.length > 0 && mineFiltered.length === 0 && (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600">
            {t('brnEmptyFiltered')}
          </p>
        )}
        {mineFiltered.map((p) => (
          <article
            key={p.id}
            className={`rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm ${p.id === selectedId ? 'border-neutral-900' : ''}`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-bold break-words">{p.name}</h3>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">{t(TYPE_LABEL_KEYS[p.type])}</span>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">
                {p.published ? t('published') : t('unpublished')}
              </span>
              {!p.isActive && (
                <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700">
                  {t('inactive')}
                </span>
              )}
              {branchNameOf(branches, p.branchId) && (
                <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-900">
                  {branchNameOf(branches, p.branchId)}
                </span>
              )}
            </div>
            <p className="mt-1 text-sm break-all text-neutral-600">
              {t('publicAddress')}: /g/{p.publicSlug}
            </p>
            {p.contactGuide && <p className="mt-1 text-sm break-words">{p.contactGuide}</p>}
            {p.basics?.operatorName && (
              <p className="mt-2 text-sm leading-relaxed text-neutral-700 break-words">
                {t('publicOperator')}: {p.basics.operatorName}
                {p.basics.operatorPhone ? ` · ${p.basics.operatorPhone}` : ''}
                {p.basics.addressArea
                  ? ` · ${t('basicsSummaryAddress')}: ${[p.basics.addressArea, p.basics.addressDetail, p.basics.unitInfo].filter(Boolean).join(' ')}`
                  : ''}
                {p.basics.checkInTime || p.basics.checkOutTime
                  ? ` · ${t('publicCheckInOut', { checkIn: p.basics.checkInTime || '—', checkOut: p.basics.checkOutTime || '—' })}`
                  : ''}
                {p.basics.maxGuests ? ` · ${t('publicMaxGuests', { count: p.basics.maxGuests })}` : ''}
                {` · ${t('basicsSummaryAddress')} ${p.basics.showAddressPublic ? t('basicsPublic') : t('basicsPrivate')} / ${t('publicPhone')} ${p.basics.showContactPublic ? t('basicsPublic') : t('basicsPrivate')}`}
              </p>
            )}
            {p.coverImageUrl && (
              <img
                key={p.coverImageUrl}
                src={p.coverImageUrl}
                alt={t('propertyCoverAlt', { name: p.name })}
                loading="lazy"
                onError={(e) => {
                  e.currentTarget.style.display = 'none'
                }}
                className="mt-3 h-36 w-full rounded-lg border object-cover"
              />
            )}
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              <button
                onClick={() => {
                  setSelectedId(p.id)
                  setPublishConfirmed(false)
                  // 안내 편집 영역은 목록 아래에 있어 눌러도 안 보인다.
                  scrollToElementById('guide-editor')
                }}
                className="min-h-11 rounded-lg border px-3 py-1.5 font-semibold"
              >
                {t('editGuides')}
              </button>
              <button onClick={() => startEdit(p)} className="min-h-11 rounded-lg border px-3 py-1.5">
                {t('edit')}
              </button>
              <button
                onClick={() => void duplicate(p)}
                disabled={busy}
                className="min-h-11 rounded-lg border px-3 py-1.5 disabled:opacity-50"
              >
                {t('duplicate')}
              </button>
              {branches.length > 1 && (
                <select
                  aria-label={`${p.name} ${t('brnAssign')}`}
                  value={p.branchId ?? ''}
                  disabled={busy}
                  onChange={(e) => void assignBranchHandler(p, e.target.value)}
                  className="min-h-11 rounded-lg border px-2 py-1.5 disabled:opacity-50"
                >
                  {sortBranches(branches).map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </select>
              )}
              <button
                onClick={() =>
                  void patchProperty(
                    p,
                    { isActive: !p.isActive, published: p.isActive ? false : p.published },
                    p.isActive ? t('propertyDeactivated') : t('propertyReactivated'),
                  )
                }
                disabled={busy}
                className="min-h-11 rounded-lg border px-3 py-1.5 disabled:opacity-50"
              >
                {p.isActive ? t('deactivate') : t('reactivate')}
              </button>
            </div>
          </article>
        ))}
      </section>

      </>
      )}

      {opMenu === 'requests' &&
        (menuStateNotice ?? (
          <>
            <BranchFilterBar
              branches={branches}
              properties={mine}
              value={branchFilter}
              onChange={setBranchFilter}
            />
            <OperatorRequests properties={mineFiltered} demo={demo} />
          </>
        ))}

      {opMenu === 'community' && (
        <OperatorCommunity
          properties={mine}
          demo={demo}
          userId={userId}
          onRegisterProperty={() => setOpMenu('properties')}
        />
      )}

      {opMenu === 'checkout' &&
        (menuStateNotice ?? <OperatorCheckout properties={mine} demo={demo} />)}

      {opMenu === 'cleaning' &&
        (menuStateNotice ?? (
          <>
            <BranchFilterBar
              branches={branches}
              properties={mine}
              value={branchFilter}
              onChange={setBranchFilter}
            />
            <OperatorCleaning properties={mineFiltered} demo={demo} />
          </>
        ))}

      {opMenu === 'extras' &&
        (menuStateNotice ?? (
          <OperatorExtras
            properties={mine}
            demo={demo}
            selectedId={selectedId}
            onRegisterProperty={() => setOpMenu('properties')}
          />
        ))}

      {opMenu === 'settings' && (
      <>
      <OperatorSettings userId={userId} demo={demo} />

      <div id="mfa-settings">
        <MfaSettings email={userEmail} />
      </div>

      <DeleteAccount
        email={userEmail}
        demo={demo}
        role={role}
        onDeleted={() => {
          void supabase?.auth.signOut()
          setUserId(null)
          setUserEmail('')
          setRole(null)
          setProperties(demo ? [] : [])
          setContents(demo ? [] : contents)
          setSelectedId(null)
          setMessage(t('accountDeleted'))
        }}
      />


      </>
      )}

      {opMenu === 'properties' && selected && (
        <>
          <ContentEditor
            property={selected}
            contents={selectedContents}
            demo={demo}
            onChange={(next) =>
              setContents((prev) => [
                ...prev.filter((c) => c.propertyId !== selected.id),
                ...next,
              ])
            }
            onMessage={setMessage}
          />

          <section className="mt-6 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-extrabold tracking-tight text-neutral-950">{t('publishSection')}</h2>
            <p className="mt-1 text-sm text-neutral-600">
              {t('publishSummary', { count: publicCount })}
            </p>
            {selected.published ? (
              <div className="mt-3 flex flex-wrap gap-2">
                <a
                  href={guideUrl(origin, selected.publicSlug)}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg border px-3 py-1.5 text-sm font-semibold"
                >
                  {t('openPublicGuide')}
                </a>
                <button
                  onClick={() =>
                    void patchProperty(selected, { published: false }, t('publishStopped'))
                  }
                  disabled={busy}
                  className="rounded-lg border px-3 py-1.5 text-sm disabled:opacity-50"
                >
                  {t('stopPublishing')}
                </button>
              </div>
            ) : (
              <>
                <label className="mt-3 flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={publishConfirmed}
                    onChange={(e) => setPublishConfirmed(e.target.checked)}
                    className="mt-0.5"
                  />
                  {t('publishConfirmLabel')}
                </label>
                <button
                  onClick={() =>
                    void patchProperty(
                      selected,
                      { published: true, isActive: true },
                      t('guidePublished'),
                    )
                  }
                  disabled={busy || !publishConfirmed || publicCount === 0}
                  className="mt-3 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50"
                >
                  {t('publishGuide')}
                </button>
                {publicCount === 0 && (
                  <p className="mt-2 text-sm text-amber-800">
                    {t('publishNeedsReview')}
                  </p>
                )}
              </>
            )}
          </section>

          <section className="mt-6">
            <h2 className="text-lg font-extrabold tracking-tight text-neutral-950">{t('qrPrintSection')}</h2>
            <p className="mt-1 text-sm text-neutral-600">
              {t('qrPrintHint')}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <label className="flex min-h-11 items-center gap-2 text-sm font-bold">
                {t('qrGuideVisibility')}
                <select
                  value={selected.guideVisibility ?? 'public'}
                  disabled={busy}
                  onChange={(e) =>
                    void patchProperty(
                      selected,
                      { guideVisibility: e.target.value as 'public' | 'private' },
                      t('guideSaved'),
                    )
                  }
                  className="min-h-11 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-[15px] font-semibold"
                >
                  <option value="public">{t('qrGuidePublic')}</option>
                  <option value="private">{t('qrGuidePrivate')}</option>
                </select>
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  if (!window.confirm(t('qrReissueConfirm'))) return
                  setBusy(true)
                  try {
                    const next = demo
                      ? { publicSlug: selected.publicSlug, shareCode: selected.shareCode ?? '', qrVersion: (selected.qrVersion ?? 1) + 1 }
                      : await reissuePropertyQr(selected.id)
                    setProperties((prev) =>
                      prev.map((x) =>
                        x.id === selected.id
                          ? { ...x, publicSlug: next.publicSlug, shareCode: next.shareCode, qrVersion: next.qrVersion }
                          : x,
                      ),
                    )
                    setMessage(t('qrReissued'))
                  } catch (err) {
                    setMessage(t('qrReissueFailed', { message: errorMessage(err) }))
                  } finally {
                    setBusy(false)
                  }
                }}
                className="min-h-11 rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-bold text-red-800 disabled:opacity-50"
              >
                {t('qrReissue')}
              </button>
              {selected.shareCode && (
                <span className="text-sm font-semibold text-neutral-600">
                  {t('qrShareCode')}: {selected.shareCode}
                </span>
              )}
            </div>
            {(selected.guideVisibility ?? 'public') === 'private' && (
              <p className="mt-2 text-sm font-semibold text-amber-800">{t('qrGuidePrivateHint')}</p>
            )}
            <Suspense fallback={<p className="mt-3 text-sm text-neutral-600">{t('loading')}</p>}>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <QrCode
                url={guideUrl(origin, selected.publicSlug)}
                label={t('propertyGuideQrLabel', { name: selected.name })}
                fileName={`${selected.publicSlug}-guide-qr.png`}
              />
              {selectedContents.map((item) => (
                <QrCode
                  key={item.id}
                  url={guideContentUrl(origin, selected.publicSlug, item.id)}
                  label={item.title}
                  fileName={`${selected.publicSlug}-${item.id}-qr.png`}
                />
              ))}
            </div>
            </Suspense>
          </section>
        </>
      )}
      </Suspense>
      </MenuErrorBoundary>
      </OperatorShell>
      </div>
    </main>
  )
}

function ContentEditor({
  property,
  contents,
  demo,
  onChange,
  onMessage,
}: {
  property: Property
  contents: ContentItem[]
  demo: boolean
  onChange: (next: ContentItem[]) => void
  onMessage: (message: string) => void
}) {
  const { t, locale } = useI18n()
  const errorMessage = useCallback((e: unknown) => friendlyErrorMessage(e, locale), [locale])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [category, setCategory] = useState<string>(CATEGORIES[0])
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [productName, setProductName] = useState('')
  const [linkUrl, setLinkUrl] = useState('')
  const [imageUrl, setImageUrl] = useState('')
  const [videoUrl, setVideoUrl] = useState('')
  const [visibility, setVisibility] = useState<'public' | 'private'>('private')
  const [sortOrder, setSortOrder] = useState(0)
  const [busy, setBusy] = useState(false)
  const [selectedPhoto, setSelectedPhoto] = useState<File | null>(null)
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState('')
  const [photoPreviewFailed, setPhotoPreviewFailed] = useState(false)
  const [removePhoto, setRemovePhoto] = useState(false)
  const [photoStatus, setPhotoStatus] = useState('')
  // 동영상은 파일 업로드와 URL 입력 중 하나만 저장한다(상호배타).
  // videoUrl 상태는 수동 입력 URL만 담고, 업로드 파일 주소는 기존 안내에서 읽는다.
  const [selectedVideo, setSelectedVideo] = useState<File | null>(null)
  const [videoPreviewUrl, setVideoPreviewUrl] = useState('')
  const [videoPreviewFailed, setVideoPreviewFailed] = useState(false)
  const [removeVideo, setRemoveVideo] = useState(false)
  const [videoStatus, setVideoStatus] = useState('')
  const videoSelectSeq = useRef(0)
  // 안내 번역(en/ja/zh). 비워 두면 원문(한국어)이 나간다.
  const [translations, setTranslations] = useState<
    Record<TranslationLocale, { title: string; body: string }>
  >({
    en: { title: '', body: '' },
    ja: { title: '', body: '' },
    zh: { title: '', body: '' },
  })
  const [savedTranslations, setSavedTranslations] = useState<ContentTranslation[]>([])
  // 안내 폼 근처(하단 고정 저장 바)에 보여주는 인라인 알림.
  const [formNotice, setFormNotice] = useState('')
  const [titleError, setTitleError] = useState(false)
  const guideFormRef = useRef<HTMLFormElement>(null)
  const guideTitleRef = useRef<HTMLInputElement>(null)

  const contentIdsKey = contents.map((c) => c.id).join(',')
  useEffect(() => {
    if (demo || !contentIdsKey) return
    let cancelled = false
    fetchContentTranslations(contentIdsKey.split(','))
      .then((rows) => {
        if (!cancelled) setSavedTranslations(rows)
      })
      .catch(() => {
        // 번역 테이블이 아직 없으면 번역 없이 편집을 계속한다.
        if (!cancelled) setSavedTranslations([])
      })
    return () => {
      cancelled = true
    }
  }, [demo, contentIdsKey])

  function translationsFor(contentId: string | null) {
    const next: Record<TranslationLocale, { title: string; body: string }> = {
      en: { title: '', body: '' },
      ja: { title: '', body: '' },
      zh: { title: '', body: '' },
    }
    for (const row of savedTranslations) {
      if (row.contentId === contentId) next[row.locale] = { title: row.title, body: row.body }
    }
    return next
  }

  function clearSelectedPhoto() {
    setSelectedPhoto(null)
    setPhotoPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev)
      return ''
    })
    setPhotoStatus('')
  }

  function clearSelectedVideo() {
    videoSelectSeq.current += 1
    setSelectedVideo(null)
    setVideoPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev)
      return ''
    })
    setVideoStatus('')
  }

  function resetForm() {
    setTitleError(false)
    setEditingId(null)
    setCategory(CATEGORIES[0])
    setTitle('')
    setBody('')
    setProductName('')
    setLinkUrl('')
    setImageUrl('')
    setVideoUrl('')
    setVisibility('private')
    setSortOrder((contents.length + 1) * 10)
    setTranslations(translationsFor(null))
    setRemovePhoto(false)
    setPhotoPreviewFailed(false)
    clearSelectedPhoto()
    setRemoveVideo(false)
    setVideoPreviewFailed(false)
    clearSelectedVideo()
  }

  function startEdit(item: ContentItem) {
    setEditingId(item.id)
    setCategory(item.category)
    setTitle(item.title)
    setBody(item.body)
    setProductName(item.productName)
    setLinkUrl(item.linkUrl)
    setImageUrl(item.imageUrl)
    // 업로드 파일 주소는 URL 칸에 넣지 않는다. 파일 미리보기로 보여준다.
    setVideoUrl(item.videoStoragePath ? '' : (item.videoUrl ?? ''))
    setVisibility(item.visibility)
    setSortOrder(item.sortOrder)
    setTranslations(translationsFor(item.id))
    setRemovePhoto(false)
    setPhotoPreviewFailed(false)
    clearSelectedPhoto()
    setRemoveVideo(false)
    setVideoPreviewFailed(false)
    clearSelectedVideo()
    // 목록에서 눌렀으면 폼(위쪽)으로 데려가 저장 버튼을 찾게 한다.
    setFormNotice('')
    setTitleError(false)
    scrollToFormAndFocus(guideFormRef.current, guideTitleRef.current)
  }

  function handlePhotoSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null
    event.target.value = ''
    if (!file) return
    if (demo) {
      setFormNotice(t('demoPhotoUploadUnavailable'))
      return
    }
    const error = validateGuidePhotoFile(file, 'original', locale)
    if (error) {
      setFormNotice(error)
      return
    }
    clearSelectedPhoto()
    setSelectedPhoto(file)
    setPhotoPreviewUrl(URL.createObjectURL(file))
    setRemovePhoto(false)
    setPhotoPreviewFailed(false)
    setPhotoStatus(t('photoUploadOnSave'))
  }

  async function handleVideoSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null
    event.target.value = ''
    if (!file) return
    if (demo) {
      setFormNotice(t('demoVideoUploadUnavailable'))
      return
    }
    const seq = ++videoSelectSeq.current
    setVideoStatus(t('videoChecking'))
    const error = await validateGuideVideo(file, locale)
    if (seq !== videoSelectSeq.current) return
    if (error) {
      setVideoStatus('')
      setFormNotice(error)
      return
    }
    clearSelectedVideo()
    setSelectedVideo(file)
    setVideoPreviewUrl(URL.createObjectURL(file))
    // 파일과 URL은 상호배타라 입력해 둔 URL은 비운다.
    setVideoUrl('')
    setRemoveVideo(false)
    setVideoPreviewFailed(false)
    setVideoStatus(t('videoUploadOnSave'))
  }

  function handleVideoUrlChange(value: string) {
    setVideoUrl(value)
    if (!value.trim()) return
    // URL을 입력하면 선택한 파일·업로드 파일 대신 URL이 저장된다.
    if (selectedVideo) clearSelectedVideo()
    const existing = contents.find((c) => c.id === editingId)
    if (existing?.videoStoragePath) {
      setRemoveVideo(true)
      setVideoPreviewFailed(false)
      setVideoStatus(t('videoDeletedOnSave'))
    }
  }

  async function persist(
    item: ContentItem,
    doneMessage?: string,
    currentContents: ContentItem[] = contents,
  ): Promise<{ saved: ContentItem; next: ContentItem[] }> {
    const saved = demo
      ? {
          ...item,
          createdAt: item.createdAt ?? new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }
      : await saveContent(item)
    const exists = currentContents.some((c) => c.id === saved.id)
    const next = exists
      ? currentContents.map((c) => (c.id === saved.id ? saved : c))
      : [...currentContents, saved]
    onChange(next)
    if (doneMessage) onMessage(doneMessage)
    return { saved, next }
  }

  async function cleanupGuidePhoto(path: string): Promise<boolean> {
    if (!path || demo) return true
    const ok = await deleteGuidePhoto(path)
    if (!ok) {
      void reportError(
        'guide_photo_cleanup_failed',
        new Error('이전 안내 사진 파일을 정리하지 못했습니다.'),
      )
    }
    return ok
  }

  async function cleanupGuideVideo(path: string): Promise<boolean> {
    if (!path || demo) return true
    const ok = await deleteGuideVideo(path)
    if (!ok) {
      void reportError(
        'guide_video_cleanup_failed',
        new Error('이전 안내 동영상 파일을 정리하지 못했습니다.'),
      )
    }
    return ok
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!title.trim()) {
      // 버튼 반응이 없어 보이지 않게 폼 근처에 알리고 제목 칸으로 데려간다.
      setTitleError(true)
      setFormNotice(t('enterGuideTitle'))
      scrollToFormAndFocus(guideFormRef.current, guideTitleRef.current)
      return
    }
    const videoError = validateVideoUrl(videoUrl, locale)
    if (videoError) {
      setFormNotice(videoError)
      return
    }
    const linkError = validateReferenceUrl(linkUrl, locale)
    if (linkError) {
      setFormNotice(linkError)
      return
    }
    if (selectedPhoto && demo) {
      setFormNotice(t('demoPhotoUploadUnavailable'))
      return
    }
    if (selectedVideo && demo) {
      setFormNotice(t('demoVideoUploadUnavailable'))
      return
    }
    if (selectedVideo) {
      // 선택 시점에 검사했지만 저장 직전에도 다시 본다(길이·매직바이트).
      const selectedVideoError = await validateGuideVideo(selectedVideo, locale)
      if (selectedVideoError) {
        setFormNotice(selectedVideoError)
        return
      }
    }

    const existing = contents.find((c) => c.id === editingId)
    const contentId = editingId ?? crypto.randomUUID()
    const oldImageUrl = existing?.imageUrl ?? ''
    const oldStoragePath = existing?.imageStoragePath ?? ''
    const manualImageUrl = removePhoto ? '' : oldImageUrl
    const photoChanged =
      Boolean(selectedPhoto) || removePhoto || manualImageUrl !== oldImageUrl
    const oldVideoUrl = existing?.videoUrl ?? ''
    const oldVideoStoragePath = existing?.videoStoragePath ?? ''
    const manualVideoUrl = videoUrl.trim()
    // 파일과 URL은 상호배타다. 새 파일을 올리는 동안에는 기존 동영상을
    // 그대로 두고, URL을 입력했거나 삭제를 골랐으면 그 선택을 반영한다.
    const videoChanged =
      Boolean(selectedVideo) ||
      removeVideo ||
      manualVideoUrl !== (oldVideoStoragePath ? '' : oldVideoUrl)
    const baseVideo = selectedVideo
      ? { videoUrl: oldVideoUrl, videoStoragePath: oldVideoStoragePath }
      : manualVideoUrl
        ? { videoUrl: manualVideoUrl, videoStoragePath: '' }
        : removeVideo
          ? { videoUrl: '', videoStoragePath: '' }
          : { videoUrl: oldVideoUrl, videoStoragePath: oldVideoStoragePath }
    const contentChanged =
      !existing ||
      existing.body !== body ||
      existing.title !== title.trim() ||
      existing.category !== category ||
      existing.productName !== productName.trim() ||
      existing.linkUrl !== linkUrl.trim() ||
      photoChanged ||
      videoChanged

    // 업로드 정책은 안내 행이 있어야 열리므로 먼저 안내를 저장한다.
    // 새 파일을 올리는 동안에는 기존 파일을 그대로 둬서 실패해도 안내가 깨지지 않는다.
    const baseItem: ContentItem = {
      id: contentId,
      propertyId: property.id,
      category,
      title: title.trim(),
      body,
      productName: productName.trim(),
      linkUrl: linkUrl.trim(),
      imageUrl: selectedPhoto ? oldImageUrl : manualImageUrl,
      imageStoragePath: selectedPhoto
        ? oldStoragePath
        : manualImageUrl === oldImageUrl
          ? oldStoragePath
          : '',
      videoUrl: baseVideo.videoUrl,
      videoStoragePath: baseVideo.videoStoragePath,
      visibility,
      sortOrder,
      // 내용(제목·본문·분류·링크·영상·사진)을 고치면 다시 검수해야 공개된다. 서버 트리거도 같은 규칙을 강제한다.
      reviewedAt: contentChanged ? null : (existing?.reviewedAt ?? null),
    }

    setBusy(true)
    setFormNotice('')
    setPhotoStatus(selectedPhoto ? t('savingGuide') : '')
    setVideoStatus(selectedVideo ? t('savingGuide') : videoStatus)
    let baseSaved: ContentItem
    let currentContents: ContentItem[]
    try {
      const result = await persist(baseItem)
      baseSaved = result.saved
      currentContents = result.next
      setEditingId(baseSaved.id)
    } catch (err) {
      setPhotoStatus('')
      setFormNotice(t('guideSaveFailed', { error: errorMessage(err) }))
      setBusy(false)
      return
    }

    let translationNotice = ''
    if (!demo) {
      try {
        const savedRows = await saveContentTranslations(
          baseSaved.id,
          (Object.keys(translations) as TranslationLocale[]).map((locale) => ({
            contentId: baseSaved.id,
            locale,
            title: translations[locale].title,
            body: translations[locale].body,
          })),
        )
        setSavedTranslations((prev) => [
          ...prev.filter((row) => row.contentId !== baseSaved.id),
          ...savedRows,
        ])
      } catch (err) {
        translationNotice = t('guideSavedTranslationFailed', { error: errorMessage(err) })
      }
    }

    let currentSaved = baseSaved
    let cleanupOk = true
    let failedMedia: 'photo' | 'video' | null = null
    try {
      if (selectedPhoto) {
        failedMedia = 'photo'
        setPhotoStatus(t('photoCompressing'))
        const prepared = await prepareGuidePhoto(selectedPhoto)
        setPhotoStatus(t('photoUploading'))
        const uploaded = await uploadGuidePhoto({
          ownerId: property.ownerId,
          propertyId: property.id,
          contentId: currentSaved.id,
          file: prepared,
        })
        try {
          const result = await persist(
            {
              ...currentSaved,
              imageUrl: uploaded.imageUrl,
              imageStoragePath: uploaded.imageStoragePath,
            },
            undefined,
            currentContents,
          )
          currentSaved = result.saved
          currentContents = result.next
        } catch (err) {
          // 안내에 연결되지 않은 새 파일은 남기지 않는다.
          await cleanupGuidePhoto(uploaded.imageStoragePath)
          throw err
        }
        if (oldStoragePath && oldStoragePath !== uploaded.imageStoragePath) {
          cleanupOk = (await cleanupGuidePhoto(oldStoragePath)) && cleanupOk
        }
        if (!translationNotice) clearSelectedPhoto()
        failedMedia = null
      }

      if (selectedVideo) {
        failedMedia = 'video'
        setVideoStatus(t('videoUploading'))
        const uploaded = await uploadGuideVideo({
          ownerId: property.ownerId,
          propertyId: property.id,
          contentId: currentSaved.id,
          file: selectedVideo,
        })
        try {
          const result = await persist(
            {
              ...currentSaved,
              videoUrl: uploaded.videoUrl,
              videoStoragePath: uploaded.videoStoragePath,
            },
            undefined,
            currentContents,
          )
          currentSaved = result.saved
          currentContents = result.next
        } catch (err) {
          await cleanupGuideVideo(uploaded.videoStoragePath)
          throw err
        }
        if (oldVideoStoragePath && oldVideoStoragePath !== uploaded.videoStoragePath) {
          cleanupOk = (await cleanupGuideVideo(oldVideoStoragePath)) && cleanupOk
        }
        if (!translationNotice) clearSelectedVideo()
        failedMedia = null
      }

      // 교체·삭제·URL 전환으로 연결이 끊긴 이전 파일 정리
      if (
        !selectedPhoto &&
        oldStoragePath &&
        currentSaved.imageStoragePath !== oldStoragePath
      ) {
        cleanupOk = (await cleanupGuidePhoto(oldStoragePath)) && cleanupOk
      }
      if (
        !selectedVideo &&
        oldVideoStoragePath &&
        currentSaved.videoStoragePath !== oldVideoStoragePath
      ) {
        cleanupOk = (await cleanupGuideVideo(oldVideoStoragePath)) && cleanupOk
      }

      const savedMessage =
        selectedPhoto && selectedVideo
          ? cleanupOk
            ? t('guideMediaSaved')
            : t('guideMediaSavedCleanupFailed')
          : selectedPhoto
            ? cleanupOk
              ? t('guidePhotoSaved')
              : t('guidePhotoSavedCleanupFailed')
            : selectedVideo
              ? cleanupOk
                ? t('guideVideoSaved')
                : t('guideVideoSavedCleanupFailed')
              : cleanupOk
                ? t('guideSaved')
                : t('guideSavedCleanupFailed')
      // 번역만 실패하면 입력값을 남겨 다시 저장으로 재시도하게 한다.
      if (!translationNotice) resetForm()
      setFormNotice(
        savedMessage + (translationNotice ? ` ${translationNotice}` : ''),
      )
    } catch (err) {
      // 안내 본문은 이미 저장됐고 실패한 파일은 그대로 둬서 다시 저장하면 재시도된다.
      if (failedMedia === 'video') {
        setVideoStatus(t('videoSaveFailedRetry'))
        setFormNotice(t('guideSavedVideoFailed', { error: errorMessage(err) }))
      } else {
        setPhotoStatus(t('photoSaveFailedRetry'))
        setFormNotice(t('guideSavedPhotoFailed', { error: errorMessage(err) }))
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(item: ContentItem) {
    if (busy) return
    setBusy(true)
    try {
      if (!demo) await deleteContent(item.id)
      onChange(contents.filter((c) => c.id !== item.id))
      if (editingId === item.id) resetForm()
      const photoCleanupOk = await cleanupGuidePhoto(item.imageStoragePath ?? '')
      const videoCleanupOk = await cleanupGuideVideo(item.videoStoragePath ?? '')
      onMessage(
        photoCleanupOk && videoCleanupOk
          ? t('guideDeleted')
          : t('guideDeletedMediaCleanupFailed'),
      )
    } catch (err) {
      onMessage(t('deleteFailed', { error: errorMessage(err) }))
    } finally {
      setBusy(false)
    }
  }

  async function handleQuick(item: ContentItem, patch: Partial<ContentItem>, done: string) {
    if (busy) return
    setBusy(true)
    try {
      await persist({ ...item, ...patch }, done)
    } catch (err) {
      onMessage(t('saveFailed', { error: errorMessage(err) }))
    } finally {
      setBusy(false)
    }
  }

  const editingItem = contents.find((c) => c.id === editingId)
  const existingUploadedVideoUrl =
    editingItem?.videoStoragePath && !removeVideo ? editingItem.videoUrl : ''
  const videoPreviewSrc = videoPreviewUrl || existingUploadedVideoUrl

  return (
    <section id="guide-editor" className="mt-6 scroll-mt-4 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-extrabold tracking-tight text-neutral-950">{t('guideEditTitle', { name: property.name })}</h2>
      <p className="mt-1 text-sm text-neutral-600">
        {t('guideEditHint')}
      </p>

      <form ref={guideFormRef} onSubmit={handleSave} className="mt-4 scroll-mt-4 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <select
            aria-label={t('guideCategoryLabel')}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full rounded-lg border p-3"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {guideCategoryLabel(c, t)}
              </option>
            ))}
            {!CATEGORIES.includes(category as (typeof CATEGORIES)[number]) && (
              <option>{category}</option>
            )}
          </select>
          <div>
            <input
              ref={guideTitleRef}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value)
                if (e.target.value.trim()) setTitleError(false)
              }}
              placeholder={t('guideTitlePlaceholder')} aria-label={t('guideTitlePlaceholder')}
              aria-invalid={titleError}
              className={`w-full rounded-lg border p-3 ${titleError ? 'border-red-600 ring-2 ring-red-200' : ''}`}
            />
            {titleError && (
              <p role="alert" className="mt-1 text-sm font-semibold text-red-700 break-words">
                {t('enterGuideTitle')}
              </p>
            )}
          </div>
        </div>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={t('guideBodyPlaceholder')} aria-label={t('guideBodyPlaceholder')}
          rows={4}
          className="w-full rounded-lg border p-3"
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input
            value={productName}
            onChange={(e) => setProductName(e.target.value)}
            placeholder={t('productNamePlaceholder')} aria-label={t('productNamePlaceholder')}
            className="w-full rounded-lg border p-3"
          />
          <input
            type="number"
            value={sortOrder}
            onChange={(e) => setSortOrder(Number(e.target.value))}
            placeholder={t('sortOrderPlaceholder')} aria-label={t('sortOrderPlaceholder')}
            className="w-full rounded-lg border p-3"
          />
          <input
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder={t('referenceUrlPlaceholder')} aria-label={t('referenceUrlPlaceholder')}
            className="w-full rounded-lg border p-3"
          />
        </div>
        <fieldset className="rounded-lg border p-3">
          <legend className="px-1 text-sm font-semibold">{t('guidePhotoLegend')}</legend>
          <p className="text-sm text-neutral-600">
            {t('guidePhotoHint')}
          </p>
          {demo && (
            <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">
              {t('demoPhotoDisabled')}
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label
              className={`inline-flex min-h-11 items-center rounded-lg border px-3 py-2 text-sm font-semibold ${
                demo || busy ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
              }`}
            >
              {selectedPhoto || imageUrl ? t('replacePhoto') : t('choosePhoto')}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={demo || busy}
                onChange={handlePhotoSelect}
                className="sr-only"
                aria-label={t('guidePhotoFileLabel')}
              />
            </label>
            {(selectedPhoto || imageUrl) && !removePhoto && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  clearSelectedPhoto()
                  setRemovePhoto(true)
                  setImageUrl('')
                  setPhotoPreviewFailed(false)
                  setPhotoStatus(t('photoDeletedOnSave'))
                }}
                className="min-h-11 rounded-lg border px-3 py-2 text-sm text-red-700 disabled:opacity-50"
              >
                {t('deletePhoto')}
              </button>
            )}
            {removePhoto && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const existing = contents.find((c) => c.id === editingId)
                  setRemovePhoto(false)
                  setImageUrl(existing?.imageUrl ?? '')
                  setPhotoStatus('')
                }}
                className="min-h-11 rounded-lg border px-3 py-2 text-sm disabled:opacity-50"
              >
                {t('cancelDelete')}
              </button>
            )}
          </div>
          <p className="mt-2 text-xs text-neutral-600">
            {t('photoRules')}
          </p>
          {selectedPhoto && (
            <p className="mt-1 text-xs break-all text-neutral-600">
              {t('selectedFile', { name: selectedPhoto.name })}
            </p>
          )}
          {(photoPreviewUrl || (!removePhoto && imageUrl)) &&
            (photoPreviewFailed ? (
              <p className="mt-3 rounded-lg bg-neutral-100 p-3 text-sm text-neutral-600">
                {t('photoPreviewFailed')}
              </p>
            ) : (
              <img
                src={photoPreviewUrl || imageUrl}
                alt={t('guidePhotoPreviewAlt')}
                onError={() => setPhotoPreviewFailed(true)}
                className="mt-3 max-h-64 w-full rounded-lg border object-contain"
              />
            ))}
          {photoStatus && (
            <p className="mt-2 text-sm text-neutral-700" aria-live="polite">
              {photoStatus}
            </p>
          )}
        </fieldset>
        <fieldset className="rounded-lg border p-3">
          <legend className="px-1 text-sm font-semibold">{t('guideVideoLegend')}</legend>
          <p className="text-sm text-neutral-600">
            {t('guideVideoHint')}
          </p>
          {demo && (
            <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">
              {t('demoVideoDisabled')}
            </p>
          )}
          <input
            value={videoUrl}
            onChange={(e) => handleVideoUrlChange(e.target.value)}
            placeholder={t('videoUrlPlaceholder')}
            aria-label={t('videoUrlLabel')}
            className="mt-3 w-full rounded-lg border p-3"
          />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label
              className={`inline-flex min-h-11 items-center rounded-lg border px-3 py-2 text-sm font-semibold ${
                demo || busy ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
              }`}
            >
              {selectedVideo || existingUploadedVideoUrl
                ? t('replaceVideo')
                : t('chooseVideo')}
              <input
                type="file"
                accept="video/mp4,video/webm"
                disabled={demo || busy}
                onChange={(e) => void handleVideoSelect(e)}
                className="sr-only"
                aria-label={t('guideVideoFileLabel')}
              />
            </label>
            {(selectedVideo || existingUploadedVideoUrl || videoUrl) &&
              !removeVideo && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    clearSelectedVideo()
                    setRemoveVideo(true)
                    setVideoUrl('')
                    setVideoPreviewFailed(false)
                    setVideoStatus(t('videoDeletedOnSave'))
                  }}
                  className="min-h-11 rounded-lg border px-3 py-2 text-sm text-red-700 disabled:opacity-50"
                >
                  {t('deleteVideo')}
                </button>
              )}
            {removeVideo && editingItem?.videoStoragePath && !videoUrl && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setRemoveVideo(false)
                  setVideoStatus('')
                }}
                className="min-h-11 rounded-lg border px-3 py-2 text-sm disabled:opacity-50"
              >
                {t('cancelDelete')}
              </button>
            )}
          </div>
          {selectedVideo && (
            <p className="mt-2 text-xs break-all text-neutral-600">
              {t('selectedFile', { name: selectedVideo.name })}
            </p>
          )}
          {videoPreviewSrc &&
            (videoPreviewFailed ? (
              <p className="mt-3 rounded-lg bg-neutral-100 p-3 text-sm text-neutral-600">
                {t('videoPreviewFailed')}
              </p>
            ) : (
              <video
                key={videoPreviewSrc}
                controls
                playsInline
                preload="metadata"
                src={videoPreviewSrc}
                aria-label={t('guideVideoPreviewAlt')}
                onError={() => setVideoPreviewFailed(true)}
                className="mt-3 max-h-64 w-full rounded-lg border bg-black"
              />
            ))}
          {videoStatus && (
            <p className="mt-2 text-sm text-neutral-700" aria-live="polite">
              {videoStatus}
            </p>
          )}
        </fieldset>
        <details className="rounded-lg border p-3">
          <summary className="min-h-11 cursor-pointer text-sm font-semibold break-words">
            {t('translationInputSummary')}
          </summary>
          <p className="mt-1 text-sm text-neutral-600 break-words">
            {t('translationInputHint')}
            {demo ? t('translationDemoNote') : ''}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled
              aria-describedby="auto-translation-disabled-reason"
              className="min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t('aiAutoTranslateButton')}
            </button>
            <p
              id="auto-translation-disabled-reason"
              className="min-w-0 flex-1 text-sm text-neutral-600 break-words"
            >
              {t('aiAutoTranslateDisabledReason')}
            </p>
          </div>
          {(
            [
              ['en', 'English'],
              ['ja', '日本語'],
              ['zh', '中文'],
            ] as Array<[TranslationLocale, string]>
          ).map(([locale, label]) => (
            <fieldset key={locale} className="mt-3 space-y-2">
              <legend className="text-sm font-semibold">{label}</legend>
              <input
                value={translations[locale].title}
                onChange={(e) =>
                  setTranslations((prev) => ({
                    ...prev,
                    [locale]: { ...prev[locale], title: e.target.value },
                  }))
                }
                placeholder={t('translationTitlePlaceholder', { label })}
                aria-label={t('translationTitlePlaceholder', { label })}
                className="min-h-11 w-full rounded-lg border p-3"
              />
              <textarea
                value={translations[locale].body}
                onChange={(e) =>
                  setTranslations((prev) => ({
                    ...prev,
                    [locale]: { ...prev[locale], body: e.target.value },
                  }))
                }
                placeholder={t('translationBodyPlaceholder', { label })}
                aria-label={t('translationBodyPlaceholder', { label })}
                rows={3}
                className="w-full rounded-lg border p-3"
              />
            </fieldset>
          ))}
        </details>
        <select
          aria-label={t('guideVisibilityLabel')}
          value={visibility}
          onChange={(e) => setVisibility(e.target.value as 'public' | 'private')}
          className="w-full rounded-lg border p-3"
        >
          <option value="private">{t('visibilityPrivate')}</option>
          <option value="public">{t('visibilityPublic')}</option>
        </select>
        {/* 긴 폼에서도 저장 버튼과 결과가 항상 보이게 하단 고정 */}
        <div className={STICKY_SAVE_BAR_CLASS}>
          <button
            disabled={busy}
            className="min-h-11 rounded-lg bg-neutral-900 px-5 py-2 font-semibold text-white disabled:opacity-50"
          >
            {busy ? t('saving') : editingId ? t('saveGuideEdit') : t('addGuide')}
          </button>
          {editingId && (
            <button
              type="button"
              disabled={busy}
              onClick={resetForm}
              className="min-h-11 rounded-lg border px-4 py-2 disabled:opacity-50"
            >
              {t('cancel')}
            </button>
          )}
          {formNotice && (
            <p role="status" aria-live="polite" className="min-w-0 flex-1 text-sm font-semibold break-words">
              {formNotice}
            </p>
          )}
        </div>
      </form>

      <ul className="mt-5 space-y-2">
        {contents.length === 0 && (
          <li className="rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600">
            {t('noGuideItems')}
          </li>
        )}
        {contents.map((item) => (
          <li
            key={item.id}
            className={`rounded-xl border p-3 ${
              isStaleReview(item) ? 'border-red-300 bg-red-50/60' : ''
            }`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-neutral-500">{guideCategoryLabel(item.category, t)}</span>
              <span className="font-semibold break-words">{item.title}</span>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">
                {item.visibility === 'public' ? t('publicSetting') : t('hiddenSetting')}
              </span>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">
                {item.reviewedAt ? t('reviewed') : t('unreviewed')}
              </span>
              {isStaleReview(item) && (
                <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">
                  {t('edgeStaleReviewBadge', {
                    days: staleReviewAgeDays(item) ?? 0,
                  })}
                </span>
              )}
              {savedTranslations.some((row) => row.contentId === item.id) && (
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">
                  {t('translationBadge', {
                    locales: savedTranslations
                      .filter((row) => row.contentId === item.id)
                      .map((row) => row.locale)
                      .join('·'),
                  })}
                </span>
              )}
            </div>
            <p className="mt-1 line-clamp-2 text-sm break-words text-neutral-600">{item.body}</p>
            <div className="mt-2 flex flex-wrap gap-2 text-sm">
              <button onClick={() => startEdit(item)} className="min-h-11 rounded-lg border px-3 py-1.5">
                {t('edit')}
              </button>
              {!isPublicContent(item) && (
                <button
                  onClick={() =>
                    void handleQuick(
                      item,
                      { visibility: 'public', reviewedAt: new Date().toISOString() },
                      t('guideMarkedPublic'),
                    )
                  }
                  disabled={busy}
                  className="rounded-lg border px-3 py-1.5 font-semibold disabled:opacity-50"
                >
                  {t('markReviewedPublic')}
                </button>
              )}
              {item.visibility === 'public' ? (
                <button
                  onClick={() =>
                    void handleQuick(item, { visibility: 'private' }, t('guideHidden'))
                  }
                  disabled={busy}
                  className="min-h-11 rounded-lg border px-3 py-1.5 disabled:opacity-50"
                >
                  {t('hideGuide')}
                </button>
              ) : (
                <button
                  onClick={() =>
                    void handleQuick(item, { visibility: 'private' }, t('guideHiddenNotApplicable'))
                  }
                  disabled={busy}
                  className="min-h-11 rounded-lg border px-3 py-1.5 disabled:opacity-50"
                >
                  {t('notApplicable')}
                </button>
              )}
              <button
                onClick={() => void handleDelete(item)}
                disabled={busy}
                className="rounded-lg border px-3 py-1.5 text-red-700 disabled:opacity-50"
              >
                {t('delete')}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
