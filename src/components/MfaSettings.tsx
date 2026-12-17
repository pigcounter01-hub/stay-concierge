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
import { supabase } from '../lib/supabase'
import PasswordInput from './PasswordInput'

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : '알 수 없는 오류가 발생했어요.'
}

function formatDate(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('ko-KR')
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
      setFactors(await listFactors())
      setLoadError('')
    } catch (e) {
      setLoadError(errorText(e))
    }
  }

  useEffect(() => {
    if (!supabase) return
    let cancelled = false
    listFactors()
      .then((all) => {
        if (!cancelled) setFactors(all)
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError(errorText(e))
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (!supabase) {
    return (
      <section className="mt-6 rounded-xl border p-4">
        <h2 className="font-bold break-words">인증 앱 (2단계 인증)</h2>
        <p className="mt-1 text-sm text-neutral-600 break-words">
          데모 모드에서는 인증 앱을 등록할 수 없어요. 실제 계정으로 로그인하면
          Google Authenticator 같은 인증 앱으로 2단계 인증을 켤 수 있습니다.
        </p>
        <button
          disabled
          className="mt-3 min-h-11 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white opacity-50 break-words"
        >
          인증 앱 등록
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
          await unenroll(stale.id)
        } catch {
          // 정리 실패는 무시한다. 목록에 미완료로 남을 뿐이다.
        }
      }
      setEnrollment(await enrollTotp())
      setEnrollCode('')
      setCopied(false)
    } catch (e) {
      showMessage(errorText(e), true)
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
      await unenroll(factorId)
      await load()
      showMessage('인증 앱 등록을 취소했어요.')
    } catch {
      showMessage(
        '등록을 취소했지만 미완료 등록이 서버에 남았을 수 있어요. 목록에서 정리해 주세요.',
        true,
      )
      await load()
    } finally {
      setBusy(false)
    }
  }

  async function handleVerifyEnroll(e: FormEvent) {
    e.preventDefault()
    if (!enrollment || busy) return
    const formatError = validateTotpCode(enrollCode)
    if (formatError) {
      showMessage(formatError, true)
      return
    }
    setBusy(true)
    try {
      await verifyTotp(enrollment.factorId, enrollCode)
      setEnrollment(null)
      setEnrollCode('')
      await load()
      showMessage(
        '인증 앱 등록이 완료됐어요. 다음 로그인부터 비밀번호 뒤에 인증 앱 코드를 입력해야 합니다.',
      )
    } catch (err) {
      setEnrollCode('')
      showMessage(errorText(err), true)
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
      showMessage('복사하지 못했어요. 비밀키를 직접 입력해 주세요.', true)
    }
  }

  async function handleDeleteUnverified(factor: MfaFactor) {
    if (busy) return
    setBusy(true)
    try {
      await unenroll(factor.id)
      await load()
      showMessage('미완료 등록을 정리했어요.')
    } catch (e) {
      showMessage(errorText(e), true)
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
    showMessage('해제를 취소했어요.')
  }

  async function finishUnenroll(factor: MfaFactor) {
    await unenroll(factor.id)
    setUnenrollTarget(null)
    setUnenrollStep('password')
    setPassword('')
    setUnenrollCode('')
    await load()
    showMessage('인증 앱 등록을 해제했어요.')
  }

  async function handleUnenrollPassword(e: FormEvent) {
    e.preventDefault()
    if (!unenrollTarget || busy || !password) return
    const accountEmail = email?.trim() || emailInput.trim()
    if (!accountEmail) {
      showMessage('본인 확인을 위해 계정 이메일을 입력해 주세요.', true)
      return
    }
    setBusy(true)
    showMessage('')
    try {
      await reauthenticateWithPassword(accountEmail, password)
      setPassword('')
      // verified 해제는 aal2가 필요하므로, aal1 세션이면 코드 확인으로 승급한다.
      if (unenrollTarget.status === 'verified' && (await needsMfaStepUp())) {
        setUnenrollStep('code')
        showMessage('비밀번호가 확인됐어요. 마지막으로 인증 앱 코드를 입력해 주세요.')
        return
      }
      await finishUnenroll(unenrollTarget)
    } catch (err) {
      showMessage(errorText(err), true)
    } finally {
      setBusy(false)
    }
  }

  async function handleUnenrollCode(e: FormEvent) {
    e.preventDefault()
    if (!unenrollTarget || busy) return
    const formatError = validateTotpCode(unenrollCode)
    if (formatError) {
      showMessage(formatError, true)
      return
    }
    setBusy(true)
    try {
      await verifyTotp(stepUpFactorId || unenrollTarget.id, unenrollCode)
      setUnenrollCode('')
      await finishUnenroll(unenrollTarget)
    } catch (err) {
      setUnenrollCode('')
      showMessage(errorText(err), true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-6 rounded-xl border p-4">
      <h2 className="font-bold break-words">인증 앱 (2단계 인증)</h2>
      <p className="mt-1 text-sm text-neutral-600 break-words">
        Google Authenticator 같은 인증 앱을 등록하면, 로그인할 때 비밀번호 뒤에
        6자리 코드를 한 번 더 확인합니다. 마스터 계정은 등록을 권장해요.
      </p>

      {factors === null && !loadError && (
        <p className="mt-3 text-sm text-neutral-600">등록 상태를 불러오는 중…</p>
      )}
      {loadError && (
        <div className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800 break-words">
          <p>등록 상태를 불러오지 못했어요: {loadError}</p>
          <button
            onClick={() => void load()}
            className="mt-2 min-h-11 rounded-lg border border-red-300 px-4 py-2 font-semibold break-words"
          >
            다시 불러오기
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
                  {factor.friendlyName || '인증 앱'} · 사용 중
                </p>
                {formatDate(factor.createdAt) && (
                  <p className="text-xs text-neutral-500">
                    {formatDate(factor.createdAt)} 등록
                  </p>
                )}
              </div>
              <button
                onClick={() => openUnenroll(factor)}
                disabled={busy || enrollment !== null}
                className="min-h-11 rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 disabled:opacity-50 break-words"
              >
                등록 해제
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
                등록을 마치지 않은 인증 앱이 있어요. 다시 등록하거나 정리해 주세요.
              </p>
              <button
                onClick={() => void handleDeleteUnverified(factor)}
                disabled={busy}
                className="min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50 break-words"
              >
                미완료 등록 정리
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
            ? '처리 중…'
            : verified.length > 0
              ? '인증 앱 추가 등록'
              : '인증 앱 등록'}
        </button>
      )}

      {enrollment && (
        <div className="mt-4 space-y-3">
          <p className="text-sm break-words">
            1. 인증 앱으로 아래 QR을 스캔하세요. 스캔이 어려우면 비밀키를 직접
            입력해도 됩니다.
          </p>
          <img
            src={enrollment.qrCodeSvg}
            alt="인증 앱 등록용 QR 코드"
            width={192}
            height={192}
            className="rounded-lg border bg-white p-2"
          />
          <div>
            <p className="text-xs font-semibold text-neutral-500">수동 입력용 비밀키</p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <code className="min-w-0 rounded-lg bg-neutral-100 px-3 py-2 text-sm break-all">
                {groupSecret(enrollment.secret)}
              </code>
              <button
                type="button"
                onClick={() => void handleCopySecret()}
                className="min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold break-words"
              >
                {copied ? '복사됐어요' : '복사'}
              </button>
            </div>
            <p className="mt-1 text-xs text-neutral-500 break-words">
              비밀키는 이 화면에서만 볼 수 있고, 다른 사람과 공유하면 안 돼요.
            </p>
          </div>
          <form onSubmit={handleVerifyEnroll} className="space-y-3">
            <label htmlFor="mfa-enroll-code" className="block text-sm break-words">
              2. 인증 앱에 표시된 6자리 코드를 입력해 활성화하세요.
            </label>
            <input
              id="mfa-enroll-code"
              value={enrollCode}
              onChange={(e) => setEnrollCode(e.target.value)}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="6자리 코드"
              className="min-h-11 w-full rounded-lg border p-3 tracking-widest"
            />
            <div className="flex flex-wrap gap-2">
              <button
                disabled={busy}
                className="min-h-11 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50 break-words"
              >
                {busy ? '확인 중…' : '활성화'}
              </button>
              <button
                type="button"
                onClick={() => void handleCancelEnroll()}
                disabled={busy}
                className="min-h-11 rounded-lg border px-4 py-2 disabled:opacity-50 break-words"
              >
                취소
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
          <p className="text-sm break-words">
            인증 앱 등록을 해제하면 로그인할 때 코드 확인을 하지 않게 돼요.
            본인 확인을 위해 현재 비밀번호를 입력해 주세요.
          </p>
          {!email && (
            <input
              type="email"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="계정 이메일"
              autoComplete="email"
              className="min-h-11 w-full rounded-lg border p-3"
            />
          )}
          <PasswordInput
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="현재 비밀번호"
            autoComplete="current-password"
            className="min-h-11 w-full rounded-lg border p-3"
          />
          <div className="flex flex-wrap gap-2">
            <button
              disabled={busy || !password || (!email && !emailInput.trim())}
              className="min-h-11 rounded-lg bg-red-700 px-4 py-2 font-semibold text-white disabled:opacity-50 break-words"
            >
              {busy ? '확인 중…' : '비밀번호 확인하고 해제'}
            </button>
            <button
              type="button"
              onClick={closeUnenroll}
              disabled={busy}
              className="min-h-11 rounded-lg border px-4 py-2 disabled:opacity-50 break-words"
            >
              취소
            </button>
          </div>
        </form>
      )}

      {unenrollTarget && unenrollStep === 'code' && (
        <form
          onSubmit={handleUnenrollCode}
          className="mt-4 space-y-3 rounded-lg border border-red-200 p-3"
        >
          <p className="text-sm break-words">
            마지막으로 인증 앱의 6자리 코드를 입력하면 등록이 해제돼요.
          </p>
          {verified.length > 1 && (
            <select
              value={stepUpFactorId}
              onChange={(e) => setStepUpFactorId(e.target.value)}
              aria-label="코드를 확인할 인증 앱 선택"
              className="min-h-11 w-full rounded-lg border p-3"
            >
              {verified.map((factor) => (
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
            value={unenrollCode}
            onChange={(e) => setUnenrollCode(e.target.value)}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="6자리 코드"
            aria-label="인증 앱 6자리 코드"
            className="min-h-11 w-full rounded-lg border p-3 tracking-widest"
          />
          <div className="flex flex-wrap gap-2">
            <button
              disabled={busy}
              className="min-h-11 rounded-lg bg-red-700 px-4 py-2 font-semibold text-white disabled:opacity-50 break-words"
            >
              {busy ? '해제 중…' : '코드 확인하고 해제'}
            </button>
            <button
              type="button"
              onClick={closeUnenroll}
              disabled={busy}
              className="min-h-11 rounded-lg border px-4 py-2 disabled:opacity-50 break-words"
            >
              취소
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
