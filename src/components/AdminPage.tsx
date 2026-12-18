import { Suspense, lazy, useCallback, useEffect, useState, type FormEvent } from 'react'
import { fetchMyProfile } from '../lib/api'
import { validateEmail } from '../lib/auth'
import { appRootUrl } from '../lib/basePath'
import { friendlyErrorMessage } from '../lib/friendlyError'
import { LanguageSwitcher, useI18n } from '../lib/i18n'
import { masterAccess, type Role } from '../lib/master'
import { needsMfaStepUp } from '../lib/mfa'
import { masterPreviewUrl } from '../lib/publicGuide'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import PasswordInput from './PasswordInput'
import Logo from './Logo'

const MasterPanel = lazy(() => import('./MasterPanel'))
const MfaChallenge = lazy(() => import('./MfaChallenge'))
const MfaSettings = lazy(() => import('./MfaSettings'))

type AdminState =
  | 'checking'
  | 'loggedOut'
  | 'notAdmin'
  | 'mfaChallenge'
  | 'mfaEnroll'
  | 'allowed'

/**
 * 관리자 전용 주소 /admin.
 * 운영자 화면과 분리해 관리자 로그인 → MFA → 관리자 대시보드만 보여준다.
 * 일반 운영자 계정이면 권한 없음 안내와 운영자 화면 복귀를 보여준다.
 */
export default function AdminPage() {
  const { locale, t } = useI18n()
  const [state, setState] = useState<AdminState>('checking')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [userEmail, setUserEmail] = useState('')
  const [userId, setUserId] = useState('')
  const [role, setRole] = useState<Role | null>(null)
  const [aal, setAal] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const operatorUrl = appRootUrl(window.location.origin)

  const checkSession = useCallback(async () => {
    if (!supabase || !isSupabaseConfigured) {
      setState('loggedOut')
      return
    }
    try {
      const { data } = await supabase.auth.getSession()
      const user = data.session?.user
      if (!user) {
        setState('loggedOut')
        return
      }
      setUserEmail(user.email ?? '')
      setUserId(user.id)
      const profile = await fetchMyProfile(user.id)
      const nextRole = profile?.role ?? 'operator'
      setRole(nextRole)
      const { data: aalData } = await supabase.auth.mfa
        .getAuthenticatorAssuranceLevel()
        .catch(() => ({ data: null }))
      const nextAal = aalData?.currentLevel ?? null
      setAal(nextAal)
      const access = masterAccess(nextRole, nextAal)
      if (access === 'allowed') {
        setState('allowed')
      } else if (access === 'not_master') {
        setState('notAdmin')
      } else {
        // 관리자이지만 MFA 미완료: 등록된 인증 앱이 있으면 코드 입력,
        // 없으면 등록 안내로 연결한다.
        const stepUp = await needsMfaStepUp().catch(() => true)
        setState(stepUp ? 'mfaChallenge' : 'mfaEnroll')
      }
    } catch (e) {
      setMessage(t('adminLoginFailed', { message: friendlyErrorMessage(e, locale) }))
      setState('loggedOut')
    }
  }, [locale, t])

  useEffect(() => {
    void checkSession()
    if (!supabase) return
    const { data } = supabase.auth.onAuthStateChange(() => {
      void checkSession()
    })
    return () => data.subscription.unsubscribe()
  }, [checkSession])

  async function handleLogin(e: FormEvent) {
    e.preventDefault()
    if (busy || !supabase) return
    const emailError = validateEmail(email, locale)
    if (emailError) {
      setMessage(emailError)
      return
    }
    setBusy(true)
    setMessage('')
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      })
      if (error) throw error
      setPassword('')
      setState('checking')
      await checkSession()
    } catch (err) {
      setPassword('')
      setMessage(t('adminLoginFailed', { message: friendlyErrorMessage(err, locale) }))
    } finally {
      setBusy(false)
    }
  }

  async function signOut() {
    await supabase?.auth.signOut()
    setRole(null)
    setAal(null)
    setUserEmail('')
    setState('loggedOut')
  }

  const header = (
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <Logo size="sm" />
        <p className="mt-3 text-sm font-extrabold tracking-wide text-red-800">
          {t('adminOnlyNotice')}
        </p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-neutral-950">
          {t('mstTitle')}
        </h1>
        {userEmail && (
          <p className="mt-1 text-sm font-semibold break-all text-neutral-600">{userEmail}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <LanguageSwitcher />
        <a
          href={operatorUrl}
          className="inline-flex min-h-11 items-center rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-bold text-neutral-900 hover:bg-neutral-50"
        >
          {t('adminBackToOperator')}
        </a>
        {state !== 'loggedOut' && state !== 'checking' && (
          <button
            type="button"
            onClick={() => void signOut()}
            className="min-h-11 rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-bold text-neutral-900 hover:bg-neutral-50"
          >
            {t('logout')}
          </button>
        )}
      </div>
    </header>
  )

  if (state === 'mfaChallenge') {
    return (
      <Suspense fallback={null}>
        <MfaChallenge
          onVerified={() => {
            setAal('aal2')
            setState('allowed')
          }}
          onCancel={() => void signOut()}
        />
      </Suspense>
    )
  }

  return (
    <main className="min-h-screen bg-neutral-50">
      <div className={`mx-auto px-4 py-6 sm:px-6 sm:py-10 ${state === 'allowed' ? 'max-w-7xl' : 'max-w-xl'}`}>
        {header}

        {message && (
          <p role="status" aria-live="polite" className="mt-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-[15px] font-semibold text-blue-950">
            {message}
          </p>
        )}

        {state === 'checking' && (
          <p className="mt-8 text-[15px] font-semibold text-neutral-700" aria-busy="true">
            {t('adminChecking')}
          </p>
        )}

        {state === 'loggedOut' && (
          <form onSubmit={handleLogin} className="mt-6 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-xl font-extrabold text-neutral-950">{t('adminLoginTitle')}</h2>
            <p className="mt-2 text-[15px] leading-relaxed text-neutral-600">{t('adminLoginHint')}</p>
            <label className="mt-5 block text-sm font-bold text-neutral-800">
              {t('adminEmail')}
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="username"
                className="mt-1.5 min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-3.5 py-2.5 text-[15px]"
              />
            </label>
            <label className="mt-4 block text-sm font-bold text-neutral-800">
              {t('password')}
              <PasswordInput
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                className="mt-1.5 min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-3.5 py-2.5 text-[15px]"
              />
            </label>
            <button
              type="submit"
              disabled={busy}
              className="mt-5 min-h-11 w-full rounded-lg bg-neutral-900 px-4 py-2.5 font-bold text-white disabled:opacity-50"
            >
              {t('adminLoginTitle')}
            </button>
            <a
              href={masterPreviewUrl(window.location.origin)}
              className="mt-3 block rounded-lg border border-neutral-300 bg-white p-3 text-center font-semibold text-neutral-900 hover:bg-neutral-50"
            >
              {t('adminPreviewLink')}
            </a>
          </form>
        )}

        {state === 'notAdmin' && (
          <section className="mt-6 rounded-2xl border border-amber-300 border-l-4 bg-amber-50 p-5 shadow-sm sm:p-6">
            <h2 className="text-xl font-extrabold text-neutral-950">{t('adminNoPermission')}</h2>
            <p className="mt-2 text-[15px] leading-relaxed text-amber-950">{t('adminNoPermissionHint')}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <a
                href={operatorUrl}
                className="inline-flex min-h-11 items-center rounded-lg bg-neutral-900 px-4 py-2 text-sm font-bold text-white"
              >
                {t('adminBackToOperator')}
              </a>
              <button
                type="button"
                onClick={() => void signOut()}
                className="min-h-11 rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-bold text-neutral-900"
              >
                {t('adminSwitchAccount')}
              </button>
            </div>
          </section>
        )}

        {state === 'mfaEnroll' && (
          <section className="mt-6">
            <div className="rounded-2xl border border-amber-300 border-l-4 bg-amber-50 p-5 shadow-sm">
              <h2 className="text-xl font-extrabold text-neutral-950">{t('adminMfaEnrollTitle')}</h2>
              <p className="mt-2 text-[15px] leading-relaxed text-amber-950">{t('adminMfaEnrollHint')}</p>
            </div>
            <Suspense fallback={null}>
              <MfaSettings email={userEmail} />
            </Suspense>
          </section>
        )}

        {state === 'allowed' && (
          <Suspense fallback={null}>
            <MasterPanel role={role} aal={aal} demo={false} userId={userId} />
          </Suspense>
        )}
      </div>
    </main>
  )
}
