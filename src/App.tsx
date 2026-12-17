import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  duplicateProperty,
  uniqueSlug,
  validateProperty,
  visibleProperties,
  type Property,
  type PropertyType,
} from './lib/properties'
import { isSupabaseConfigured, supabase } from './lib/supabase'

const TYPES: PropertyType[] = ['원룸', '오피스텔', '투룸', '레지던스']
const DEMO_KEY = 'stay-concierge-demo-properties'

function loadDemo(): Property[] {
  try {
    return JSON.parse(localStorage.getItem(DEMO_KEY) ?? '[]') as Property[]
  } catch {
    return []
  }
}

export default function App() {
  const [userId, setUserId] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [properties, setProperties] = useState<Property[]>(loadDemo)
  const [editing, setEditing] = useState<Property | null>(null)
  const [name, setName] = useState('')
  const [type, setType] = useState<PropertyType>('원룸')
  const [contactGuide, setContactGuide] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!supabase) return
    void supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user.id ?? null))
    const { data } = supabase.auth.onAuthStateChange((_e, session) =>
      setUserId(session?.user.id ?? null),
    )
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!isSupabaseConfigured) localStorage.setItem(DEMO_KEY, JSON.stringify(properties))
  }, [properties])

  const mine = useMemo(
    () => (userId ? visibleProperties(userId, properties) : []),
    [userId, properties],
  )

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

  function saveProperty(e: FormEvent) {
    e.preventDefault()
    if (!userId) return
    const error = validateProperty({ name })
    if (error) {
      setMessage(error)
      return
    }
    if (editing) {
      setProperties((prev) =>
        prev.map((p) =>
          p.id === editing.id ? { ...p, name: name.trim(), type, contactGuide } : p,
        ),
      )
      setMessage('숙소를 수정했어요.')
    } else {
      const property: Property = {
        id: crypto.randomUUID(),
        ownerId: userId,
        name: name.trim(),
        type,
        publicSlug: uniqueSlug(name, properties.map((p) => p.publicSlug)),
        contactGuide,
        coverImageUrl: '',
        published: false,
        isActive: true,
        createdAt: new Date().toISOString(),
      }
      setProperties((prev) => [...prev, property])
      setMessage('숙소를 등록했어요. 안내 검수 후 발행하세요.')
    }
    setEditing(null)
    setName('')
    setContactGuide('')
  }

  function startEdit(p: Property) {
    setEditing(p)
    setName(p.name)
    setType(p.type)
    setContactGuide(p.contactGuide)
  }

  function duplicate(p: Property) {
    const { property } = duplicateProperty(
      p,
      [],
      properties.map((x) => x.publicSlug),
      () => crypto.randomUUID(),
      new Date().toISOString(),
    )
    setProperties((prev) => [...prev, property])
    setMessage('숙소를 복제했어요. 새 숙소는 미발행 상태입니다.')
  }

  if (!userId) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-10">
        <p className="text-sm font-semibold tracking-wide text-neutral-500">Stay Concierge LITE</p>
        <h1 className="mt-2 text-3xl font-bold">운영자 로그인</h1>
        <p className="mt-2 text-sm text-neutral-600">
          생활형 숙소 안내·요청·퇴실을 숙소명 단위로 관리합니다.
        </p>
        {!isSupabaseConfigured && (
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
        {!isSupabaseConfigured && (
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

  return (
    <main className="mx-auto max-w-3xl px-5 py-8">
      <header className="flex items-center justify-between">
        <div>
          <p className="text-sm font-semibold text-neutral-500">Stay Concierge LITE</p>
          <h1 className="text-2xl font-bold">내 숙소</h1>
        </div>
        <button
          onClick={() => {
            void supabase?.auth.signOut()
            setUserId(null)
          }}
          className="rounded-lg border px-3 py-2 text-sm"
        >
          로그아웃
        </button>
      </header>

      {message && <p className="mt-4 rounded-lg bg-neutral-100 p-3 text-sm">{message}</p>}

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
        <div className="flex gap-2">
          <button className="rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white">
            {editing ? '수정 저장' : '등록'}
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
        {mine.length === 0 && (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600">
            아직 등록한 숙소가 없어요. 위에서 첫 숙소를 등록해 보세요.
          </p>
        )}
        {mine.map((p) => (
          <article key={p.id} className="rounded-xl border p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-bold">{p.name}</h3>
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
            <p className="mt-1 text-sm text-neutral-600">공개 주소: /s/{p.publicSlug}</p>
            {p.contactGuide && <p className="mt-1 text-sm">{p.contactGuide}</p>}
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              <button onClick={() => startEdit(p)} className="rounded-lg border px-3 py-1.5">
                수정
              </button>
              <button onClick={() => duplicate(p)} className="rounded-lg border px-3 py-1.5">
                복제
              </button>
              <button
                onClick={() =>
                  setProperties((prev) =>
                    prev.map((x) =>
                      x.id === p.id
                        ? {
                            ...x,
                            isActive: !x.isActive,
                            published: x.isActive ? false : x.published,
                          }
                        : x,
                    ),
                  )
                }
                className="rounded-lg border px-3 py-1.5"
              >
                {p.isActive ? '비활성화' : '다시 활성화'}
              </button>
            </div>
          </article>
        ))}
      </section>
    </main>
  )
}
