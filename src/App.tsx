import { friendlyErrorMessage } from './lib/friendlyError'
import { onboardingProgress, onboardingSteps } from './lib/onboarding'
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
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
import QrCode from './components/QrCode'
import AuthPanel from './components/AuthPanel'
import PasswordInput from './components/PasswordInput'
import { isRecoveryHash, parseAuthHashError } from './lib/auth'
import {
  copyCoverPhoto,
  copyGuidePhoto,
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
  fetchContents,
  fetchMyProfile,
  fetchMyProperties,
  insertContents,
  insertProperty,
  saveContent,
  updateProperty,
  uploadCoverPhoto,
  uploadGuidePhoto,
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
import { APP_ENV_LABELS } from './lib/env'
import { LanguageSwitcher, useI18n } from './lib/i18n'
import { validateVideoUrl } from './lib/media'
import { isFeatureEnabled } from './lib/features'
import {
  prepareCoverPhoto,
  prepareGuidePhoto,
  validateGuidePhotoFile,
} from './lib/guidePhoto'
import { reportError } from './lib/errors'
import {
  MAX_COVER_PHOTOS,
  normalizeCoverPhotos,
  type CoverPhoto,
} from './lib/boardFeatures'
import { needsMfaStepUp } from './lib/mfa'

const PublicGuidePage = lazy(() => import('./components/PublicGuidePage'))
const GuestRequestPages = lazy(() => import('./components/GuestRequestPage'))
const CheckoutPages = lazy(() => import('./components/CheckoutPage'))
const OperatorRequests = lazy(() => import('./components/OperatorRequests'))
const OperatorCheckout = lazy(() => import('./components/OperatorCheckout'))
const OperatorSettings = lazy(() => import('./components/OperatorSettings'))
const DeleteAccount = lazy(() => import('./components/DeleteAccount'))
const MasterPanel = lazy(() => import('./components/MasterPanel'))
const MfaSettings = lazy(() => import('./components/MfaSettings'))
const MfaChallenge = lazy(() => import('./components/MfaChallenge'))
const ReservationPage = lazy(() => import('./components/ReservationPage'))
const OperatorExtras = lazy(() => import('./components/OperatorExtras'))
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
      onClick={() => void promptEvent.prompt()}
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

const errorMessage = friendlyErrorMessage

export default function App() {
  const route = parseRoute(window.location.pathname)
  let page: import('react').ReactNode
  if (route.kind === 'sample') page = <PublicGuidePage slug="sample" sample />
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
  } else if (route.kind === 'services' || route.kind === 'myService') {
    page = <GuestExtrasPages kind={route.kind} slug={route.slug} />
  } else page = <OperatorApp />
  return (
    <>
      <OfflineBanner />
      <Suspense fallback={<PageFallback />}>{page}</Suspense>
    </>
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
    <p role="alert" className="mx-auto mt-4 max-w-3xl rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
      {t('offlineNotice')}
    </p>
  )
}

function OnboardingChecklist({
  propertyCount,
  publicGuideCount,
  published,
}: {
  propertyCount: number
  publicGuideCount: number
  published: boolean
}) {
  const { t } = useI18n()
  const [dismissed, setDismissed] = useState(
    () => localStorage.getItem('stay-concierge-onboarding-dismissed') === '1',
  )
  const steps = onboardingSteps({ propertyCount, publicGuideCount, published })
  const progress = onboardingProgress(steps)
  if (dismissed || progress.complete) return null
  return (
    <section aria-label={t('gettingStarted')} className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">{t('gettingStarted')} ({progress.doneCount}/{progress.total})</h2>
        <button
          type="button"
          onClick={() => {
            localStorage.setItem('stay-concierge-onboarding-dismissed', '1')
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
  const { t } = useI18n()
  const [userId, setUserId] = useState<string | null>(null)
  const [userEmail, setUserEmail] = useState('')
  const [recovery, setRecovery] = useState(() => isRecoveryHash(window.location.hash))
  const [authMessage] = useState(() => parseAuthHashError(window.location.hash) ?? '')
  const [properties, setProperties] = useState<Property[]>(() =>
    isSupabaseConfigured ? [] : loadDemoProperties(),
  )
  const [contents, setContents] = useState<ContentItem[]>(() =>
    isSupabaseConfigured ? [] : loadDemo<ContentItem>(DEMO_CONTENTS_KEY),
  )
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editing, setEditing] = useState<Property | null>(null)
  const [name, setName] = useState('')
  const [type, setType] = useState<PropertyType>('원룸')
  const [contactGuide, setContactGuide] = useState('')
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
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [publishConfirmed, setPublishConfirmed] = useState(false)
  const [role, setRole] = useState<Role | null>(null)
  const [suspendedReason, setSuspendedReason] = useState<string | null>(null)
  const [aal, setAal] = useState<string | null>(null)
  const [mfaRequired, setMfaRequired] = useState<boolean | null>(null)

  const demo = !isSupabaseConfigured

  useEffect(() => {
    if (!supabase) return
    void supabase.auth.getSession().then(({ data }) => {
      setUserId(data.session?.user.id ?? null)
      setUserEmail(data.session?.user.email ?? '')
    })
    void supabase.auth.mfa
      .getAuthenticatorAssuranceLevel()
      .then(({ data }) => setAal(data?.currentLevel ?? null))
      .catch(() => setAal(null))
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

  const reloadProperties = useCallback(async (uid: string) => {
    if (!isSupabaseConfigured) return
    setLoading(true)
    try {
      const rows = await fetchMyProperties(uid)
      setProperties(rows)
      setSelectedId((prev) => prev ?? rows[0]?.id ?? null)
    } catch (e) {
      setMessage(`숙소를 불러오지 못했어요: ${errorMessage(e)}`)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (userId && isSupabaseConfigured) void reloadProperties(userId)
  }, [userId, reloadProperties])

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
          profile?.suspendedAt ? profile.suspensionReason || '운영 정책 위반' : null,
        )
      })
      .catch(() => {
        if (!cancelled) setRole('operator')
      })
    return () => {
      cancelled = true
    }
  }, [userId])

  const mine = useMemo(
    () => (userId ? visibleProperties(userId, properties) : []),
    [userId, properties],
  )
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
        if (!cancelled) setMessage(`안내를 불러오지 못했어요: ${errorMessage(e)}`)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedId, userId])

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
    setAccess({ ...EMPTY_PROPERTY_ACCESS })
    setAccessLoaded(true)
    setName('')
    setContactGuide('')
    setReviewUrl('')
    setCheckoutItemsText(DEFAULT_CHECKOUT_ITEMS.join('\n'))
    clearCoverDrafts()
  }

  function handleCoverPhotoSelect(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length === 0) return
    if (demo) {
      setMessage('데모 모드에서는 대표사진을 업로드할 수 없어요.')
      return
    }
    const room = MAX_COVER_PHOTOS - coverDrafts.length
    if (room <= 0) {
      setMessage(`대표사진은 최대 ${MAX_COVER_PHOTOS}장까지 올릴 수 있어요.`)
      return
    }
    const accepted: Array<CoverPhoto & { key: string; file: File }> = []
    for (const file of files.slice(0, room)) {
      const error = validateGuidePhotoFile(file, 'original')
      if (error) {
        accepted.forEach((draft) => URL.revokeObjectURL(draft.url))
        setMessage(error)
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
        ? `대표사진은 최대 ${MAX_COVER_PHOTOS}장이라 ${room}장만 추가했어요. 저장할 때 압축해 업로드합니다.`
        : '선택한 사진은 저장할 때 압축해 업로드합니다.',
    )
  }

  function removeCoverDraft(key: string) {
    setCoverDrafts((prev) => {
      const target = prev.find((draft) => draft.key === key)
      if (target?.file) URL.revokeObjectURL(target.url)
      return prev.filter((draft) => draft.key !== key)
    })
    setCoverPhotoStatus('저장하면 사진 목록이 반영됩니다.')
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

  async function saveProperty(e: FormEvent) {
    e.preventDefault()
    if (!userId || busy) return
    const error = validateProperty({ name }) ?? validateReviewUrl(reviewUrl)
    if (error) {
      setMessage(error)
      return
    }
    const hasNewCoverPhoto = coverDrafts.some((draft) => draft.file)
    if (hasNewCoverPhoto && demo) {
      setMessage('데모 모드에서는 대표사진을 업로드할 수 없어요.')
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
    setCoverPhotoStatus(hasNewCoverPhoto ? '숙소를 저장하는 중…' : coverPhotoStatus)
    let saved: Property
    let templateCount: number | null = null
    try {
      if (editing) {
        const updated: Property = {
          ...editing,
          name: name.trim(),
          type,
          contactGuide,
          ...baseCoverFields,
          reviewUrl: reviewUrl.trim(),
          checkoutItems: parseCheckoutItemsText(checkoutItemsText),
        }
        saved = demo ? updated : await updateProperty(updated)
      } else {
        const property: Property = {
          id: crypto.randomUUID(),
          ownerId: userId,
          name: name.trim(),
          type,
          publicSlug: uniqueSlug(name, properties.map((p) => p.publicSlug)),
          contactGuide,
          ...baseCoverFields,
          published: false,
          isActive: true,
          createdAt: new Date().toISOString(),
          reviewUrl: reviewUrl.trim(),
          checkoutItems: parseCheckoutItemsText(checkoutItemsText),
        }
        saved = demo ? property : await insertProperty(property)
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
      setMessage(`저장하지 못했어요: ${errorMessage(err)}`)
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
        accessSuffix = ` 다만 와이파이·출입 정보는 저장하지 못했어요: ${errorMessage(err)}`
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
              `대표사진 ${finalPhotos.length + 1}/${coverDrafts.length} 압축·업로드 중… (위치정보 제거, 긴 변 1600px)`,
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
      resetPropertyForm()
      setMessage(
        (cleanupOk
          ? templateCount !== null
            ? `숙소를 등록하고 한국형 템플릿 ${templateCount}개를 초안으로 만들었어요. 실제 정보로 수정하고 검수해 주세요.`
            : wasEditing
              ? '숙소를 수정했어요.'
              : '숙소를 등록했어요. 안내를 추가하고 검수 후 발행하세요.'
          : '숙소는 저장했어요. 이전 대표사진 파일 정리에 실패해 오류 로그에 기록했습니다.') +
          accessSuffix,
      )
    } catch (err) {
      // 숙소 본문은 이미 저장됐고 선택한 사진은 그대로 둬서 다시 저장하면 재시도된다.
      setEditing(saved)
      setCoverPhotoStatus('대표사진 저장에 실패했어요. 다시 저장하면 재시도합니다.')
      setMessage(`숙소는 저장했지만 대표사진은 저장하지 못했어요: ${errorMessage(err)}`)
    } finally {
      setBusy(false)
    }
  }

  function startEdit(p: Property) {
    setEditing(p)
    setName(p.name)
    setType(p.type)
    setContactGuide(p.contactGuide)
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
          setMessage(
            `와이파이·출입 정보를 불러오지 못했어요. 이 항목은 이번 저장에서 바꾸지 않습니다: ${errorMessage(err)}`,
          )
        })
    }
  }

  async function duplicate(p: Property) {
    if (busy) return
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
          const sourcePath = sourceByIndex[index]?.imageStoragePath ?? ''
          if (!sourcePath) {
            next.push(item)
            continue
          }
          try {
            const copiedPhoto = await copyGuidePhoto({
              sourcePath,
              ownerId: saved.ownerId,
              propertyId: saved.id,
              contentId: item.id,
            })
            next.push(
              await saveContent({
                ...item,
                imageUrl: copiedPhoto.imageUrl,
                imageStoragePath: copiedPhoto.imageStoragePath,
              }),
            )
          } catch (err) {
            // 원본 파일을 공유하면 원본 삭제 시 복제본 사진이 깨지므로 비운다.
            photoCopyFailures += 1
            void reportError('guide_photo_cleanup_failed', err)
            next.push(await saveContent({ ...item, imageUrl: '', imageStoragePath: '' }))
          }
        }
        inserted = next
      }
      setProperties((prev) => [...prev, saved])
      setContents((prev) => [...prev, ...inserted])
      setSelectedId(saved.id)
      setMessage(
        photoCopyFailures || coverCopyFailures
          ? `숙소를 복제했어요.${coverCopyFailures ? ` 대표사진 ${coverCopyFailures}장은 복사하지 못해 뺐습니다.` : ''}${
              photoCopyFailures
                ? ` 안내 사진 ${photoCopyFailures}장은 복사하지 못해 비워 뒀습니다.`
                : ''
            }`
          : '숙소를 복제했어요. 새 숙소와 안내는 미발행·미검수 상태입니다.',
      )
    } catch (err) {
      setMessage(`복제하지 못했어요: ${errorMessage(err)}`)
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
      setMessage(`저장하지 못했어요: ${errorMessage(err)}`)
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
            setAal('aal2')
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
        <h1 className="text-2xl font-bold">이용이 정지된 계정이에요</h1>
        <p className="mt-3 text-sm leading-relaxed text-neutral-700">
          운영 정책에 따라 숙소 안내 발행과 요청 접수가 중단됐습니다.
        </p>
        <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-900">
          사유: {suspendedReason}
        </p>
        <p className="mt-3 text-sm text-neutral-600">
          이의가 있으면 서비스 운영자에게 문의해 주세요. 정지 해제는 관리자만 할 수 있습니다.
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

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-neutral-500">
            Stay Concierge LITE · {APP_ENV_LABELS[appEnv]}
          </p>
          <h1 className="text-2xl font-bold">{t('myProperties')}</h1>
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
            setAal(null)
            setProperties(demo ? properties : [])
            setSelectedId(null)
          }}
          className="shrink-0 rounded-lg border px-3 py-2 text-sm"
        >
          로그아웃
        </button>
        </div>
      </header>

      {demo && (
        <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {t('demoModeNotice')}
        </p>
      )}
      {message && (
        <p role="status" aria-live="polite" className="mt-4 rounded-lg bg-neutral-100 p-3 text-sm break-words">
          {message}
        </p>
      )}
      <OnboardingChecklist
        propertyCount={mine.length}
        publicGuideCount={publicCount}
        published={Boolean(selected?.published)}
      />
      {loading && (
        <div className="mt-4" aria-busy="true">
          <div className="h-20 animate-pulse rounded-xl bg-neutral-100" />
          <p className="mt-2 text-sm text-neutral-700">{t('loading')}</p>
        </div>
      )}

      <form onSubmit={saveProperty} className="mt-6 space-y-3 rounded-xl border p-4">
        <h2 className="font-bold">{editing ? t('propertyEdit') : t('propertyRegister')}</h2>
        <input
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
          {TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <input
          value={contactGuide}
          onChange={(e) => setContactGuide(e.target.value)}
          placeholder={t('contactGuide')}
          aria-label={t('contactGuide')}
          className="w-full rounded-lg border p-3"
        />
        <fieldset className="rounded-lg border p-3">
          <legend className="px-1 text-sm font-semibold">와이파이·출입 정보</legend>
          <p className="text-sm text-neutral-600 break-words">
            와이파이 이름·비밀번호는 공개 안내(QR)에 표시됩니다. 출입 안내와 도어 코드는
            공개 안내에 나오지 않고, 예약자 전용 링크에서 숙박 기간에만 보입니다.
          </p>
          {editing && !accessLoaded && (
            <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900 break-words">
              저장된 와이파이·출입 정보를 불러오는 중이거나 불러오지 못했어요. 불러오기
              전에는 이 항목을 수정할 수 없고, 저장해도 기존 값이 지워지지 않습니다.
            </p>
          )}
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              value={access.ssid}
              disabled={!accessLoaded}
              onChange={(e) => setAccess({ ...access, ssid: e.target.value })}
              placeholder="와이파이 이름 (SSID)"
              aria-label="와이파이 이름"
              className="min-h-11 w-full rounded-lg border p-3 disabled:opacity-50"
            />
            <PasswordInput
              value={access.password}
              disabled={!accessLoaded}
              onChange={(e) => setAccess({ ...access, password: e.target.value })}
              placeholder="와이파이 비밀번호"
              aria-label="와이파이 비밀번호"
              className="min-h-11 w-full rounded-lg border p-3 disabled:opacity-50"
            />
            <select
              value={access.security || 'WPA'}
              disabled={!accessLoaded}
              onChange={(e) => setAccess({ ...access, security: e.target.value })}
              aria-label="와이파이 보안 방식"
              className="min-h-11 w-full rounded-lg border p-3 disabled:opacity-50"
            >
              <option value="WPA">WPA/WPA2</option>
              <option value="WEP">WEP</option>
              <option value="nopass">비밀번호 없음</option>
            </select>
            <PasswordInput
              value={access.doorCode}
              disabled={!accessLoaded}
              onChange={(e) => setAccess({ ...access, doorCode: e.target.value })}
              placeholder="도어 코드 (비공개, 예약자 전용)"
              aria-label="도어 코드"
              className="min-h-11 w-full rounded-lg border p-3 disabled:opacity-50"
            />
          </div>
          <textarea
            value={access.accessGuide}
            disabled={!accessLoaded}
            onChange={(e) => setAccess({ ...access, accessGuide: e.target.value })}
            placeholder="출입 안내 (비공개, 예약자 전용. 예: 공동현관 비밀번호, 엘리베이터 이용법)"
            aria-label="출입 안내"
            rows={3}
            className="mt-3 w-full rounded-lg border p-3 disabled:opacity-50"
          />
          <p className="mt-2 text-xs text-red-700 break-words">
            도어 코드와 출입 안내는 예약자 전용 링크를 받은 사람만 숙박 기간에 볼 수
            있습니다. 공개 안내 본문에는 적지 마세요.
          </p>
        </fieldset>
        <fieldset className="rounded-lg border p-3">
          <legend className="px-1 text-sm font-semibold">
            대표 사진 (선택, 최대 {MAX_COVER_PHOTOS}장 · {coverDrafts.length}/
            {MAX_COVER_PHOTOS})
          </legend>
          <p className="text-sm text-neutral-600 break-words">
            + 버튼을 눌러 사진을 골라 주세요. 첫 장이 대표 사진으로 공개 안내
            상단과 숙소 목록에 보입니다. 공개 주소로 저장되니 신분증·도어락
            번호처럼 민감한 내용은 올리지 마세요.
          </p>
          {demo && (
            <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900 break-words">
              데모 모드에서는 대표사진 업로드가 비활성화돼 있어요.
            </p>
          )}
          <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
            {coverDrafts.map((draft, index) => (
              <figure key={draft.key} className="min-w-0">
                <div className="relative">
                  <img
                    src={draft.url}
                    alt={`대표 사진 ${index + 1} 미리보기`}
                    onError={(e) => {
                      e.currentTarget.style.display = 'none'
                    }}
                    className="aspect-square w-full rounded-lg border object-cover"
                  />
                  {index === 0 && (
                    <span className="absolute left-1 top-1 rounded-full bg-neutral-900 px-2 py-0.5 text-xs font-semibold text-white">
                      대표
                    </span>
                  )}
                </div>
                <figcaption className="mt-1 flex flex-wrap gap-1">
                  {index !== 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => makeCoverFirst(draft.key)}
                      aria-label={`대표 사진 ${index + 1}을 대표로 지정`}
                      className="min-h-11 rounded-lg border px-2 py-1 text-xs font-semibold disabled:opacity-50"
                    >
                      대표로
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => removeCoverDraft(draft.key)}
                    aria-label={`대표 사진 ${index + 1} 삭제`}
                    className="min-h-11 rounded-lg border px-2 py-1 text-xs font-semibold text-red-700 disabled:opacity-50"
                  >
                    삭제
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
                사진 추가
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  disabled={demo || busy}
                  onChange={handleCoverPhotoSelect}
                  className="sr-only"
                  aria-label="대표 사진 파일 선택"
                />
              </label>
            )}
          </div>
          {coverDrafts.length >= MAX_COVER_PHOTOS && (
            <p className="mt-2 text-sm text-neutral-600 break-words">
              대표사진 {MAX_COVER_PHOTOS}장이 다 찼어요. 더 올리려면 한 장을
              먼저 삭제해 주세요.
            </p>
          )}
          <p className="mt-2 text-xs text-neutral-600 break-words">
            JPEG·PNG·WebP, 원본 15MB 이하. 저장할 때 긴 변 1600px로 줄이고
            위치정보(EXIF)를 제거하며, 압축 후 5MB 이하만 업로드합니다.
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
          <span className="font-semibold">퇴실 체크 항목</span>
          <span className="mt-0.5 block text-neutral-600">
            한 줄에 하나씩 적어 주세요. 이용자 퇴실 화면에 그대로 나옵니다.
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
            한국형 템플릿으로 안내 초안 만들기 (난방·온수·분리수거 등, 검수 전 비공개)
          </label>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            disabled={busy}
            className="rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50"
          >
            {busy ? t('saving') : editing ? t('saveChanges') : t('register')}
          </button>
          {editing && (
            <button
              type="button"
              onClick={resetPropertyForm}
              disabled={busy}
              className="rounded-lg border px-4 py-2 disabled:opacity-50"
            >
              {t('cancel')}
            </button>
          )}
        </div>
      </form>

      <section className="mt-6 space-y-3">
        {mine.length === 0 && !loading && (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600">
            {t('noPropertiesYet')}
          </p>
        )}
        {mine.map((p) => (
          <article
            key={p.id}
            className={`rounded-xl border p-4 ${p.id === selectedId ? 'border-neutral-900' : ''}`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-bold break-words">{p.name}</h3>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">{p.type}</span>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">
                {p.published ? t('published') : t('unpublished')}
              </span>
              {!p.isActive && (
                <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700">
                  {t('inactive')}
                </span>
              )}
            </div>
            <p className="mt-1 text-sm break-all text-neutral-600">
              {t('publicAddress')}: /g/{p.publicSlug}
            </p>
            {p.contactGuide && <p className="mt-1 text-sm break-words">{p.contactGuide}</p>}
            {p.coverImageUrl && (
              <img
                key={p.coverImageUrl}
                src={p.coverImageUrl}
                alt={`${p.name} 대표 사진`}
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
              <button
                onClick={() =>
                  void patchProperty(
                    p,
                    { isActive: !p.isActive, published: p.isActive ? false : p.published },
                    p.isActive ? '숙소를 비활성화했어요.' : '숙소를 다시 활성화했어요.',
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

      <OperatorRequests properties={mine} demo={demo} />

      <OperatorCheckout properties={mine} demo={demo} />

      <OperatorExtras properties={mine} demo={demo} selectedId={selectedId} />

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
          setAal(null)
          setProperties(demo ? [] : [])
          setContents(demo ? [] : contents)
          setSelectedId(null)
          setMessage('탈퇴가 완료됐어요. 그동안 이용해 주셔서 감사합니다.')
        }}
      />

      <MasterPanel role={role} aal={aal} demo={demo} />

      {selected && (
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

          <section className="mt-6 rounded-xl border p-4">
            <h2 className="font-bold">발행</h2>
            <p className="mt-1 text-sm text-neutral-600">
              공개+검수 완료 안내 {publicCount}개. 미검수 항목은 공개 페이지에 나오지 않습니다.
            </p>
            {selected.published ? (
              <div className="mt-3 flex flex-wrap gap-2">
                <a
                  href={guideUrl(origin, selected.publicSlug)}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg border px-3 py-1.5 text-sm font-semibold"
                >
                  공개 안내 열기
                </a>
                <button
                  onClick={() =>
                    void patchProperty(selected, { published: false }, '발행을 중단했어요.')
                  }
                  disabled={busy}
                  className="rounded-lg border px-3 py-1.5 text-sm disabled:opacity-50"
                >
                  발행 중단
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
                  실제 숙소 정보와 건물 규칙을 확인했습니다. 도어락 번호·개인 연락처가 공개
                  안내 본문에 없고, 와이파이 이름·비밀번호는 공개 안내에 표시되는 것을
                  확인했습니다.
                </label>
                <button
                  onClick={() =>
                    void patchProperty(
                      selected,
                      { published: true, isActive: true },
                      '안내를 발행했어요. QR을 인쇄해 숙소에 붙여 주세요.',
                    )
                  }
                  disabled={busy || !publishConfirmed || publicCount === 0}
                  className="mt-3 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50"
                >
                  안내 발행하기
                </button>
                {publicCount === 0 && (
                  <p className="mt-2 text-sm text-amber-800">
                    먼저 안내 항목을 검수 완료(공개)로 바꿔 주세요.
                  </p>
                )}
              </>
            )}
          </section>

          <section className="mt-6">
            <h2 className="font-bold">QR 인쇄</h2>
            <p className="mt-1 text-sm text-neutral-600">
              숙소 QR은 전체 안내로, 가전 QR은 해당 안내 상세로 이동합니다. 미검수 항목의 QR은
              검수 후에만 내용이 보입니다.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <QrCode
                url={guideUrl(origin, selected.publicSlug)}
                label={`${selected.name} 안내`}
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
          </section>
        </>
      )}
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
  // 안내 번역(en/ja/zh). 비워 두면 원문(한국어)이 나간다.
  const [translations, setTranslations] = useState<
    Record<TranslationLocale, { title: string; body: string }>
  >({
    en: { title: '', body: '' },
    ja: { title: '', body: '' },
    zh: { title: '', body: '' },
  })
  const [savedTranslations, setSavedTranslations] = useState<ContentTranslation[]>([])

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

  function resetForm() {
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
  }

  function startEdit(item: ContentItem) {
    setEditingId(item.id)
    setCategory(item.category)
    setTitle(item.title)
    setBody(item.body)
    setProductName(item.productName)
    setLinkUrl(item.linkUrl)
    setImageUrl(item.imageUrl)
    setVideoUrl(item.videoUrl ?? '')
    setVisibility(item.visibility)
    setSortOrder(item.sortOrder)
    setTranslations(translationsFor(item.id))
    setRemovePhoto(false)
    setPhotoPreviewFailed(false)
    clearSelectedPhoto()
  }

  function handlePhotoSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null
    event.target.value = ''
    if (!file) return
    if (demo) {
      onMessage('데모 모드에서는 사진을 업로드할 수 없어요.')
      return
    }
    const error = validateGuidePhotoFile(file, 'original')
    if (error) {
      onMessage(error)
      return
    }
    clearSelectedPhoto()
    setSelectedPhoto(file)
    setPhotoPreviewUrl(URL.createObjectURL(file))
    setRemovePhoto(false)
    setPhotoPreviewFailed(false)
    setPhotoStatus('선택한 사진은 저장할 때 압축해 업로드합니다.')
  }

  async function persist(
    item: ContentItem,
    doneMessage?: string,
    currentContents: ContentItem[] = contents,
  ): Promise<{ saved: ContentItem; next: ContentItem[] }> {
    const saved = demo ? item : await saveContent(item)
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

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!title.trim()) {
      onMessage('안내 제목을 입력해 주세요.')
      return
    }
    const videoError = validateVideoUrl(videoUrl)
    if (videoError) {
      onMessage(videoError)
      return
    }
    if (selectedPhoto && demo) {
      onMessage('데모 모드에서는 사진을 업로드할 수 없어요.')
      return
    }

    const existing = contents.find((c) => c.id === editingId)
    const contentId = editingId ?? crypto.randomUUID()
    const oldImageUrl = existing?.imageUrl ?? ''
    const oldStoragePath = existing?.imageStoragePath ?? ''
    const manualImageUrl = removePhoto ? '' : oldImageUrl
    const photoChanged =
      Boolean(selectedPhoto) || removePhoto || manualImageUrl !== oldImageUrl
    const contentChanged =
      !existing ||
      existing.body !== body ||
      existing.title !== title.trim() ||
      photoChanged

    // 업로드 정책은 안내 행이 있어야 열리므로 먼저 안내를 저장한다.
    // 새 사진을 올리는 동안에는 기존 사진을 그대로 둬서 실패해도 안내가 깨지지 않는다.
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
      videoUrl: videoUrl.trim(),
      visibility,
      sortOrder,
      // 제목·본문·사진을 고치면 다시 검수해야 공개된다.
      reviewedAt: contentChanged ? null : (existing?.reviewedAt ?? null),
    }

    setBusy(true)
    setPhotoStatus(selectedPhoto ? '안내를 저장하는 중…' : '')
    let baseSaved: ContentItem
    let currentContents: ContentItem[]
    try {
      const result = await persist(baseItem)
      baseSaved = result.saved
      currentContents = result.next
      setEditingId(baseSaved.id)
    } catch (err) {
      setPhotoStatus('')
      onMessage(`안내를 저장하지 못했어요: ${errorMessage(err)}`)
      setBusy(false)
      return
    }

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
        onMessage(`안내는 저장했지만 번역은 저장하지 못했어요: ${errorMessage(err)}`)
      }
    }

    try {
      if (selectedPhoto) {
        setPhotoStatus('사진을 압축하는 중… (위치정보 제거, 긴 변 1600px)')
        const prepared = await prepareGuidePhoto(selectedPhoto)
        setPhotoStatus('사진을 업로드하는 중…')
        const uploaded = await uploadGuidePhoto({
          ownerId: property.ownerId,
          propertyId: property.id,
          contentId: baseSaved.id,
          file: prepared,
        })
        try {
          await persist(
            {
              ...baseSaved,
              imageUrl: uploaded.imageUrl,
              imageStoragePath: uploaded.imageStoragePath,
            },
            undefined,
            currentContents,
          )
        } catch (err) {
          // 안내에 연결되지 않은 새 파일은 남기지 않는다.
          await cleanupGuidePhoto(uploaded.imageStoragePath)
          throw err
        }
        const cleanupOk =
          oldStoragePath && oldStoragePath !== uploaded.imageStoragePath
            ? await cleanupGuidePhoto(oldStoragePath)
            : true
        resetForm()
        onMessage(
          cleanupOk
            ? '안내와 사진을 저장했어요.'
            : '안내와 사진은 저장했어요. 이전 사진 파일 정리에 실패해 오류 로그에 기록했습니다.',
        )
        return
      }

      const cleanupOk =
        oldStoragePath && baseSaved.imageStoragePath !== oldStoragePath
          ? await cleanupGuidePhoto(oldStoragePath)
          : true
      resetForm()
      onMessage(
        cleanupOk
          ? '안내를 저장했어요.'
          : '안내는 저장했어요. 이전 사진 파일 정리에 실패해 오류 로그에 기록했습니다.',
      )
    } catch (err) {
      // 안내 본문은 이미 저장됐고 선택한 사진은 그대로 둬서 다시 저장하면 재시도된다.
      setPhotoStatus('사진 저장에 실패했어요. 다시 저장하면 재시도합니다.')
      onMessage(`안내는 저장했지만 사진은 저장하지 못했어요: ${errorMessage(err)}`)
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
      const cleanupOk = await cleanupGuidePhoto(item.imageStoragePath ?? '')
      onMessage(
        cleanupOk
          ? '안내를 삭제했어요.'
          : '안내는 삭제했어요. 사진 파일 정리에 실패해 오류 로그에 기록했습니다.',
      )
    } catch (err) {
      onMessage(`삭제하지 못했어요: ${errorMessage(err)}`)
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
      onMessage(`저장하지 못했어요: ${errorMessage(err)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-6 rounded-xl border p-4">
      <h2 className="font-bold">{property.name} 안내 편집</h2>
      <p className="mt-1 text-sm text-neutral-600">
        템플릿 초안을 실제 숙소 정보로 고친 뒤 검수 완료로 바꾸면 공개됩니다. 해당 없는 항목은
        숨기거나 삭제하세요.
      </p>

      <form onSubmit={handleSave} className="mt-4 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full rounded-lg border p-3"
          >
            {CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
            {!CATEGORIES.includes(category as (typeof CATEGORIES)[number]) && (
              <option>{category}</option>
            )}
          </select>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="제목 (예: 세탁기 사용법)"
            className="w-full rounded-lg border p-3"
          />
        </div>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="단계별 설명"
          rows={4}
          className="w-full rounded-lg border p-3"
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input
            value={productName}
            onChange={(e) => setProductName(e.target.value)}
            placeholder="제품명 (선택)"
            className="w-full rounded-lg border p-3"
          />
          <input
            type="number"
            value={sortOrder}
            onChange={(e) => setSortOrder(Number(e.target.value))}
            placeholder="순서"
            className="w-full rounded-lg border p-3"
          />
          <input
            value={videoUrl}
            onChange={(e) => setVideoUrl(e.target.value)}
            placeholder="동영상 URL (선택, https MP4/WebM/MOV)"
            aria-label="동영상 URL"
            className="w-full rounded-lg border p-3"
          />
          <input
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="참고 링크 URL (선택)"
            className="w-full rounded-lg border p-3"
          />
        </div>
        <fieldset className="rounded-lg border p-3">
          <legend className="px-1 text-sm font-semibold">안내 사진 (선택)</legend>
          <p className="text-sm text-neutral-600">
            사진을 파일로 올려 주세요. 공개 안내에서 볼 수 있게 공개 주소로
            저장되니, 신분증·도어락 번호처럼 민감한 내용은 올리지 마세요.
          </p>
          {demo && (
            <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">
              데모 모드에서는 사진 업로드가 비활성화돼 있어요.
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label
              className={`inline-flex min-h-11 items-center rounded-lg border px-3 py-2 text-sm font-semibold ${
                demo || busy ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
              }`}
            >
              {selectedPhoto || imageUrl ? '사진 교체' : '사진 선택'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={demo || busy}
                onChange={handlePhotoSelect}
                className="sr-only"
                aria-label="안내 사진 파일 선택"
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
                  setPhotoStatus('저장하면 사진이 삭제됩니다.')
                }}
                className="min-h-11 rounded-lg border px-3 py-2 text-sm text-red-700 disabled:opacity-50"
              >
                사진 삭제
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
                삭제 취소
              </button>
            )}
          </div>
          <p className="mt-2 text-xs text-neutral-600">
            JPEG·PNG·WebP, 원본 15MB 이하. 저장할 때 긴 변 1600px로 줄이고
            위치정보(EXIF)를 제거하며, 압축 후 5MB 이하만 업로드합니다.
          </p>
          {selectedPhoto && (
            <p className="mt-1 text-xs break-all text-neutral-600">
              선택한 파일: {selectedPhoto.name}
            </p>
          )}
          {(photoPreviewUrl || (!removePhoto && imageUrl)) &&
            (photoPreviewFailed ? (
              <p className="mt-3 rounded-lg bg-neutral-100 p-3 text-sm text-neutral-600">
                사진 미리보기를 불러오지 못했어요. 다른 사진으로 교체해 주세요.
              </p>
            ) : (
              <img
                src={photoPreviewUrl || imageUrl}
                alt="안내 사진 미리보기"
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
        <details className="rounded-lg border p-3">
          <summary className="min-h-11 cursor-pointer text-sm font-semibold break-words">
            번역 입력 (English · 日本語 · 中文, 선택)
          </summary>
          <p className="mt-1 text-sm text-neutral-600 break-words">
            게스트가 해당 언어를 고르면 번역된 제목·본문이 나갑니다. 비워 둔 언어는
            한국어 원문이 나갑니다.
            {demo ? ' 데모 모드에서는 번역이 저장되지 않습니다.' : ''}
          </p>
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
                placeholder={`${label} 제목`}
                aria-label={`${label} 제목`}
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
                placeholder={`${label} 본문`}
                aria-label={`${label} 본문`}
                rows={3}
                className="w-full rounded-lg border p-3"
              />
            </fieldset>
          ))}
        </details>
        <select
          value={visibility}
          onChange={(e) => setVisibility(e.target.value as 'public' | 'private')}
          className="w-full rounded-lg border p-3"
        >
          <option value="private">숨김 (비공개)</option>
          <option value="public">공개 (검수 완료 후 보임)</option>
        </select>
        <div className="flex flex-wrap gap-2">
          <button
            disabled={busy}
            className="rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50"
          >
            {busy ? '저장 중…' : editingId ? '안내 수정 저장' : '안내 추가'}
          </button>
          {editingId && (
            <button
              type="button"
              disabled={busy}
              onClick={resetForm}
              className="rounded-lg border px-4 py-2 disabled:opacity-50"
            >
              취소
            </button>
          )}
        </div>
      </form>

      <ul className="mt-5 space-y-2">
        {contents.length === 0 && (
          <li className="rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600">
            안내 항목이 없어요. 위에서 추가해 주세요.
          </li>
        )}
        {contents.map((item) => (
          <li key={item.id} className="rounded-xl border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-neutral-500">{item.category}</span>
              <span className="font-semibold break-words">{item.title}</span>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">
                {item.visibility === 'public' ? '공개 설정' : '숨김'}
              </span>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">
                {item.reviewedAt ? '검수 완료' : '미검수'}
              </span>
              {savedTranslations.some((row) => row.contentId === item.id) && (
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">
                  번역{' '}
                  {savedTranslations
                    .filter((row) => row.contentId === item.id)
                    .map((row) => row.locale)
                    .join('·')}
                </span>
              )}
            </div>
            <p className="mt-1 line-clamp-2 text-sm break-words text-neutral-600">{item.body}</p>
            <div className="mt-2 flex flex-wrap gap-2 text-sm">
              <button onClick={() => startEdit(item)} className="rounded-lg border px-3 py-1.5">
                수정
              </button>
              {!isPublicContent(item) && (
                <button
                  onClick={() =>
                    void handleQuick(
                      item,
                      { visibility: 'public', reviewedAt: new Date().toISOString() },
                      '검수 완료로 공개했어요.',
                    )
                  }
                  disabled={busy}
                  className="rounded-lg border px-3 py-1.5 font-semibold disabled:opacity-50"
                >
                  검수 완료·공개
                </button>
              )}
              {item.visibility === 'public' ? (
                <button
                  onClick={() =>
                    void handleQuick(item, { visibility: 'private' }, '안내를 숨겼어요.')
                  }
                  disabled={busy}
                  className="min-h-11 rounded-lg border px-3 py-1.5 disabled:opacity-50"
                >
                  숨기기
                </button>
              ) : (
                <button
                  onClick={() =>
                    void handleQuick(item, { visibility: 'private' }, '해당 없음으로 숨겼어요.')
                  }
                  disabled={busy}
                  className="min-h-11 rounded-lg border px-3 py-1.5 disabled:opacity-50"
                >
                  해당 없음
                </button>
              )}
              <button
                onClick={() => void handleDelete(item)}
                disabled={busy}
                className="rounded-lg border px-3 py-1.5 text-red-700 disabled:opacity-50"
              >
                삭제
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
