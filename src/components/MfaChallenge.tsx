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

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : '알 수 없는 오류가 발생했어요.'
}

function formatDate(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('ko-KR')
}

/**
 * 로그인 후 aal2 승급 화면.
 * needsMfaStepUp()이 true일 때 띄우고, 코드 검증에 성공하면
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
  const [factors, setFactors] = useState<MfaFactor[] | null>(null)
  const [factorId, setFactorId] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!supabase) return
    let cancelled = false
    listFactors()
      .then((all) => {
        if (cancelled) return
        setFactors(verifiedTotpFactors(all))
        setFactorId(pickVerifiedTotpFactor(all)?.id ?? '')
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setFactors([])
          setMessage(`인증 앱 정보를 불러오지 못했어요: ${errorText(e)}`)
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy || !factorId) return
    const formatError = validateTotpCode(code)
    if (formatError) {
      setMessage(formatError)
      return
    }
    setBusy(true)
    setMessage('')
    try {
      await verifyTotp(factorId, code)
      setCode('')
      onVerified()
    } catch (err) {
      setCode('')
      setMessage(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10 sm:px-5">
      <p className="text-sm font-semibold tracking-wide text-neutral-500 break-words">
        Stay Concierge LITE
      </p>
      <h1 className="mt-2 text-3xl font-bold break-words">인증 앱 확인</h1>
      <p className="mt-2 text-sm text-neutral-600 break-words">
        이 계정은 2단계 인증이 켜져 있어요. 인증 앱에 표시된 6자리 코드를
        입력해 주세요.
      </p>

      {!supabase ? (
        <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 break-words">
          데모 모드에서는 인증 앱 확인을 할 수 없어요.
        </p>
      ) : factors === null ? (
        <p className="mt-4 text-sm text-neutral-600">인증 앱 정보를 불러오는 중…</p>
      ) : factors.length === 0 ? (
        <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800 break-words">
          {message ||
            '등록된 인증 앱을 찾을 수 없어요. 인증 앱을 잃어버렸다면 운영자에게 계정 복구를 문의해 주세요.'}
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="mt-6 space-y-3">
          {factors.length > 1 && (
            <select
              value={factorId}
              onChange={(e) => setFactorId(e.target.value)}
              aria-label="코드를 확인할 인증 앱 선택"
              className="min-h-11 w-full rounded-lg border p-3"
            >
              {factors.map((factor) => (
                <option key={factor.id} value={factor.id}>
                  {factor.friendlyName || '인증 앱'}
                  {formatDate(factor.createdAt)
                    ? ` (${formatDate(factor.createdAt)} 등록)`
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
            placeholder="6자리 코드"
            aria-label="인증 앱 6자리 코드"
            className="min-h-11 w-full rounded-lg border p-3 text-center text-lg tracking-[0.3em]"
          />
          <button
            disabled={busy || !factorId}
            className="min-h-11 w-full rounded-lg bg-neutral-900 p-3 font-semibold text-white disabled:opacity-50 break-words"
          >
            {busy ? '확인 중…' : '확인'}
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
          취소하고 로그아웃
        </button>
      )}
    </main>
  )
}
