import { friendlyErrorMessage } from '../lib/friendlyError'
import { useState, type FormEvent } from 'react'
import {
  PRIVACY_VERSION,
  TERMS_VERSION,
  isEmailNotConfirmedError,
  isExpiredLinkError,
  validateConsent,
  validateEmail,
  validateNewPassword,
  validatePasswordResetRequest,
  validateSignupPassword,
} from '../lib/auth'
import { LEGAL_DRAFT_NOTICE, PRIVACY_SECTIONS, TERMS_SECTIONS } from '../lib/legal'
import { supabase } from '../lib/supabase'
import { checkAndMarkCooldown } from '../lib/rateLimit'
import { LanguageSwitcher, useI18n } from '../lib/i18n'
import { appEnv } from '../lib/supabase'
import { APP_ENV_LABELS } from '../lib/env'
import { appRootUrl } from '../lib/basePath'
import { sampleUrl } from '../lib/publicGuide'
import PasswordInput from './PasswordInput'

type Mode = 'login' | 'signup' | 'forgot'
type LegalView = 'terms' | 'privacy' | null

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
  onDemoLogin,
  onRecoveryDone,
}: {
  demo: boolean
  recovery: boolean
  initialMessage: string
  onDemoLogin: () => void
  onRecoveryDone: () => void
}) {
  const [mode, setMode] = useState<Mode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [termsAgreed, setTermsAgreed] = useState(false)
  const [privacyAgreed, setPrivacyAgreed] = useState(false)
  const [legalView, setLegalView] = useState<LegalView>(null)
  const [message, setMessage] = useState(initialMessage)
  const [busy, setBusy] = useState(false)
  const [showResend, setShowResend] = useState(false)
  const { t } = useI18n()

  // GitHub Pages처럼 하위 경로 배포에서도 앱 루트로 돌아오게 base를 포함한다.
  const origin = appRootUrl(window.location.origin)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setMessage('')
    if (!supabase) {
      setMessage('Supabase가 아직 연결되지 않았어요. 아래 데모 로그인을 사용해 주세요.')
      return
    }

    if (mode === 'forgot') {
      const error = validatePasswordResetRequest(email)
      if (error) {
        setMessage(error)
        return
      }
      const cooldown = checkAndMarkCooldown(`reset:${email.trim().toLowerCase()}`, 60_000)
      if (cooldown > 0) {
        setMessage(`재설정 메일은 1분에 한 번만 보낼 수 있어요. ${Math.ceil(cooldown / 1000)}초 뒤 다시 시도해 주세요.`)
        return
      }
      setBusy(true)
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        email.trim(),
        { redirectTo: origin },
      )
      setBusy(false)
      // 가입 여부와 무관하게 같은 안내를 보여 이메일 존재 여부를 노출하지 않는다.
      setMessage(
        resetError
          ? `재설정 메일을 보내지 못했어요: ${friendlyErrorMessage(resetError)}`
          : '가입된 이메일이면 비밀번호 재설정 메일을 보냈어요. 메일의 링크를 눌러 새 비밀번호를 정해 주세요.',
      )
      return
    }

    const emailError = validateEmail(email)
    if (emailError) {
      setMessage(emailError)
      return
    }

    if (mode === 'signup') {
      const consentError = validateConsent(termsAgreed, privacyAgreed)
      if (consentError) {
        setMessage(consentError)
        return
      }
      const passwordError = validateSignupPassword(password)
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
      if (error) {
        setMessage(`가입하지 못했어요: ${friendlyErrorMessage(error)}`)
        return
      }
      if (data.session) {
        setMessage('가입이 완료됐어요.')
      } else {
        // 이메일 인증이 켜진 프로젝트: 인증 전에는 로그인할 수 없다.
        setShowResend(true)
        setMessage(
          '가입했어요. 입력한 이메일로 인증 메일을 보냈으니, 메일의 링크를 눌러 인증을 마친 뒤 로그인해 주세요. 메일이 안 보이면 스팸함을 확인하거나 아래에서 다시 보내세요.',
        )
      }
      return
    }

    // login
    setBusy(true)
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    })
    setBusy(false)
    if (error) {
      if (isEmailNotConfirmedError(error)) {
        setShowResend(true)
        setMessage(
          '아직 이메일 인증이 끝나지 않았어요. 가입할 때 받은 인증 메일의 링크를 눌러 주세요. 메일이 없으면 아래에서 다시 보낼 수 있어요.',
        )
      } else {
        setMessage(`로그인하지 못했어요: ${friendlyErrorMessage(error)}`)
      }
    }
  }

  async function handleResend() {
    if (busy) return
    const emailError = validateEmail(email)
    if (emailError) {
      setMessage(emailError)
      return
    }
    if (!supabase) return
    const cooldown = checkAndMarkCooldown(`resend:${email.trim().toLowerCase()}`, 60_000)
    if (cooldown > 0) {
      setMessage(`인증 메일은 1분에 한 번만 보낼 수 있어요. ${Math.ceil(cooldown / 1000)}초 뒤 다시 시도해 주세요.`)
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
        ? `인증 메일을 다시 보내지 못했어요: ${friendlyErrorMessage(error)}`
        : '인증 메일을 다시 보냈어요. 메일의 링크를 눌러 인증을 마쳐 주세요.',
    )
  }

  if (recovery) {
    return <RecoveryForm onDone={onRecoveryDone} />
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10 sm:px-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold tracking-wide text-neutral-500">
          Stay Concierge LITE · {APP_ENV_LABELS[appEnv]}
        </p>
        <LanguageSwitcher />
      </div>
      <h1 className="mt-2 text-3xl font-bold">
        {mode === 'login' ? t('hostSignIn') : mode === 'signup' ? t('hostSignUp') : t('resetPassword')}
      </h1>
      <p className="mt-2 text-sm text-neutral-700">{t('authIntro')}</p>
      {demo && (
        <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          Supabase 프로젝트가 아직 연결되지 않아 로컬 데모 모드입니다. 실제 데이터는 서버에
          저장되지 않습니다.
        </p>
      )}
      <form onSubmit={handleSubmit} className="mt-6 space-y-3">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t('email')}
          aria-label={t('email')}
          autoComplete="email"
          className="w-full rounded-lg border p-3"
        />
        {mode !== 'forgot' && (
          <PasswordInput
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            placeholder={mode === 'signup' ? t('passwordMin') : t('password')}
            aria-label={t('password')}
            className="w-full rounded-lg border p-3"
          />
        )}
        {mode === 'signup' && (
          <div className="space-y-2 rounded-lg border p-3 text-sm">
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={termsAgreed}
                onChange={(e) => setTermsAgreed(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                이용약관에 동의합니다. (필수){' '}
                <button
                  type="button"
                  onClick={() => setLegalView('terms')}
                  className="underline"
                >
                  전문 보기
                </button>
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={privacyAgreed}
                onChange={(e) => setPrivacyAgreed(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                개인정보 수집·이용에 동의합니다. (필수){' '}
                <button
                  type="button"
                  onClick={() => setLegalView('privacy')}
                  className="underline"
                >
                  전문 보기
                </button>
              </span>
            </label>
            <p className="text-xs text-neutral-500">{LEGAL_DRAFT_NOTICE}</p>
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
          인증 메일 다시 보내기
        </button>
      )}

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {mode !== 'signup' && (
          <button
            onClick={() => {
              setMode('signup')
              setMessage('')
            }}
            className="underline"
          >
            {t('noAccountSignUp')}
          </button>
        )}
        {mode !== 'login' && (
          <button
            onClick={() => {
              setMode('login')
              setMessage('')
            }}
            className="underline"
          >
            {t('hasAccountSignIn')}
          </button>
        )}
        {mode !== 'forgot' && (
          <button
            onClick={() => {
              setMode('forgot')
              setMessage('')
            }}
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
          데모로 둘러보기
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

      {legalView && (
        <LegalModal view={legalView} onClose={() => setLegalView(null)} />
      )}
    </main>
  )
}

/** 재설정 링크로 돌아왔을 때 새 비밀번호를 정하는 화면. */
function RecoveryForm({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy || done) return
    const error = validateNewPassword(password, confirm)
    if (error) {
      setMessage(error)
      return
    }
    if (!supabase) {
      setMessage('Supabase가 연결되지 않아 비밀번호를 바꿀 수 없어요.')
      return
    }
    setBusy(true)
    const { error: updateError } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (updateError) {
      setMessage(
        isExpiredLinkError(updateError)
          ? '재설정 링크가 만료됐거나 이미 사용됐어요. 로그인 화면에서 재설정 메일을 다시 요청해 주세요.'
          : `비밀번호를 바꾸지 못했어요: ${friendlyErrorMessage(updateError)}`,
      )
      return
    }
    setDone(true)
    setMessage('비밀번호를 바꿨어요. 보안을 위해 로그아웃한 뒤 새 비밀번호로 로그인해 주세요.')
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-10">
      <p className="text-sm font-semibold tracking-wide text-neutral-500">Stay Concierge LITE</p>
      <h1 className="mt-2 text-3xl font-bold">새 비밀번호 정하기</h1>
      <p className="mt-2 text-sm text-neutral-600">
        재설정 링크로 확인됐어요. 앞으로 쓸 비밀번호를 정해 주세요.
      </p>
      <form onSubmit={handleSubmit} className="mt-6 space-y-3">
        <PasswordInput
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          placeholder="새 비밀번호 (8자 이상)"
          className="w-full rounded-lg border p-3"
        />
        <PasswordInput
          required
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="new-password"
          placeholder="새 비밀번호 확인"
          className="w-full rounded-lg border p-3"
        />
        <button
          disabled={busy || done}
          className="w-full rounded-lg bg-neutral-900 p-3 font-semibold text-white disabled:opacity-50"
        >
          {busy ? '처리 중…' : '비밀번호 바꾸기'}
        </button>
      </form>
      {message && (
        <p className="mt-4 rounded-lg bg-neutral-100 p-3 text-sm">{message}</p>
      )}
      <button onClick={onDone} className="mt-3 text-sm underline">
        {done ? '로그인하러 가기' : '취소하고 로그인 화면으로'}
      </button>
    </main>
  )
}

function LegalModal({
  view,
  onClose,
}: {
  view: 'terms' | 'privacy'
  onClose: () => void
}) {
  const sections = view === 'terms' ? TERMS_SECTIONS : PRIVACY_SECTIONS
  const title = view === 'terms' ? '이용약관' : '개인정보 처리방침'
  const version = view === 'terms' ? TERMS_VERSION : PRIVACY_VERSION
  return (
    <div
      className="fixed inset-0 z-10 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">{title}</h2>
            <p className="text-xs text-neutral-500">버전 {version}</p>
          </div>
          <button onClick={onClose} className="rounded-lg border px-3 py-1.5 text-sm">
            닫기
          </button>
        </div>
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {LEGAL_DRAFT_NOTICE}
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
          확인했어요
        </button>
      </div>
    </div>
  )
}
