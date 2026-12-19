import { friendlyErrorMessage } from '../lib/friendlyError'
import { LogoSymbol } from './Logo'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { loadSeenState, saveSeenState } from '../lib/newAlerts'
import { notifyBrowser } from './useNewAlerts'
import {
  fetchGuestRequestStatus,
  fetchPublicGuide,
  reissueGuestRequestToken,
  submitGuestRequest,
  uploadRequestPhoto,
  type GuestRequestStatus,
} from '../lib/api'
import { createDemoRequest, loadDemoRequests, reissueDemoRequest } from '../lib/demoRequests'
import { guideUrl } from '../lib/publicGuide'
import {
  MAX_PHOTOS,
  REQUEST_TYPES,
  STATUS_LABELS,
  isTokenFormat,
  myRequestUrl,
  requestStatusUrl,
  validatePhotos,
  validateRequest,
  type RequestType,
} from '../lib/requests'
import { isSupabaseConfigured } from '../lib/supabase'
import { DEMO_PROPERTIES_KEY } from '../lib/demoGuide'
import type { Property } from '../lib/properties'
import { formatDateTime } from '../lib/format'
import { LanguageSwitcher, useI18n } from '../lib/i18n'
import { compressImage } from '../lib/image'
import { loadDemoGuide } from '../lib/demoGuide'
import { withLoadTimeout } from '../lib/loadTimeout'
import { LoadingSpinner } from './ListNotice'
import EmergencyBanner from './EmergencyBanner'
import {
  clearDraft,
  detectSensitivePatterns,
  loadDraft,
  saveDraft,
  type SensitiveKind,
} from '../lib/edgeCases'
import type { MessageKey } from '../lib/i18nCore'
import {
  formatReceiptCode,
  getOrCreateClientKey,
  isReceiptCodeFormat,
  normalizeReceiptCode,
  validateRecoveryPin,
} from '../lib/guestRecovery'


const REQUEST_TYPE_LABEL_KEYS: Record<RequestType, import('../lib/i18nCore').MessageKey> = {
  생활용품: 'requestTypeSupplies',
  청결: 'requestTypeCleanliness',
  시설: 'requestTypeFacility',
  기타: 'requestTypeOther',
}

const STATUS_LABEL_KEYS: Record<keyof typeof STATUS_LABELS, import('../lib/i18nCore').MessageKey> = {
  received: 'statusReceived',
  in_progress: 'statusInProgress',
  completed: 'statusCompleted',
}

const SENSITIVE_KIND_KEYS: Record<SensitiveKind, MessageKey> = {
  residentId: 'edgeSensitiveResidentId',
  card: 'edgeSensitiveCard',
  bankAccount: 'edgeSensitiveBankAccount',
  doorCode: 'edgeSensitiveDoorCode',
  password: 'edgeSensitivePassword',
}

export function RequestFormPage({ slug }: { slug: string }) {
  const { t, locale } = useI18n()
  const params = new URLSearchParams(window.location.search)
  const initialType = params.get('type')
  // 입력 초안: 새로고침·세션 만료에도 작성 중 내용이 사라지지 않게 한다.
  const draftKey = `guest-request:${slug}`
  const [restoredDraft] = useState(() =>
    loadDraft<{ type: RequestType; body: string }>(draftKey),
  )
  const [type, setType] = useState<RequestType>(
    REQUEST_TYPES.includes(initialType as RequestType)
      ? (initialType as RequestType)
      : restoredDraft && REQUEST_TYPES.includes(restoredDraft.type)
        ? restoredDraft.type
        : '기타',
  )
  const [body, setBody] = useState(restoredDraft?.body ?? '')
  const [sensitiveConfirmedFor, setSensitiveConfirmedFor] = useState('')
  const [showSensitiveWarning, setShowSensitiveWarning] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [doneUrl, setDoneUrl] = useState('')
  const [showDone, setShowDone] = useState(false)
  const [receiptCode, setReceiptCode] = useState('')
  const [alreadySubmitted, setAlreadySubmitted] = useState(false)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const [pin, setPin] = useState('')
  const [pinConfirm, setPinConfirm] = useState('')
  const [photoWarning, setPhotoWarning] = useState('')
  // 같은 폼 제출을 다시 눌러도 중복 요청이 생기지 않게 한 번만 만든다.
  const [idempotencyKey] = useState(() => crypto.randomUUID())
  // 없는·미발행 숙소면 폼 자체를 열지 않는다(제출 시점에야 실패하지 않게).
  const [propertyState, setPropertyState] = useState<
    'checking' | 'ok' | 'missing' | 'error'
  >('checking')
  useEffect(() => {
    if (showDone) return
    if (body.trim()) {
      saveDraft(draftKey, { type, body }, { ttlMs: 24 * 60 * 60 * 1000 })
    } else {
      clearDraft(draftKey)
    }
  }, [draftKey, type, body, showDone])
  useEffect(() => {
    let cancelled = false
    const load = isSupabaseConfigured
      ? fetchPublicGuide(slug)
      : Promise.resolve(loadDemoGuide(slug))
    withLoadTimeout(load)
      .then((guide) => {
        if (!cancelled) setPropertyState(guide ? 'ok' : 'missing')
      })
      .catch(() => {
        if (!cancelled) setPropertyState('error')
      })
    return () => {
      cancelled = true
    }
  }, [slug])

  const sensitiveFindings = detectSensitivePatterns(body)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const validation = validateRequest({ type, body }, locale) ?? validatePhotos(files, locale)
    if (validation) {
      setError(validation)
      return
    }
    const pinProblem = validateRecoveryPin(pin)
    if (pinProblem) {
      setError(t(pinProblem === 'format' ? 'recoveryPinFormat' : 'recoveryPinWeak'))
      return
    }
    if (pin !== pinConfirm) {
      setError(t('recoveryPinMismatch'))
      return
    }
    // 개인정보로 보이는 내용이 있으면 한 번 경고하고, 확인 후 제출을 받는다.
    if (sensitiveFindings.length > 0 && sensitiveConfirmedFor !== body) {
      setShowSensitiveWarning(true)
      return
    }
    await submitRequest()
  }

  async function submitRequest() {
    if (busy) return
    // 민감정보 경고의 '그대로 제출' 경로에서도 PIN을 다시 확인한다.
    const pinProblem = validateRecoveryPin(pin)
    if (pinProblem || pin !== pinConfirm) {
      setError(
        pinProblem
          ? t(pinProblem === 'format' ? 'recoveryPinFormat' : 'recoveryPinWeak')
          : t('recoveryPinMismatch'),
      )
      return
    }
    setBusy(true)
    setError('')
    try {
      if (!isSupabaseConfigured) {
        const properties = JSON.parse(
          localStorage.getItem(DEMO_PROPERTIES_KEY) ?? '[]',
        ) as Property[]
        const property = properties.find(
          (p) => p.publicSlug === slug && p.published && p.isActive,
        )
        if (!property) throw new Error(t('guideNotPublishedProperty'))
        const request = createDemoRequest({
          slug,
          propertyId: property.id,
          propertyName: property.name,
          type,
          body: body.trim(),
          photoCount: files.length,
          pin,
        })
        clearDraft(draftKey)
        setReceiptCode(request.receiptCode ?? '')
        setDoneUrl(requestStatusUrl(window.location.origin, slug, request.token))
        setShowDone(true)
        return
      }

      const submitted = await submitGuestRequest({
        slug,
        type,
        body: body.trim(),
        idempotencyKey,
        pin,
        clientKey: getOrCreateClientKey(),
      })
      setReceiptCode(submitted.receiptCode ?? '')
      if (!submitted.token) {
        // 멱등 중복: 접수번호가 있으면 재발급 안내를, 없으면(구버전 접수분)
        // 기존 안내를 보여준다.
        if (!submitted.receiptCode) {
          throw new Error(t('alreadySubmittedRequest'))
        }
        setAlreadySubmitted(true)
        clearDraft(draftKey)
        setShowDone(true)
        return
      }
      const warnings: string[] = []
      for (const file of files) {
        try {
          await uploadRequestPhoto(submitted.token, await compressImage(file, locale))
        } catch (err) {
          warnings.push(`${file.name}: ${friendlyErrorMessage(err, locale)}`)
        }
      }
      if (warnings.length > 0) {
        setPhotoWarning(t('photoUploadPartialWarning', { warnings: warnings.join(' / ') }))
      }
      clearDraft(draftKey)
      setDoneUrl(requestStatusUrl(window.location.origin, slug, submitted.token))
      setShowDone(true)
    } catch (err) {
      const message = err instanceof Error ? err.message : ''
      setError(
        message.includes('너무 많')
          ? t('requestRateLimited')
          : friendlyErrorMessage(err, locale),
      )
    } finally {
      setBusy(false)
    }
  }

  if (propertyState === 'checking') {
    return (
      <main className="mx-auto max-w-xl px-4 pt-10 pb-36 sm:px-5">
        <div className="flex justify-end">
          <LanguageSwitcher />
        </div>
        <LoadingSpinner label={t('loadingGuide')} />
        <EmergencyBanner />
      </main>
    )
  }

  if (propertyState !== 'ok') {
    return (
      <main className="mx-auto max-w-xl px-4 pt-10 pb-36 sm:px-5">
        <div className="flex justify-end">
          <LanguageSwitcher />
        </div>
        <h1 className="mt-4 text-xl font-bold break-words">
          {propertyState === 'missing' ? t('guideUnavailable') : t('guideLoadFailed')}
        </h1>
        <p className="mt-2 text-sm text-neutral-600 break-words">
          {propertyState === 'missing' ? t('contactOperator') : t('networkRetry')}
        </p>
        {propertyState === 'error' && (
          <button
            onClick={() => window.location.reload()}
            className="mt-4 min-h-11 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white"
          >
            {t('retry')}
          </button>
        )}
        <EmergencyBanner />
      </main>
    )
  }

  if (showDone) {
    return (
      <main className="mx-auto max-w-xl px-5 pt-10 pb-36">
        <div className="flex justify-end">
          <LanguageSwitcher />
        </div>
        <h1 className="mt-2 text-2xl font-bold">{t('requestDone')}</h1>
        <p className="mt-2 text-sm leading-relaxed text-neutral-700">
          {alreadySubmitted
            ? t('alreadySubmittedReceiptHint')
            : t('requestStatusLinkHint')}
        </p>
        {photoWarning && (
          <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{photoWarning}</p>
        )}
        {receiptCode && (
          <section className="mt-5 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
            <p className="text-sm font-semibold text-neutral-600">
              {t('receiptCodeLabel')}
            </p>
            <p className="mt-1 font-mono text-2xl font-extrabold tracking-widest break-all">
              {formatReceiptCode(receiptCode)}
            </p>
            <p className="mt-2 text-sm leading-relaxed text-neutral-600">
              {t('receiptCodeHint')}
            </p>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(
                    formatReceiptCode(receiptCode),
                  )
                  setCopyState('copied')
                } catch {
                  setCopyState('failed')
                }
              }}
              className="mt-3 min-h-11 rounded-lg border px-4 py-2 font-semibold"
            >
              {t('copy')}
            </button>
            {copyState !== 'idle' && (
              <p role="status" className="mt-2 text-sm font-semibold">
                {copyState === 'copied' ? t('copied') : t('copyFailed')}
              </p>
            )}
          </section>
        )}
        {doneUrl ? (
          <>
            <a
              href={doneUrl}
              className="mt-5 block rounded-lg bg-neutral-900 p-3 text-center font-semibold text-white"
            >
              {t('checkMyRequestStatus')}
            </a>
            <p className="mt-3 text-xs break-all text-neutral-500">{doneUrl}</p>
          </>
        ) : (
          <a
            href={myRequestUrl(window.location.origin, slug)}
            className="mt-5 block rounded-lg bg-neutral-900 p-3 text-center font-semibold text-white"
          >
            {t('recoveryGo')}
          </a>
        )}
        <EmergencyBanner />
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-xl px-4 pt-8 pb-36 sm:px-5">
      <div className="flex items-center justify-between gap-2">
        <a href={guideUrl(window.location.origin, slug)} className="inline-flex min-h-11 items-center text-sm underline">
          <LogoSymbol className="mr-2 h-6 w-auto shrink-0 text-black" />
          ← {t('backToGuide')}
        </a>
        <LanguageSwitcher />
      </div>
      <h1 className="mt-3 text-2xl font-bold">{t('requestTitle')}</h1>
      <p className="mt-1 text-sm text-neutral-600">
        {t('requestIntro')}
      </p>
      {restoredDraft?.body && (
        <p role="status" className="mt-3 rounded-lg bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-900">
          {t('edgeDraftRestored')}
        </p>
      )}
      <form onSubmit={handleSubmit} className="mt-5 space-y-3">
        <select
          aria-label={t('requestTypeLabel')}
          value={type}
          onChange={(e) => setType(e.target.value as RequestType)}
          className="w-full rounded-lg border p-3"
        >
          {REQUEST_TYPES.map((typeValue) => (
            <option key={typeValue} value={typeValue}>
              {t(REQUEST_TYPE_LABEL_KEYS[typeValue])}
            </option>
          ))}
        </select>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={t('requestPlaceholder')}
          aria-label={t('requestTitle')}
          rows={5}
          maxLength={1000}
          className="w-full rounded-lg border p-3"
        />
        <label className="block text-sm">
          {t('attachPhotosLabel', { max: MAX_PHOTOS })}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, MAX_PHOTOS))}
            className="mt-2 w-full rounded-lg border p-3"
          />
        </label>
        <p className="text-xs text-neutral-500">
          {t('photoPrivacyHint')}
        </p>
        <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
          <label className="block text-sm font-semibold">
            {t('recoveryPinLabel')}
            <input
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              pattern="[0-9]*"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ''))}
              aria-label={t('recoveryPinLabel')}
              className="mt-2 w-full rounded-lg border p-3 tracking-[0.5em]"
            />
          </label>
          <label className="mt-3 block text-sm font-semibold">
            {t('recoveryPinConfirmLabel')}
            <input
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              pattern="[0-9]*"
              maxLength={6}
              value={pinConfirm}
              onChange={(e) =>
                setPinConfirm(e.target.value.replace(/[^0-9]/g, ''))
              }
              aria-label={t('recoveryPinConfirmLabel')}
              className="mt-2 w-full rounded-lg border p-3 tracking-[0.5em]"
            />
          </label>
          <p className="mt-2 text-xs leading-relaxed text-neutral-500">
            {t('recoveryPinHint')}
          </p>
        </div>
        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {showSensitiveWarning && sensitiveFindings.length > 0 && (
          <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4">
            <p className="font-extrabold break-words text-amber-950">
              {t('edgeSensitiveTitle')}
            </p>
            <p className="mt-1 text-sm leading-relaxed break-words text-amber-900">
              {t('edgeSensitiveBody', {
                kinds: sensitiveFindings
                  .map((finding) => t(SENSITIVE_KIND_KEYS[finding.kind]))
                  .join(', '),
              })}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowSensitiveWarning(false)}
                className="min-h-11 rounded-lg border border-amber-400 bg-white px-4 py-2 font-semibold text-amber-950"
              >
                {t('edgeSensitiveEdit')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setSensitiveConfirmedFor(body)
                  setShowSensitiveWarning(false)
                  void submitRequest()
                }}
                className="min-h-11 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50"
              >
                {t('edgeSensitiveSubmitAnyway')}
              </button>
            </div>
          </div>
        )}
        <button
          disabled={busy}
          className="w-full rounded-lg bg-neutral-900 p-3 font-semibold text-white disabled:opacity-50"
        >
          {busy ? t('submitting') : t('submitRequest')}
        </button>
      </form>
      <EmergencyBanner />
    </main>
  )
}

/**
 * 접수번호+PIN 본인 재발급 폼. 실패 사유는 서버와 마찬가지로 구분하지
 * 않고 하나의 안내만 보여준다.
 */
function RecoveryForm({ slug }: { slug: string }) {
  const { t } = useI18n()
  const [receipt, setReceipt] = useState('')
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!isReceiptCodeFormat(receipt) || !/^[0-9]{6}$/.test(pin)) {
      setError(t('recoveryFailed'))
      return
    }
    setBusy(true)
    setError('')
    try {
      const code = normalizeReceiptCode(receipt)
      const token = isSupabaseConfigured
        ? (await reissueGuestRequestToken({ slug, receiptCode: code, pin }))
            .token
        : reissueDemoRequest({ slug, receiptCode: code, pin })
      if (!token) {
        setError(t('recoveryFailed'))
        return
      }
      window.location.hash = token
      window.location.reload()
    } catch {
      setError(t('recoveryFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-6 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
      <h2 className="text-lg font-extrabold tracking-tight">
        {t('recoveryTitle')}
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-neutral-600">
        {t('recoveryIntro')}
      </p>
      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        <label className="block text-sm font-semibold">
          {t('receiptCodeLabel')}
          <input
            value={receipt}
            onChange={(e) => setReceipt(e.target.value.toUpperCase())}
            placeholder="XXXX-XXXX-XX"
            autoComplete="off"
            autoCapitalize="characters"
            aria-label={t('receiptCodeLabel')}
            className="mt-2 w-full rounded-lg border p-3 font-mono tracking-widest uppercase"
          />
        </label>
        <label className="block text-sm font-semibold">
          {t('recoveryPinLabel')}
          <input
            type="password"
            inputMode="numeric"
            autoComplete="current-password"
            pattern="[0-9]*"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ''))}
            aria-label={t('recoveryPinLabel')}
            className="mt-2 w-full rounded-lg border p-3 tracking-[0.5em]"
          />
        </label>
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
            {error}
          </p>
        )}
        <button
          disabled={busy}
          className="w-full rounded-lg bg-neutral-900 p-3 font-semibold text-white disabled:opacity-50"
        >
          {busy ? t('submitting') : t('recoverySubmit')}
        </button>
      </form>
    </section>
  )
}

export function MyRequestPage({ slug }: { slug: string }) {
  const { t, locale } = useI18n()
  const token = window.location.hash.replace(/^#/, '')
  const [status, setStatus] = useState<GuestRequestStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [seenAt, setSeenAt] = useState('')
  const [pollFailed, setPollFailed] = useState(false)
  const notifiedCountRef = useRef(0)

  const loadStatus = useCallback(async (): Promise<GuestRequestStatus | null> => {
    if (!isTokenFormat(token)) throw new Error(t('invalidRequestLink'))
    if (isSupabaseConfigured) return fetchGuestRequestStatus(token)
    const demo = loadDemoRequests().find((r) => r.token === token && r.slug === slug)
    if (!demo) return null
    return {
      id: demo.id,
      type: demo.type,
      body: demo.body,
      status: demo.status,
      createdAt: demo.createdAt,
      updatedAt: demo.updatedAt,
      expiresAt: '',
      propertyName: demo.propertyName,
      propertySlug: demo.slug,
      events: demo.events,
      attachmentCount: demo.attachmentCount,
    } satisfies GuestRequestStatus
  }, [slug, token, t])

  useEffect(() => {
    let cancelled = false
    withLoadTimeout(loadStatus())
      .then((result) => {
        if (cancelled) return
        if (!result) setError(t('requestNotFound'))
        else setStatus(result)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(friendlyErrorMessage(e, locale))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [loadStatus, locale, t])

  // 운영자 답변·상태 변경을 30초마다 확인한다.
  useEffect(() => {
    if (!isTokenFormat(token)) return
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      loadStatus()
        .then((result) => {
          if (result) setStatus(result)
          setPollFailed(false)
        })
        .catch(() => setPollFailed(true))
    }, 30000)
    return () => window.clearInterval(timer)
  }, [loadStatus, token])

  // 확인 기준점은 요청별로 저장한다(토큰 원문은 저장하지 않는다).
  useEffect(() => {
    if (!status) return
    setSeenAt(loadSeenState(`guest-request:${status.id}`).events ?? '')
  }, [status?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const operatorEvents = status?.events.filter((e) => e.actorType === 'operator') ?? []
  const newEventCount = seenAt
    ? operatorEvents.filter((e) => Date.parse(e.createdAt) > Date.parse(seenAt)).length
    : operatorEvents.length

  useEffect(() => {
    if (newEventCount > notifiedCountRef.current && notifiedCountRef.current > 0) {
      notifyBrowser(t('guestNewReply', { count: newEventCount }), status?.propertyName ?? '')
    }
    notifiedCountRef.current = Math.max(notifiedCountRef.current, newEventCount)
  }, [newEventCount, status?.propertyName, t])

  function markChecked() {
    if (!status) return
    const now = new Date().toISOString()
    saveSeenState(`guest-request:${status.id}`, { events: now })
    setSeenAt(now)
    notifiedCountRef.current = 0
  }

  if (loading) {
    return (
      <main className="mx-auto max-w-xl px-5 pt-10 pb-36">
        <LoadingSpinner label={t('loadingRequestStatus')} />
        <EmergencyBanner />
      </main>
    )
  }

  if (error || !status) {
    return (
      <main className="mx-auto max-w-xl px-5 pt-10 pb-36">
        <div className="flex justify-end">
          <LanguageSwitcher />
        </div>
        <h1 className="mt-2 text-xl font-bold">{t('cannotCheckRequest')}</h1>
        <p className="mt-2 text-sm text-neutral-600">{error}</p>
        <RecoveryForm slug={slug} />
        <a
          href={guideUrl(window.location.origin, slug)}
          className="mt-4 inline-block rounded-lg border px-4 py-2 font-semibold"
        >
          {t('backToGuide')}
        </a>
        <EmergencyBanner />
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-xl px-5 pt-8 pb-36">
      <a href={guideUrl(window.location.origin, slug)} className="text-sm underline">
        {t('backToPropertyGuide', { name: status.propertyName })}
      </a>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold">{t('myRequest')}</h1>
        <span className="rounded-full bg-neutral-900 px-3 py-1 text-sm font-semibold text-white">
          {t(STATUS_LABEL_KEYS[status.status])}
        </span>
        <span className="rounded-full bg-neutral-100 px-3 py-1 text-sm">{REQUEST_TYPE_LABEL_KEYS[status.type as RequestType] ? t(REQUEST_TYPE_LABEL_KEYS[status.type as RequestType]) : status.type}</span>
      </div>
      {newEventCount > 0 && (
        <div role="alert" className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-[15px] font-bold text-amber-950">
          <span className="min-w-0 flex-1">{t('guestNewReply', { count: newEventCount })}</span>
          <button type="button" onClick={markChecked} className="min-h-11 shrink-0 rounded-lg bg-neutral-900 px-3 py-1.5 text-sm font-bold text-white">
            {t('guestNewReplyCheck')}
          </button>
        </div>
      )}
      <p className="mt-3 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm whitespace-pre-wrap break-words">{status.body}</p>
      <p className="mt-2 text-sm text-neutral-600">
        {t('submittedAt', { date: formatDateTime(status.createdAt, locale) })}
        {status.attachmentCount > 0 &&
          t('photoCountPart', { count: status.attachmentCount })}
      </p>

      {pollFailed && (
        <p role="status" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 break-words">
          {t('backgroundLoadFailed')}
        </p>
      )}
      <section className="mt-6">
        <h2 className="text-lg font-extrabold tracking-tight text-neutral-950">{t('requestHistory')}</h2>
        <ul className="mt-3 space-y-2">
          {status.events.map((event, index) => {
            const isNew =
              event.actorType === 'operator' &&
              (!seenAt || Date.parse(event.createdAt) > Date.parse(seenAt))
            return (
            <li
              key={index}
              className={`rounded-xl border p-3 transition-colors ${isNew ? 'border-amber-300 bg-amber-50' : ''}`}
            >
              <p className="text-sm font-semibold">
                {event.actorType === 'operator' ? t('actorOperator') : t('actorSubmitted')} ·{' '}
                {t(STATUS_LABEL_KEYS[event.status])}
              </p>
              {event.message && (
                <p className="mt-1 text-sm whitespace-pre-wrap break-words">{event.message}</p>
              )}
              <p className="mt-1 text-xs text-neutral-500">
                {formatDateTime(event.createdAt, locale)}
                {isNew && (
                  <span className="ml-2 rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-extrabold text-white">
                    {t('newAlertBadge', { count: 1 })}
                  </span>
                )}
              </p>
            </li>
            )
          })}
        </ul>
      </section>
      <button
        onClick={() => window.location.reload()}
        className="mt-5 rounded-lg border px-4 py-2 font-semibold"
      >
        {t('refreshStatus')}
      </button>
      <EmergencyBanner />
    </main>
  )
}


export default function GuestRequestPages({
  kind,
  slug,
}: {
  kind: 'requestForm' | 'myRequest'
  slug: string
}) {
  return kind === 'requestForm' ? (
    <RequestFormPage slug={slug} />
  ) : (
    <MyRequestPage slug={slug} />
  )
}
