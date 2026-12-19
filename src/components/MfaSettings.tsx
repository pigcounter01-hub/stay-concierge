import { useEffect, useState, type FormEvent } from 'react'
import {
  enrollTotp,
  groupSecret,
  listFactors,
  needsMfaStepUp,
  reauthenticateWithPassword,
  unenroll,
  validateTotpCode,
  verifyTotp,
  verifiedTotpFactors,
  type MfaFactor,
  type TotpEnrollment,
} from '../lib/mfa'
import { formatDate } from '../lib/format'
import { friendlyErrorMessage } from '../lib/friendlyError'
import { useI18n, type Translate } from '../lib/i18n'
import type { Locale } from '../lib/i18nCore'
import { supabase } from '../lib/supabase'
import PasswordInput from './PasswordInput'


function errorText(e: unknown, locale: Locale): string {
  // mfa.ts가 locale 문구로 던진 오류는 friendlyErrorMessage가 그대로 통과시킨다.
  return friendlyErrorMessage(e, locale)
}

/** lib 검증은 그대로 쓰고, 표시 문구만 locale에 맞춘다. */
function localizedCodeError(code: string, t: Translate): string | null {
  if (!validateTotpCode(code)) return null
  return code.replace(/[\s-]/g, '') ? t('mfsCodeInvalid') : t('mfsCodeRequired')
}

/**
 * 설정 화면용 인증 앱(TOTP) 등록·해제.
 *
 * - 등록: QR/secret 표시 → 6자리 코드 검증으로 활성화. secret은 이 화면
 *   state에만 머물고 활성화·취소 시 즉시 지운다(저장·로그 금지).
 * - 해제: 비밀번호 재확인 후에만 진행한다. verified factor 해제는
 *   aal2 세션이 필요하므로, 현재 세션이 aal1이면 비밀번호 확인 뒤
 *   인증 앱 코드 확인으로 승급한 다음 해제한다.
 * - 데모 모드(supabase null)에서는 비활성 안내만 보여준다.
 */
export default function MfaSettings({ email }: { email?: string }) {
  const { locale, t } = useI18n()
  const [factors, setFactors] = useState<MfaFactor[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [messageIsError, setMessageIsError] = useState(false)

  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null)
  const [enrollCode, setEnrollCode] = useState('')
  const [copied, setCopied] = useState(false)

  const [unenrollTarget, setUnenrollTarget] = useState<MfaFactor | null>(null)
  const [unenrollStep, setUnenrollStep] = useState<'password' | 'code'>('password')
  const [emailInput, setEmailInput] = useState('')
  const [password, setPassword] = useState('')
  const [unenrollCode, setUnenrollCode] = useState('')
  const [stepUpFactorId, setStepUpFactorId] = useState('')

  function showMessage(text: string, isError = false) {
    setMessage(text)
    setMessageIsError(isError)
  }

  async function load() {
    try {
      setFactors(await listFactors(locale))
      setLoadError('')
    } catch (e) {
      setLoadError(errorText(e, locale))
    }
  }

  useEffect(() => {
    if (!supabase) return
    let cancelled = false
    listFactors(locale)
      .then((all) => {
        if (!cancelled) setFactors(all)
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError(errorText(e, locale))
      })
    return () => {
      cancelled = true
    }
    // locale 변경 시 목록을 다시 불러오지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!supabase) {
    return (
      <section className="mt-6 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-extrabold tracking-tight text-neutral-950 break-words">{t('mfsTitle')}</h2>
        <p className="mt-1 text-sm text-neutral-600 break-words">{t('mfsDemoNotice')}</p>
        <button
          disabled
          className="mt-3 min-h-11 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white opacity-50 break-words"
        >
          {t('mfsRegister')}
        </button>
      </section>
    )
  }

  const verified = factors ? verifiedTotpFactors(factors) : []
  const unverified = (factors ?? []).filter(
    (f) => f.factorType === 'totp' && f.status !== 'verified',
  )

  async function handleStartEnroll() {
    if (busy) return
    setBusy(true)
    showMessage('')
    try {
      // 중간에 포기한 unverified 등록은 secret을 다시 볼 수 없어 쓸모가
      // 없으므로 새 등록 전에 정리한다(실패해도 등록은 계속 진행).
      for (const stale of unverified) {
        try {
          await unenroll(stale.id, locale)
        } catch {
          // 정리 실패는 무시한다. 목록에 미완료로 남을 뿐이다.
        }
      }
      setEnrollment(await enrollTotp(locale))
      setEnrollCode('')
      setCopied(false)
    } catch (e) {
      showMessage(errorText(e, locale), true)
    } finally {
      setBusy(false)
    }
  }

  async function handleCancelEnroll() {
    if (!enrollment || busy) return
    const factorId = enrollment.factorId
    // secret을 화면 state에서 먼저 지운다.
    setEnrollment(null)
    setEnrollCode('')
    setBusy(true)
    try {
      await unenroll(factorId, locale)
      await load()
      showMessage(t('mfsCancelledEnroll'))
    } catch {
      showMessage(t('mfsCancelEnrollPartial'), true)
      await load()
    } finally {
      setBusy(false)
    }
  }

  async function handleVerifyEnroll(e: FormEvent) {
    e.preventDefault()
    if (!enrollment || busy) return
    const formatError = localizedCodeError(enrollCode, t)
    if (formatError) {
      showMessage(formatError, true)
      return
    }
    setBusy(true)
    try {
      await verifyTotp(enrollment.factorId, enrollCode, locale)
      setEnrollment(null)
      setEnrollCode('')
      await load()
      showMessage(t('mfsEnrollDone'))
    } catch (err) {
      setEnrollCode('')
      showMessage(errorText(err, locale), true)
    } finally {
      setBusy(false)
    }
  }

  async function handleCopySecret() {
    if (!enrollment) return
    try {
      await navigator.clipboard.writeText(enrollment.secret)
      setCopied(true)
    } catch {
      showMessage(t('mfsCopyFailed'), true)
    }
  }

  async function handleDeleteUnverified(factor: MfaFactor) {
    if (busy) return
    setBusy(true)
    try {
      await unenroll(factor.id, locale)
      await load()
      showMessage(t('mfsCleanedUnverified'))
    } catch (e) {
      showMessage(errorText(e, locale), true)
    } finally {
      setBusy(false)
    }
  }

  function openUnenroll(factor: MfaFactor) {
    setUnenrollTarget(factor)
    setUnenrollStep('password')
    setPassword('')
    setUnenrollCode('')
    setStepUpFactorId(factor.id)
    showMessage('')
  }

  function closeUnenroll() {
    setUnenrollTarget(null)
    setUnenrollStep('password')
    setPassword('')
    setUnenrollCode('')
    showMessage(t('mfsUnenrollCancelled'))
  }

  async function finishUnenroll(factor: MfaFactor) {
    await unenroll(factor.id, locale)
    setUnenrollTarget(null)
    setUnenrollStep('password')
    setPassword('')
    setUnenrollCode('')
    await load()
    showMessage(t('mfsUnenrolled'))
  }

  async function handleUnenrollPassword(e: FormEvent) {
    e.preventDefault()
    if (!unenrollTarget || busy || !password) return
    const accountEmail = email?.trim() || emailInput.trim()
    if (!accountEmail) {
      showMessage(t('mfsEnterEmailForVerify'), true)
      return
    }
    setBusy(true)
    showMessage('')
    try {
      await reauthenticateWithPassword(accountEmail, password, locale)
      setPassword('')
      // verified 해제는 aal2가 필요하므로, aal1 세션이면 코드 확인으로 승급한다.
      if (unenrollTarget.status === 'verified' && (await needsMfaStepUp(locale))) {
        setUnenrollStep('code')
        showMessage(t('mfsPasswordVerifiedEnterCode'))
        return
      }
      await finishUnenroll(unenrollTarget)
    } catch (err) {
      showMessage(errorText(err, locale), true)
    } finally {
      setBusy(false)
    }
  }

  async function handleUnenrollCode(e: FormEvent) {
    e.preventDefault()
    if (!unenrollTarget || busy) return
    const formatError = localizedCodeError(unenrollCode, t)
    if (formatError) {
      showMessage(formatError, true)
      return
    }
    setBusy(true)
    try {
      await verifyTotp(stepUpFactorId || unenrollTarget.id, unenrollCode, locale)
      setUnenrollCode('')
      await finishUnenroll(unenrollTarget)
    } catch (err) {
      setUnenrollCode('')
      showMessage(errorText(err, locale), true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-6 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-extrabold tracking-tight text-neutral-950 break-words">{t('mfsTitle')}</h2>
      <p className="mt-1 text-sm text-neutral-600 break-words">{t('mfsIntro')}</p>

      {factors === null && !loadError && (
        <p className="mt-3 text-sm text-neutral-600">{t('mfsLoadingStatus')}</p>
      )}
      {loadError && (
        <div className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800 break-words">
          <p>{t('mfsLoadFailed', { message: loadError })}</p>
          <button
            onClick={() => void load()}
            className="mt-2 min-h-11 rounded-lg border border-red-300 px-4 py-2 font-semibold break-words"
          >
            {t('mfsReload')}
          </button>
        </div>
      )}

      {factors !== null && verified.length > 0 && (
        <ul className="mt-3 space-y-2">
          {verified.map((factor) => (
            <li
              key={factor.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold break-words">
                  {factor.friendlyName || t('mfsAuthenticatorApp')} · {t('mfsInUse')}
                </p>
                {formatDate(factor.createdAt, locale) && (
                  <p className="text-xs text-neutral-500">
                    {t('mfsRegisteredOn', { date: formatDate(factor.createdAt, locale) })}
                  </p>
                )}
              </div>
              <button
                onClick={() => openUnenroll(factor)}
                disabled={busy || enrollment !== null}
                className="min-h-11 rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 disabled:opacity-50 break-words"
              >
                {t('mfsUnenroll')}
              </button>
            </li>
          ))}
        </ul>
      )}

      {factors !== null && unverified.length > 0 && !enrollment && (
        <ul className="mt-3 space-y-2">
          {unverified.map((factor) => (
            <li
              key={factor.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed p-3"
            >
              <p className="text-sm text-neutral-600 break-words">
                {t('mfsUnverifiedNotice')}
              </p>
              <button
                onClick={() => void handleDeleteUnverified(factor)}
                disabled={busy}
                className="min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50 break-words"
              >
                {t('mfsCleanupUnverified')}
              </button>
            </li>
          ))}
        </ul>
      )}

      {factors !== null && !enrollment && !unenrollTarget && (
        <button
          onClick={() => void handleStartEnroll()}
          disabled={busy}
          className="mt-3 min-h-11 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50 break-words"
        >
          {busy
            ? t('mfsProcessing')
            : verified.length > 0
              ? t('mfsAddAnother')
              : t('mfsRegister')}
        </button>
      )}

      {enrollment && (
        <div className="mt-4 space-y-3">
          <p className="text-sm break-words">{t('mfsScanStep')}</p>
          <img
            src={enrollment.qrCodeSvg}
            alt={t('mfsQrAlt')}
            width={192}
            height={192}
            className="rounded-lg border bg-white p-2"
          />
          <div>
            <p className="text-xs font-semibold text-neutral-500">
              {t('mfsManualSecret')}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <code className="min-w-0 rounded-lg bg-neutral-100 px-3 py-2 text-sm break-all">
                {groupSecret(enrollment.secret)}
              </code>
              <button
                type="button"
                onClick={() => void handleCopySecret()}
                className="min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold break-words"
              >
                {copied ? t('mfsCopied') : t('mfsCopy')}
              </button>
            </div>
            <p className="mt-1 text-xs text-neutral-500 break-words">
              {t('mfsSecretWarning')}
            </p>
          </div>
          <form onSubmit={handleVerifyEnroll} className="space-y-3">
            <label htmlFor="mfa-enroll-code" className="block text-sm break-words">
              {t('mfsEnterCodeStep')}
            </label>
            <input
              id="mfa-enroll-code"
              value={enrollCode}
              onChange={(e) => setEnrollCode(e.target.value)}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder={t('mfsCodePlaceholder')}
              className="min-h-11 w-full rounded-lg border p-3 tracking-widest"
            />
            <div className="flex flex-wrap gap-2">
              <button
                disabled={busy}
                className="min-h-11 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50 break-words"
              >
                {busy ? t('mfsVerifying') : t('mfsActivate')}
              </button>
              <button
                type="button"
                onClick={() => void handleCancelEnroll()}
                disabled={busy}
                className="min-h-11 rounded-lg border px-4 py-2 disabled:opacity-50 break-words"
              >
                {t('mfsCancel')}
              </button>
            </div>
          </form>
        </div>
      )}

      {unenrollTarget && unenrollStep === 'password' && (
        <form
          onSubmit={handleUnenrollPassword}
          className="mt-4 space-y-3 rounded-lg border border-red-200 p-3"
        >
          <p className="text-sm break-words">{t('mfsUnenrollWarning')}</p>
          {!email && (
            <input
              type="email"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder={t('mfsEmailPlaceholder')}
              aria-label={t('mfsEmailPlaceholder')}
              autoComplete="email"
              className="min-h-11 w-full rounded-lg border p-3"
            />
          )}
          <PasswordInput
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t('mfsCurrentPasswordPlaceholder')}
            autoComplete="current-password"
            className="min-h-11 w-full rounded-lg border p-3"
          />
          <div className="flex flex-wrap gap-2">
            <button
              disabled={busy || !password || (!email && !emailInput.trim())}
              className="min-h-11 rounded-lg bg-red-700 px-4 py-2 font-semibold text-white disabled:opacity-50 break-words"
            >
              {busy ? t('mfsVerifying') : t('mfsConfirmPasswordUnenroll')}
            </button>
            <button
              type="button"
              onClick={closeUnenroll}
              disabled={busy}
              className="min-h-11 rounded-lg border px-4 py-2 disabled:opacity-50 break-words"
            >
              {t('mfsCancel')}
            </button>
          </div>
        </form>
      )}

      {unenrollTarget && unenrollStep === 'code' && (
        <form
          onSubmit={handleUnenrollCode}
          className="mt-4 space-y-3 rounded-lg border border-red-200 p-3"
        >
          <p className="text-sm break-words">{t('mfsFinalCodePrompt')}</p>
          {verified.length > 1 && (
            <select
              value={stepUpFactorId}
              onChange={(e) => setStepUpFactorId(e.target.value)}
              aria-label={t('mfsSelectAppAria')}
              className="min-h-11 w-full rounded-lg border p-3"
            >
              {verified.map((factor) => (
                <option key={factor.id} value={factor.id}>
                  {factor.friendlyName || t('mfsAuthenticatorApp')}
                  {formatDate(factor.createdAt, locale)
                    ? ` (${t('mfsRegisteredOn', { date: formatDate(factor.createdAt, locale) })})`
                    : ''}
                </option>
              ))}
            </select>
          )}
          <input
            value={unenrollCode}
            onChange={(e) => setUnenrollCode(e.target.value)}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder={t('mfsCodePlaceholder')}
            aria-label={t('mfsCodeAria')}
            className="min-h-11 w-full rounded-lg border p-3 tracking-widest"
          />
          <div className="flex flex-wrap gap-2">
            <button
              disabled={busy}
              className="min-h-11 rounded-lg bg-red-700 px-4 py-2 font-semibold text-white disabled:opacity-50 break-words"
            >
              {busy ? t('mfsUnenrolling') : t('mfsConfirmCodeUnenroll')}
            </button>
            <button
              type="button"
              onClick={closeUnenroll}
              disabled={busy}
              className="min-h-11 rounded-lg border px-4 py-2 disabled:opacity-50 break-words"
            >
              {t('mfsCancel')}
            </button>
          </div>
        </form>
      )}

      {message && (
        <p
          aria-live="polite"
          className={`mt-3 rounded-lg p-3 text-sm break-words ${
            messageIsError ? 'bg-red-50 text-red-800' : 'bg-neutral-100'
          }`}
        >
          {message}
        </p>
      )}
    </section>
  )
}
