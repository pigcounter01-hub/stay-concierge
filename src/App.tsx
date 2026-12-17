import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import PublicGuidePage from './components/PublicGuidePage'
import { DEMO_CONTENTS_KEY, DEMO_PROPERTIES_KEY } from './lib/demoGuide'
import QrCode from './components/QrCode'
import { MyRequestPage, RequestFormPage } from './components/GuestRequestPage'
import OperatorRequests from './components/OperatorRequests'
import OperatorSettings from './components/OperatorSettings'
import MasterPanel from './components/MasterPanel'
import { CheckoutPage, FeedbackPage } from './components/CheckoutPage'
import OperatorCheckout from './components/OperatorCheckout'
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
import { isSupabaseConfigured, supabase } from './lib/supabase'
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
  if (route.kind === 'guide') return <PublicGuidePage slug={route.slug} />
  if (route.kind === 'guideContent') {
    return <PublicGuidePage slug={route.slug} contentId={route.contentId} />
  }
  if (route.kind === 'requestForm') return <RequestFormPage slug={route.slug} />
  if (route.kind === 'myRequest') return <MyRequestPage slug={route.slug} />
  if (route.kind === 'checkout') return <CheckoutPage slug={route.slug} />
  if (route.kind === 'feedback') return <FeedbackPage slug={route.slug} />
  return <OperatorApp />
}

function OperatorApp() {
  const [userId, setUserId] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mode, setMode] = useState<'login' | 'signup'>('login')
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
  const [aal, setAal] = useState<string | null>(null)

  const demo = !isSupabaseConfigured

  useEffect(() => {
    if (!supabase) return
    void supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user.id ?? null))
    void supabase.auth.mfa
      .getAuthenticatorAssuranceLevel()
      .then(({ data }) => setAal(data?.currentLevel ?? null))
      .catch(() => setAal(null))
    const { data } = supabase.auth.onAuthStateChange((_e, session) =>
      setUserId(session?.user.id ?? null),
    )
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
        if (!cancelled) setRole(profile?.role ?? 'operator')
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

  async function handleAuth(e: FormEvent) {
    e.preventDefault()
    setMessage('')
    if (!supabase) {
      setMessage('Supabase가 아직 연결되지 않았어요. 아래 데모 로그인을 사용해 주세요.')
      return
    }
    setBusy(true)
    const result =
      mode === 'login'
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password })
    setBusy(false)
    if (result.error) setMessage(result.error.message)
    else if (mode === 'signup') setMessage('가입했어요. 이메일 확인이 필요할 수 있습니다.')
  }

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

  if (!userId) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-10">
        <p className="text-sm font-semibold tracking-wide text-neutral-500">Stay Concierge LITE</p>
        <h1 className="mt-2 text-3xl font-bold">운영자 로그인</h1>
        <p className="mt-2 text-sm text-neutral-600">
          생활형 숙소 안내·요청·퇴실을 숙소명 단위로 관리합니다.
        </p>
        {demo && (
          <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            Supabase 프로젝트가 아직 연결되지 않아 로컬 데모 모드입니다. 실제 데이터는 서버에
            저장되지 않습니다.
          </p>
        )}
        <form onSubmit={handleAuth} className="mt-6 space-y-3">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="이메일"
            className="w-full rounded-lg border p-3"
          />
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="비밀번호"
            className="w-full rounded-lg border p-3"
          />
          <button
            disabled={busy}
            className="w-full rounded-lg bg-neutral-900 p-3 font-semibold text-white disabled:opacity-50"
          >
            {mode === 'login' ? '로그인' : '가입하기'}
          </button>
        </form>
        <button
          onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}
          className="mt-3 text-sm underline"
        >
          {mode === 'login' ? '계정이 없으면 가입하기' : '이미 계정이 있으면 로그인'}
        </button>
        {demo && (
          <button
            onClick={() => setUserId('demo-operator')}
            className="mt-4 w-full rounded-lg border p-3 font-semibold"
          >
            데모로 둘러보기
          </button>
        )}
        {message && <p className="mt-4 text-sm text-red-700">{message}</p>}
      </main>
    )
  }

  const publicCount = selectedContents.filter(isPublicContent).length
  const origin = window.location.origin

  return (
    <main className="mx-auto max-w-3xl px-5 py-8">
      <header className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-neutral-500">Stay Concierge LITE</p>
          <h1 className="text-2xl font-bold">내 숙소</h1>
        </div>
        <button
          onClick={() => {
            void supabase?.auth.signOut()
            setUserId(null)
            setRole(null)
            setAal(null)
            setProperties(demo ? properties : [])
            setSelectedId(null)
          }}
          className="shrink-0 rounded-lg border px-3 py-2 text-sm"
        >
          로그아웃
        </button>
      </header>

      {demo && (
        <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          로컬 데모 모드입니다. 데이터는 이 브라우저에만 저장됩니다.
        </p>
      )}
      {message && <p className="mt-4 rounded-lg bg-neutral-100 p-3 text-sm">{message}</p>}
      {loading && <p className="mt-4 text-sm text-neutral-600">불러오는 중…</p>}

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
