import { useEffect, useState, type FormEvent } from 'react'
import {
  listFactors,
  pickVerifiedTotpFactor,
  validateTotpCode,
  verifyTotp,
  verifiedTotpFactors,
  type MfaFactor,
} from '../lib/mfa'
import { supabase } from '../lib/supabase'
import { LanguageSwitcher, useI18n } from '../lib/i18n'
import { friendlyErrorMessage } from '../lib/friendlyError'
import { formatDate } from '../lib/format'


/**
 * 로그인 후 aal2 승급 화면.
 * needsMfaStepUp(locale)이 true일 때 띄우고, 코드 검증에 성공하면
 * 세션이 aal2로 승급된 뒤 onVerified를 호출한다.
 * 등록된 인증 앱이 여러 개면 고를 수 있고, 기본값은 첫 verified factor다.
 */
export default function MfaChallenge({
  onVerified,
  onCancel,
}: {
  onVerified: () => void
  onCancel?: () => void
}) {
  const { locale, t } = useI18n()
  const [factors, setFactors] = useState<MfaFactor[] | null>(null)
  const [factorId, setFactorId] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!supabase) return
    let cancelled = false
    listFactors(locale)
      .then((all) => {
        if (cancelled) return
        setFactors(verifiedTotpFactors(all))
        setFactorId(pickVerifiedTotpFactor(all)?.id ?? '')
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setFactors([])
          setMessage(t('mfaLoadFailed', { error: friendlyErrorMessage(e, locale) }))
        }
      })
    return () => {
      cancelled = true
    }
  }, [locale, t])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy || !factorId) return
    const formatError = validateTotpCode(code, locale)
    if (formatError) {
      setMessage(formatError)
      return
    }
    setBusy(true)
    setMessage('')
    try {
      await verifyTotp(factorId, code, locale)
      setCode('')
      onVerified()
    } catch (err) {
      setCode('')
      setMessage(friendlyErrorMessage(err, locale))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10 sm:px-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold tracking-wide text-neutral-500 break-words">
          Stay Concierge LITE
        </p>
        <LanguageSwitcher />
      </div>
      <h1 className="mt-2 text-3xl font-bold break-words">{t('mfaTitle')}</h1>
      <p className="mt-2 text-sm text-neutral-600 break-words">{t('mfaHint')}</p>

      {!supabase ? (
        <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 break-words">
          {t('mfaDemo')}
        </p>
      ) : factors === null ? (
        <p className="mt-4 text-sm text-neutral-600">{t('mfaLoading')}</p>
      ) : factors.length === 0 ? (
        <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800 break-words">
          {message || t('mfaNotFound')}
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="mt-6 space-y-3">
          {factors.length > 1 && (
            <select
              value={factorId}
              onChange={(e) => setFactorId(e.target.value)}
              aria-label={t('mfaSelectApp')}
              className="min-h-11 w-full rounded-lg border p-3"
            >
              {factors.map((factor) => (
                <option key={factor.id} value={factor.id}>
                  {factor.friendlyName || t('mfaApp')}
                  {formatDate(factor.createdAt, locale)
                    ? t('mfaRegisteredOn', { date: formatDate(factor.createdAt, locale) })
                    : ''}
                </option>
              ))}
            </select>
          )}
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            placeholder={t('mfaCodePlaceholder')}
            aria-label={t('mfaCodeLabel')}
            className="min-h-11 w-full rounded-lg border p-3 text-center text-lg tracking-[0.3em]"
          />
          <button
            disabled={busy || !factorId}
            className="min-h-11 w-full rounded-lg bg-neutral-900 p-3 font-semibold text-white disabled:opacity-50 break-words"
          >
            {busy ? t('mfaVerifying') : t('mfaVerify')}
          </button>
        </form>
      )}

      {message && factors !== null && factors.length > 0 && (
        <p
          aria-live="polite"
          className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800 break-words"
        >
          {message}
        </p>
      )}

      {onCancel && (
        <button
          onClick={onCancel}
          disabled={busy}
          className="mt-3 min-h-11 text-sm underline disabled:opacity-50 break-words"
        >
          {t('mfaCancelLogout')}
        </button>
      )}
    </main>
  )
}
