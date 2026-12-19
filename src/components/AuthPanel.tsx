import { friendlyErrorMessage } from '../lib/friendlyError'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  PRIVACY_VERSION,
  TERMS_VERSION,
  isDuplicateSignup,
  isEmailNotConfirmedError,
  isExpiredLinkError,
  loginWaitMs,
  nextLoginFailure,
  parseLoginFailureState,
  validateConsent,
  validateEmail,
  validateNewPassword,
  validatePasswordResetRequest,
  validateSignupPassword,
} from '../lib/auth'
import { PRIVACY_SECTIONS, TERMS_SECTIONS } from '../lib/legal'
import { supabase } from '../lib/supabase'
import { checkAndMarkCooldown } from '../lib/rateLimit'
import { clearDraft, loadDraft, saveDraft, suggestEmailCorrection } from '../lib/edgeCases'
import { LanguageSwitcher, useI18n } from '../lib/i18n'
import { appEnv } from '../lib/supabase'
import { APP_ENV_LABEL_KEYS } from '../lib/env'
import { appRootUrl } from '../lib/basePath'
import { sampleUrl } from '../lib/publicGuide'
import PasswordInput from './PasswordInput'
import { useFocusTrap } from './useFocusTrap'
import Logo from './Logo'

type Mode = 'login' | 'signup' | 'forgot'
type LegalView = 'terms' | 'privacy' | null
type AuthNotice = 'duplicate' | 'unverified' | 'loginFailed' | 'resetSent' | null

/**
 * 운영자 로그인/가입/비밀번호 재설정 화면.
 * - 가입 시 이용약관·개인정보 동의 필수, 동의 버전·시각을 가입 메타데이터로
 *   보내 서버 트리거가 profiles에 기록한다.
 * - 이메일 인증 전 로그인하면 인증 메일 재발송을 안내한다.
 * - 재설정 링크로 돌아오면(recovery) 새 비밀번호 입력 화면을 보여준다.
 */
export default function AuthPanel({
  demo,
  recovery,
  initialMessage,
  initialShowResend = false,
  onDemoLogin,
  onRecoveryDone,
}: {
  demo: boolean
  recovery: boolean
  initialMessage: string
  /** 만료된 메일 링크로 돌아온 경우 재발송 버튼을 바로 보여준다. */
  initialShowResend?: boolean
  onDemoLogin: () => void
  onRecoveryDone: () => void
}) {
  const [mode, setMode] = useState<Mode>('login')
  // 이메일 초안 보존: 세션이 끊기거나 새로고침해도 다시 입력하지 않게 한다.
  const [email, setEmail] = useState(
    () => loadDraft<string>('auth-email') ?? '',
  )
  const [password, setPassword] = useState('')
  const [termsAgreed, setTermsAgreed] = useState(false)
  const [privacyAgreed, setPrivacyAgreed] = useState(false)
  const [legalView, setLegalView] = useState<LegalView>(null)
  const [message, setMessage] = useState(initialMessage)
  const [busy, setBusy] = useState(false)
  const [showResend, setShowResend] = useState(initialShowResend)
  const [consentErrorField, setConsentErrorField] = useState<'terms' | 'privacy' | null>(null)
  const [notice, setNotice] = useState<AuthNotice>(null)
  const { locale, t } = useI18n()
  const emailSuggestion = suggestEmailCorrection(email)

  useEffect(() => {
    if (email.trim()) {
      saveDraft('auth-email', email, { ttlMs: 30 * 24 * 60 * 60 * 1000 })
    } else {
      clearDraft('auth-email')
    }
  }, [email])

  // GitHub Pages처럼 하위 경로 배포에서도 앱 루트로 돌아오게 base를 포함한다.
  const origin = appRootUrl(window.location.origin)

  function switchMode(next: Mode) {
    setMode(next)
    setPassword('')
    setMessage('')
    setNotice(null)
    // 로그인/가입/재설정 전환을 히스토리에 남겨 뒤로가기가 화면을 떠나지 않게 한다.
    if (window.history.state?.authMode !== next) {
      window.history.pushState({ authMode: next }, '')
    }
  }

  useEffect(() => {
    window.history.replaceState({ authMode: 'login' }, '')
    function onPopState(event: PopStateEvent) {
      const next = event.state?.authMode
      if (next === 'login' || next === 'signup' || next === 'forgot') {
        setMode(next)
        setPassword('')
        setNotice(null)
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setMessage('')
    if (!supabase) {
      setMessage(t('supabaseNotConnectedDemo'))
      return
    }

    if (mode === 'forgot') {
      const error = validatePasswordResetRequest(email, locale)
      if (error) {
        setMessage(error)
        return
      }
      const cooldown = checkAndMarkCooldown(`reset:${email.trim().toLowerCase()}`, 60_000)
      if (cooldown > 0) {
        setMessage(t('resetCooldown', { seconds: Math.ceil(cooldown / 1000) }))
        return
      }
      setBusy(true)
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        email.trim(),
        { redirectTo: origin },
      )
      setBusy(false)
      // 가입 여부와 무관하게 같은 안내를 보여 이메일 존재 여부를 노출하지 않는다.
      if (resetError) {
        setMessage(t('resetEmailFailed', { error: friendlyErrorMessage(resetError, locale) }))
      } else {
        setNotice('resetSent')
      }
      return
    }

    const emailError = validateEmail(email, locale)
    if (emailError) {
      setMessage(emailError)
      return
    }

    if (mode === 'signup') {
      const consentError = validateConsent(termsAgreed, privacyAgreed, locale)
      if (consentError) {
        // 어느 동의가 빠졌는지 체크박스 자체에 표시하고 그 칸으로 이동한다.
        const field = !termsAgreed ? 'terms' : 'privacy'
        setConsentErrorField(field)
        setMessage(consentError)
        document.getElementById(`auth-consent-${field}`)?.focus()
        return
      }
      setConsentErrorField(null)
      const passwordError = validateSignupPassword(password, locale)
      if (passwordError) {
        setMessage(passwordError)
        return
      }
      setBusy(true)
      const now = new Date().toISOString()
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: origin,
          data: {
            terms_version: TERMS_VERSION,
            terms_agreed_at: now,
            privacy_version: PRIVACY_VERSION,
            privacy_agreed_at: now,
          },
        },
      })
      setBusy(false)
      setPassword('')
      if (isDuplicateSignup(data, error)) {
        setShowResend(false)
        setNotice('duplicate')
        return
      }
      if (error) {
        setMessage(t('signupFailed', { error: friendlyErrorMessage(error, locale) }))
        return
      }
      if (data.session) {
        setMessage(t('signupDone'))
      } else {
        // 이메일 인증이 켜진 프로젝트: 인증 전에는 로그인할 수 없다.
        setShowResend(true)
        setMessage(t('signupVerifyEmail'))
      }
      return
    }

    // login: 실패가 반복되면 이 기기에서 잠시 지연시킨다(서버 제한과 별개 안내).
    const failureKey = `stay-concierge-login-failures:${email.trim().toLowerCase()}`
    let failureState = null
    try {
      failureState = parseLoginFailureState(localStorage.getItem(failureKey))
    } catch { /* 저장소 차단 시 지연 없이 진행 */ }
    const waitMs = loginWaitMs(failureState, Date.now())
    if (waitMs > 0) {
      setMessage(t('loginLockedWait', { seconds: Math.ceil(waitMs / 1000) }))
      return
    }
    setBusy(true)
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    })
    setBusy(false)
    if (error) {
      setPassword('')
      if (isEmailNotConfirmedError(error)) {
        setShowResend(true)
        setNotice('unverified')
      } else if (
        error.code === 'over_request_rate_limit' ||
        (error.message ?? '').toLowerCase().includes('rate limit')
      ) {
        setMessage(friendlyErrorMessage(error, locale))
      } else {
        try {
          localStorage.setItem(
            failureKey,
            JSON.stringify(nextLoginFailure(failureState, Date.now())),
          )
        } catch { /* 저장 못 해도 로그인 흐름은 계속 */ }
        const nextWait = loginWaitMs(
          nextLoginFailure(failureState, Date.now()),
          Date.now(),
        )
        if (nextWait > 0) {
          setMessage(t('loginLockedWait', { seconds: Math.ceil(nextWait / 1000) }))
        } else {
          setNotice('loginFailed')
        }
      }
    } else {
      try { localStorage.removeItem(failureKey) } catch { /* 무시 */ }
    }
  }

  async function handleResend() {
    if (busy) return
    const emailError = validateEmail(email, locale)
    if (emailError) {
      setMessage(emailError)
      return
    }
    if (!supabase) return
    const cooldown = checkAndMarkCooldown(`resend:${email.trim().toLowerCase()}`, 60_000)
    if (cooldown > 0) {
      setMessage(t('verifyCooldown', { seconds: Math.ceil(cooldown / 1000) }))
      return
    }
    setBusy(true)
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: email.trim(),
      options: { emailRedirectTo: origin },
    })
    setBusy(false)
    setMessage(
      error
        ? t('verifyResendFailed', { error: friendlyErrorMessage(error, locale) })
        : t('verifyResent'),
    )
  }

  if (recovery) {
    return <RecoveryForm onDone={onRecoveryDone} />
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10 sm:px-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <Logo size="md" />
          <p className="mt-1 text-xs font-semibold tracking-wide text-neutral-500">
            {t(APP_ENV_LABEL_KEYS[appEnv])}
          </p>
        </div>
        <LanguageSwitcher />
      </div>
      <h1 className="mt-2 text-3xl font-bold">
        {mode === 'login' ? t('hostSignIn') : mode === 'signup' ? t('hostSignUp') : t('resetPassword')}
      </h1>
      <p className="mt-2 text-sm text-neutral-700">{t('authIntro')}</p>
      {demo && (
        <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {t('demoModeServerNotice')}
        </p>
      )}
      <form onSubmit={handleSubmit} className="mt-6 space-y-3">
        <label htmlFor="auth-email" className="block text-sm font-semibold">
          {t('email')}
        </label>
        <input
          id="auth-email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t('email')}
          aria-label={t('email')}
          autoComplete="email"
          className="w-full rounded-lg border p-3"
        />
        {emailSuggestion && (
          <button
            type="button"
            onClick={() => setEmail(emailSuggestion)}
            className="block min-h-11 w-full rounded-lg bg-amber-50 px-3 py-2 text-left text-sm font-semibold break-all text-amber-900"
          >
            {t('edgeEmailSuggestion', { email: emailSuggestion })}
          </button>
        )}
        {mode !== 'forgot' && (
          <>
          <label htmlFor="auth-password" className="block text-sm font-semibold">
            {t('password')}
          </label>
          <PasswordInput
            id="auth-password"
            key={mode}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            placeholder={mode === 'signup' ? t('passwordMin') : t('password')}
            aria-label={t('password')}
            className="w-full rounded-lg border p-3"
          />
          </>
        )}
        {mode === 'signup' && (
          <div className="space-y-2 rounded-lg border p-3 text-sm">
            <label className={`flex items-start gap-2 rounded-lg p-2 ${consentErrorField === 'terms' ? 'bg-red-50 outline outline-2 outline-red-500' : ''}`}>
              <input
                id="auth-consent-terms"
                type="checkbox"
                checked={termsAgreed}
                aria-invalid={consentErrorField === 'terms'}
                onChange={(e) => { setTermsAgreed(e.target.checked); if (e.target.checked) setConsentErrorField(null) }}
                className="mt-0.5"
              />
              <span>
                {t('agreeTerms')}{' '}
                <button
                  type="button"
                  onClick={() => setLegalView('terms')}
                  className="underline"
                >
                  {t('viewFullText')}
                </button>
              </span>
            </label>
            <label className={`flex items-start gap-2 rounded-lg p-2 ${consentErrorField === 'privacy' ? 'bg-red-50 outline outline-2 outline-red-500' : ''}`}>
              <input
                id="auth-consent-privacy"
                type="checkbox"
                checked={privacyAgreed}
                aria-invalid={consentErrorField === 'privacy'}
                onChange={(e) => { setPrivacyAgreed(e.target.checked); if (e.target.checked) setConsentErrorField(null) }}
                className="mt-0.5"
              />
              <span>
                {t('agreePrivacy')}{' '}
                <button
                  type="button"
                  onClick={() => setLegalView('privacy')}
                  className="underline"
                >
                  {t('viewFullText')}
                </button>
              </span>
            </label>
            <p className="text-xs text-neutral-500">{t('legalDraftNotice')} {t('legalKoreanOriginal')}</p>
          </div>
        )}
        <button
          disabled={busy}
          className="w-full rounded-lg bg-neutral-900 p-3 font-semibold text-white disabled:opacity-50"
        >
          {busy
            ? t('processing')
            : mode === 'login'
              ? t('signIn')
              : mode === 'signup'
                ? t('signUp')
                : t('sendResetEmail')}
        </button>
      </form>

      {showResend && mode !== 'forgot' && (
        <button
          onClick={() => void handleResend()}
          disabled={busy}
          className="mt-3 w-full rounded-lg border p-3 text-sm font-semibold disabled:opacity-50"
        >
          {t('resendVerifyEmail')}
        </button>
      )}

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {mode !== 'signup' && (
          <button
            onClick={() => switchMode('signup')}
            className="underline"
          >
            {t('noAccountSignUp')}
          </button>
        )}
        {mode !== 'login' && (
          <button
            onClick={() => switchMode('login')}
            className="underline"
          >
            {t('hasAccountSignIn')}
          </button>
        )}
        {mode !== 'forgot' && (
          <button
            onClick={() => switchMode('forgot')}
            className="underline"
          >
            {t('forgotPassword')}
          </button>
        )}
      </div>

      {demo && (
        <button
          onClick={onDemoLogin}
          className="mt-4 w-full rounded-lg border p-3 font-semibold"
        >
          {t('browseDemo')}
        </button>
      )}
      <a
        href={sampleUrl(window.location.origin)}
        className="mt-4 block w-full rounded-lg border p-3 text-center font-semibold"
      >
        {t('browseSample')}
        <span className="mt-0.5 block text-sm font-normal text-neutral-700">
          {t('browseSampleHint')}
        </span>
      </a>
      {message && (
        <p role="status" aria-live="polite" className="mt-4 rounded-lg bg-neutral-100 p-3 text-sm">{message}</p>
      )}

      {notice && (
        <AuthNoticeModal
          notice={notice}
          onClose={() => setNotice(null)}
          onLogin={() => switchMode('login')}
          onForgot={() => switchMode('forgot')}
          onResend={() => {
            setNotice(null)
            void handleResend()
          }}
        />
      )}
      {legalView && (
        <LegalModal view={legalView} onClose={() => setLegalView(null)} />
      )}
    </main>
  )
}

/** 재설정 링크로 돌아왔을 때 새 비밀번호를 정하는 화면. */
function RecoveryForm({ onDone }: { onDone: () => void }) {
  const { locale, t } = useI18n()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy || done) return
    const error = validateNewPassword(password, confirm, locale)
    if (error) {
      setMessage(error)
      return
    }
    if (!supabase) {
      setMessage(t('recoveryNotConnected'))
      return
    }
    setBusy(true)
    const { error: updateError } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (updateError) {
      setMessage(
        isExpiredLinkError(updateError)
          ? t('recoveryLinkExpired')
          : t('passwordChangeFailed', {
              error: friendlyErrorMessage(updateError, locale),
            }),
      )
      return
    }
    setDone(true)
    setMessage(t('passwordChanged'))
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-10">
      <Logo size="sm" />
      <h1 className="mt-2 text-3xl font-bold">{t('setNewPassword')}</h1>
      <p className="mt-2 text-sm text-neutral-600">
        {t('setNewPasswordHint')}
      </p>
      <form onSubmit={handleSubmit} className="mt-6 space-y-3">
        <PasswordInput
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          placeholder={t('newPasswordPlaceholder')}
          className="w-full rounded-lg border p-3"
        />
        <PasswordInput
          required
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="new-password"
          placeholder={t('newPasswordConfirmPlaceholder')}
          className="w-full rounded-lg border p-3"
        />
        <button
          disabled={busy || done}
          className="w-full rounded-lg bg-neutral-900 p-3 font-semibold text-white disabled:opacity-50"
        >
          {busy ? t('processing') : t('changePassword')}
        </button>
      </form>
      {message && (
        <p className="mt-4 rounded-lg bg-neutral-100 p-3 text-sm">{message}</p>
      )}
      <button onClick={onDone} className="mt-3 text-sm underline">
        {done ? t('goLogin') : t('cancelToLogin')}
      </button>
    </main>
  )
}

/** 중복 가입·미인증·로그인 실패 등을 팝업으로 명확히 안내한다. */
function AuthNoticeModal({
  notice,
  onClose,
  onLogin,
  onForgot,
  onResend,
}: {
  notice: Exclude<AuthNotice, null>
  onClose: () => void
  onLogin: () => void
  onForgot: () => void
  onResend: () => void
}) {
  const { t } = useI18n()
  const firstButtonRef = useRef<HTMLButtonElement>(null)
  const trapRef = useFocusTrap<HTMLDivElement>(true, onClose)

  const title =
    notice === 'duplicate'
      ? t('duplicateEmailTitle')
      : notice === 'unverified'
        ? t('unverifiedTitle')
        : notice === 'loginFailed'
          ? t('loginFailedTitle')
          : t('resetSentTitle')
  const body =
    notice === 'duplicate'
      ? t('duplicateEmailBody')
      : notice === 'unverified'
        ? t('emailNotVerifiedYet')
        : notice === 'loginFailed'
          ? t('loginFailedBody')
          : t('resetEmailSent')

  return (
    <div
      className="fixed inset-0 z-20 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-5"
      onClick={onClose}
    >
      <div
        ref={trapRef}
        tabIndex={-1}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="auth-notice-title"
        aria-describedby="auth-notice-body"
        className="w-full max-w-md rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="auth-notice-title" className="text-lg font-bold">
          {title}
        </h2>
        <p id="auth-notice-body" className="mt-2 text-sm leading-6 text-neutral-700">
          {body}
        </p>
        <div className="mt-5 flex flex-col gap-2">
          {notice === 'duplicate' && (
            <button
              ref={firstButtonRef}
              onClick={onLogin}
              className="min-h-11 w-full rounded-lg bg-neutral-900 p-3 font-semibold text-white"
            >
              {t('goLogin')}
            </button>
          )}
          {notice === 'unverified' && (
            <button
              ref={firstButtonRef}
              onClick={onResend}
              className="min-h-11 w-full rounded-lg bg-neutral-900 p-3 font-semibold text-white"
            >
              {t('resendVerifyEmail')}
            </button>
          )}
          {(notice === 'duplicate' || notice === 'loginFailed') && (
            <button
              ref={notice === 'loginFailed' ? firstButtonRef : undefined}
              onClick={onForgot}
              className="min-h-11 w-full rounded-lg border p-3 font-semibold"
            >
              {t('findPassword')}
            </button>
          )}
          <button
            ref={notice === 'resetSent' ? firstButtonRef : undefined}
            onClick={onClose}
            className="min-h-11 w-full rounded-lg border p-3 font-semibold"
          >
            {t('close')}
          </button>
        </div>
      </div>
    </div>
  )
}

function LegalModal({
  view,
  onClose,
}: {
  view: 'terms' | 'privacy'
  onClose: () => void
}) {
  const { t } = useI18n()
  const trapRef = useFocusTrap<HTMLDivElement>(true, onClose)
  const sections = view === 'terms' ? TERMS_SECTIONS : PRIVACY_SECTIONS
  const title = view === 'terms' ? t('termsTitle') : t('privacyTitle')
  const version = view === 'terms' ? TERMS_VERSION : PRIVACY_VERSION
  return (
    <div
      className="fixed inset-0 z-10 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-5"
      onClick={onClose}
    >
      <div
        ref={trapRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">{title}</h2>
            <p className="text-xs text-neutral-500">{t('versionLabel', { version })}</p>
          </div>
          <button onClick={onClose} className="rounded-lg border px-3 py-1.5 text-sm">
            {t('close')}
          </button>
        </div>
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {t('legalDraftNotice')} {t('legalKoreanOriginal')}
        </p>
        <div className="mt-4 space-y-4 text-sm">
          {sections.map((section) => (
            <section key={section.title}>
              <h3 className="font-bold">{section.title}</h3>
              {section.body.map((paragraph) => (
                <p key={paragraph} className="mt-1 text-neutral-700">
                  {paragraph}
                </p>
              ))}
            </section>
          ))}
        </div>
        <button
          onClick={onClose}
          className="mt-5 w-full rounded-lg bg-neutral-900 p-3 font-semibold text-white"
        >
          {t('confirmed')}
        </button>
      </div>
    </div>
  )
}
