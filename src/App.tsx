import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react'
import { DEMO_CONTENTS_KEY, DEMO_PROPERTIES_KEY } from './lib/demoGuide'
import QrCode from './components/QrCode'
import AuthPanel from './components/AuthPanel'
import { isRecoveryHash, parseAuthHashError } from './lib/auth'
import {
  deleteContent,
  fetchContents,
  fetchMyProfile,
  fetchMyProperties,
  insertContents,
  insertProperty,
  saveContent,
  updateProperty,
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
import { LanguageSwitcher } from './lib/i18n'
import { validateVideoUrl } from './lib/media'
import { isFeatureEnabled } from './lib/features'

const PublicGuidePage = lazy(() => import('./components/PublicGuidePage'))
const GuestRequestPages = lazy(() => import('./components/GuestRequestPage'))
const CheckoutPages = lazy(() => import('./components/CheckoutPage'))
const OperatorRequests = lazy(() => import('./components/OperatorRequests'))
const OperatorCheckout = lazy(() => import('./components/OperatorCheckout'))
const OperatorSettings = lazy(() => import('./components/OperatorSettings'))
const DeleteAccount = lazy(() => import('./components/DeleteAccount'))
const MasterPanel = lazy(() => import('./components/MasterPanel'))

function PageFallback() {
  return (
    <main className="mx-auto max-w-xl px-4 py-10" aria-busy="true">
      <div className="h-6 w-40 animate-pulse rounded bg-neutral-200" />
      <div className="mt-4 h-24 animate-pulse rounded-xl bg-neutral-100" />
      <p className="mt-3 text-sm text-neutral-600">불러오는 중…</p>
    </main>
  )
}

function InstallButton() {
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
      앱 설치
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
  }))
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : '알 수 없는 오류가 발생했어요.'
}

export default function App() {
  const route = parseRoute(window.location.pathname)
  let page: import('react').ReactNode
  if (route.kind === 'guide') page = <PublicGuidePage slug={route.slug} />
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
  } else page = <OperatorApp />
  return <Suspense fallback={<PageFallback />}>{page}</Suspense>
}

function OperatorApp() {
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
  const [coverImageUrl, setCoverImageUrl] = useState('')
  const [reviewUrl, setReviewUrl] = useState('')
  const [checkoutItemsText, setCheckoutItemsText] = useState(
    DEFAULT_CHECKOUT_ITEMS.join('\n'),
  )
  const [useTemplate, setUseTemplate] = useState(true)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [publishConfirmed, setPublishConfirmed] = useState(false)
  const [role, setRole] = useState<Role | null>(null)
  const [suspendedReason, setSuspendedReason] = useState<string | null>(null)
  const [aal, setAal] = useState<string | null>(null)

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

  async function saveProperty(e: FormEvent) {
    e.preventDefault()
    if (!userId || busy) return
    const error = validateProperty({ name }) ?? validateReviewUrl(reviewUrl)
    if (error) {
      setMessage(error)
      return
    }
    setBusy(true)
    setMessage('')
    try {
      if (editing) {
        const updated: Property = {
          ...editing,
          name: name.trim(),
          type,
          contactGuide,
          coverImageUrl,
          reviewUrl: reviewUrl.trim(),
          checkoutItems: parseCheckoutItemsText(checkoutItemsText),
        }
        const saved = demo ? updated : await updateProperty(updated)
        setProperties((prev) => prev.map((p) => (p.id === saved.id ? saved : p)))
        setMessage('숙소를 수정했어요.')
      } else {
        const property: Property = {
          id: crypto.randomUUID(),
          ownerId: userId,
          name: name.trim(),
          type,
          publicSlug: uniqueSlug(name, properties.map((p) => p.publicSlug)),
          contactGuide,
          coverImageUrl,
          published: false,
          isActive: true,
          createdAt: new Date().toISOString(),
          reviewUrl: reviewUrl.trim(),
          checkoutItems: parseCheckoutItemsText(checkoutItemsText),
        }
        const saved = demo ? property : await insertProperty(property)
        setProperties((prev) => [...prev, saved])
        setSelectedId(saved.id)
        if (useTemplate) {
          const drafts = createTemplateContents(type, saved.id, () => crypto.randomUUID())
          const inserted = demo ? drafts : await insertContents(drafts)
          setContents((prev) => [...prev, ...inserted])
          setMessage(
            `숙소를 등록하고 한국형 템플릿 ${inserted.length}개를 초안으로 만들었어요. 실제 정보로 수정하고 검수해 주세요.`,
          )
        } else {
          setMessage('숙소를 등록했어요. 안내를 추가하고 검수 후 발행하세요.')
        }
      }
      setEditing(null)
      setName('')
      setContactGuide('')
      setCoverImageUrl('')
      setReviewUrl('')
      setCheckoutItemsText(DEFAULT_CHECKOUT_ITEMS.join('\n'))
    } catch (err) {
      // 입력값은 그대로 두고 오류만 알린다.
      setMessage(`저장하지 못했어요: ${errorMessage(err)}`)
    } finally {
      setBusy(false)
    }
  }

  function startEdit(p: Property) {
    setEditing(p)
    setName(p.name)
    setType(p.type)
    setContactGuide(p.contactGuide)
    setCoverImageUrl(p.coverImageUrl)
    setReviewUrl(p.reviewUrl ?? '')
    setCheckoutItemsText(
      (p.checkoutItems?.length ? p.checkoutItems : DEFAULT_CHECKOUT_ITEMS).join('\n'),
    )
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
      const saved = demo ? property : await insertProperty(property)
      const inserted = demo ? copied : await insertContents(copied)
      setProperties((prev) => [...prev, saved])
      setContents((prev) => [...prev, ...inserted])
      setSelectedId(saved.id)
      setMessage('숙소를 복제했어요. 새 숙소와 안내는 미발행·미검수 상태입니다.')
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
          로그아웃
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
      <header className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-neutral-500">
            Stay Concierge LITE · {APP_ENV_LABELS[appEnv]}
          </p>
          <h1 className="text-2xl font-bold">내 숙소</h1>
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
          로컬 데모 모드입니다. 데이터는 이 브라우저에만 저장됩니다.
        </p>
      )}
      {message && <p className="mt-4 rounded-lg bg-neutral-100 p-3 text-sm">{message}</p>}
      {loading && (
        <div className="mt-4" aria-busy="true">
          <div className="h-20 animate-pulse rounded-xl bg-neutral-100" />
          <p className="mt-2 text-sm text-neutral-600">불러오는 중…</p>
        </div>
      )}

      <form onSubmit={saveProperty} className="mt-6 space-y-3 rounded-xl border p-4">
        <h2 className="font-bold">{editing ? '숙소 수정' : '숙소 등록'}</h2>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="숙소명 (예: 신촌 원룸)"
          className="w-full rounded-lg border p-3"
        />
        <select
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
          placeholder="연락 안내 (예: 예약 플랫폼 메시지로 연락해 주세요)"
          className="w-full rounded-lg border p-3"
        />
        <input
          value={coverImageUrl}
          onChange={(e) => setCoverImageUrl(e.target.value)}
          placeholder="대표 사진 URL (선택)"
          className="w-full rounded-lg border p-3"
        />
        <input
          value={reviewUrl}
          onChange={(e) => setReviewUrl(e.target.value)}
          placeholder="외부 후기 링크 URL (선택, 예: 예약 플랫폼 후기 페이지)"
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
            {busy ? '저장 중…' : editing ? '수정 저장' : '등록'}
          </button>
          {editing && (
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="rounded-lg border px-4 py-2"
            >
              취소
            </button>
          )}
        </div>
      </form>

      <section className="mt-6 space-y-3">
        {mine.length === 0 && !loading && (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600">
            아직 등록한 숙소가 없어요. 위에서 첫 숙소를 등록해 보세요.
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
                {p.published ? '발행됨' : '미발행'}
              </span>
              {!p.isActive && (
                <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700">
                  비활성
                </span>
              )}
            </div>
            <p className="mt-1 text-sm break-all text-neutral-600">
              공개 주소: /g/{p.publicSlug}
            </p>
            {p.contactGuide && <p className="mt-1 text-sm break-words">{p.contactGuide}</p>}
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              <button
                onClick={() => {
                  setSelectedId(p.id)
                  setPublishConfirmed(false)
                }}
                className="rounded-lg border px-3 py-1.5 font-semibold"
              >
                안내 편집
              </button>
              <button onClick={() => startEdit(p)} className="rounded-lg border px-3 py-1.5">
                수정
              </button>
              <button
                onClick={() => void duplicate(p)}
                disabled={busy}
                className="rounded-lg border px-3 py-1.5 disabled:opacity-50"
              >
                복제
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
                className="rounded-lg border px-3 py-1.5 disabled:opacity-50"
              >
                {p.isActive ? '비활성화' : '다시 활성화'}
              </button>
            </div>
          </article>
        ))}
      </section>

      <OperatorRequests properties={mine} demo={demo} />

      <OperatorCheckout properties={mine} demo={demo} />

      <OperatorSettings userId={userId} demo={demo} />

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
                  실제 숙소 정보와 건물 규칙을 확인했습니다. 도어락 번호·개인 연락처·와이파이
                  비밀번호가 공개 안내에 없습니다.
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
  }

  async function persist(item: ContentItem, doneMessage: string) {
    const saved = demo ? item : await saveContent(item)
    const exists = contents.some((c) => c.id === saved.id)
    onChange(
      exists ? contents.map((c) => (c.id === saved.id ? saved : c)) : [...contents, saved],
    )
    onMessage(doneMessage)
    return saved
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
    const existing = contents.find((c) => c.id === editingId)
    const item: ContentItem = {
      id: editingId ?? crypto.randomUUID(),
      propertyId: property.id,
      category,
      title: title.trim(),
      body,
      productName: productName.trim(),
      linkUrl: linkUrl.trim(),
      imageUrl: imageUrl.trim(),
      videoUrl: videoUrl.trim(),
      visibility,
      sortOrder,
      // 내용을 고치면 다시 검수해야 공개된다.
      reviewedAt:
        existing && existing.body === body && existing.title === title.trim()
          ? existing.reviewedAt
          : null,
    }
    setBusy(true)
    try {
      await persist(item, '안내를 저장했어요.')
      resetForm()
    } catch (err) {
      onMessage(`안내를 저장하지 못했어요: ${errorMessage(err)}`)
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
      onMessage('안내를 삭제했어요.')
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
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="사진 URL (선택)"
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
              onClick={resetForm}
              className="rounded-lg border px-4 py-2"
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
                  className="rounded-lg border px-3 py-1.5 disabled:opacity-50"
                >
                  숨기기
                </button>
              ) : (
                <button
                  onClick={() =>
                    void handleQuick(item, { visibility: 'private' }, '해당 없음으로 숨겼어요.')
                  }
                  disabled={busy}
                  className="rounded-lg border px-3 py-1.5 disabled:opacity-50"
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
