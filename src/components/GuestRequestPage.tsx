import { friendlyErrorMessage } from '../lib/friendlyError'
import { useEffect, useState, type FormEvent } from 'react'
import {
  fetchGuestRequestStatus,
  submitGuestRequest,
  uploadRequestPhoto,
  type GuestRequestStatus,
} from '../lib/api'
import { createDemoRequest, loadDemoRequests } from '../lib/demoRequests'
import { guideUrl } from '../lib/publicGuide'
import {
  MAX_PHOTOS,
  REQUEST_TYPES,
  STATUS_LABELS,
  isTokenFormat,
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

function EmergencyNotice() {
  const { t } = useI18n()
  return (
    <p className="mt-6 rounded-lg bg-red-50 p-3 text-sm text-red-900">
{t('emergency')}
    </p>
  )
}

export function RequestFormPage({ slug }: { slug: string }) {
  const { t, locale } = useI18n()
  const params = new URLSearchParams(window.location.search)
  const initialType = params.get('type')
  const [type, setType] = useState<RequestType>(
    REQUEST_TYPES.includes(initialType as RequestType) ? (initialType as RequestType) : '기타',
  )
  const [body, setBody] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [doneUrl, setDoneUrl] = useState('')
  const [photoWarning, setPhotoWarning] = useState('')
  // 같은 폼 제출을 다시 눌러도 중복 요청이 생기지 않게 한 번만 만든다.
  const [idempotencyKey] = useState(() => crypto.randomUUID())

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const validation = validateRequest({ type, body }, locale) ?? validatePhotos(files, locale)
    if (validation) {
      setError(validation)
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
        })
        setDoneUrl(requestStatusUrl(window.location.origin, slug, request.token))
        return
      }

      const submitted = await submitGuestRequest({
        slug,
        type,
        body: body.trim(),
        idempotencyKey,
      })
      if (!submitted.token) {
        throw new Error(t('alreadySubmittedRequest'))
      }
      const warnings: string[] = []
      for (const file of files) {
        try {
          await uploadRequestPhoto(submitted.token, await compressImage(file))
        } catch (err) {
          warnings.push(`${file.name}: ${friendlyErrorMessage(err, locale)}`)
        }
      }
      if (warnings.length > 0) {
        setPhotoWarning(t('photoUploadPartialWarning', { warnings: warnings.join(' / ') }))
      }
      setDoneUrl(requestStatusUrl(window.location.origin, slug, submitted.token))
    } catch (err) {
      setError(friendlyErrorMessage(err, locale))
    } finally {
      setBusy(false)
    }
  }

  if (doneUrl) {
    return (
      <main className="mx-auto max-w-xl px-5 py-10">
        <h1 className="text-2xl font-bold">{t('requestDone')}</h1>
        <p className="mt-2 text-sm leading-relaxed text-neutral-700">
          {t('requestStatusLinkHint')}
        </p>
        {photoWarning && (
          <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{photoWarning}</p>
        )}
        <a
          href={doneUrl}
          className="mt-5 block rounded-lg bg-neutral-900 p-3 text-center font-semibold text-white"
        >
          {t('checkMyRequestStatus')}
        </a>
        <p className="mt-3 text-xs break-all text-neutral-500">{doneUrl}</p>
        <EmergencyNotice />
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-5">
      <div className="flex items-center justify-between gap-2">
        <a href={guideUrl(window.location.origin, slug)} className="inline-flex min-h-11 items-center text-sm underline">
          ← {t('backToGuide')}
        </a>
        <LanguageSwitcher />
      </div>
      <h1 className="mt-3 text-2xl font-bold">{t('requestTitle')}</h1>
      <p className="mt-1 text-sm text-neutral-600">
        {t('requestIntro')}
      </p>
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
        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        <button
          disabled={busy}
          className="w-full rounded-lg bg-neutral-900 p-3 font-semibold text-white disabled:opacity-50"
        >
          {busy ? t('submitting') : t('submitRequest')}
        </button>
      </form>
      <EmergencyNotice />
    </main>
  )
}

export function MyRequestPage({ slug }: { slug: string }) {
  const { t, locale } = useI18n()
  const token = window.location.hash.replace(/^#/, '')
  const [status, setStatus] = useState<GuestRequestStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    if (!isTokenFormat(token)) {
      setLoading(false)
      setError(t('invalidRequestLink'))
      return
    }
    const load = isSupabaseConfigured
      ? fetchGuestRequestStatus(token)
      : Promise.resolve(
          (() => {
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
          })(),
        )
    load
      .then((result) => {
        if (cancelled) return
        if (!result) {
          setError(t('requestNotFound'))
        } else {
          setStatus(result)
        }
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
  }, [slug, token, locale, t])

  if (loading) {
    return (
      <main className="mx-auto max-w-xl px-5 py-10">
        <p className="text-sm text-neutral-600">{t('loadingRequestStatus')}</p>
      </main>
    )
  }

  if (error || !status) {
    return (
      <main className="mx-auto max-w-xl px-5 py-10">
        <h1 className="text-xl font-bold">{t('cannotCheckRequest')}</h1>
        <p className="mt-2 text-sm text-neutral-600">{error}</p>
        <a
          href={guideUrl(window.location.origin, slug)}
          className="mt-4 inline-block rounded-lg border px-4 py-2 font-semibold"
        >
          {t('backToGuide')}
        </a>
        <EmergencyNotice />
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-xl px-5 py-8">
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
      <p className="mt-3 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm whitespace-pre-wrap break-words">{status.body}</p>
      <p className="mt-2 text-sm text-neutral-600">
        {t('submittedAt', { date: formatDateTime(status.createdAt, locale) })}
        {status.attachmentCount > 0 &&
          t('photoCountPart', { count: status.attachmentCount })}
      </p>

      <section className="mt-6">
        <h2 className="text-lg font-extrabold tracking-tight text-neutral-950">{t('requestHistory')}</h2>
        <ul className="mt-3 space-y-2">
          {status.events.map((event, index) => (
            <li key={index} className="rounded-xl border p-3">
              <p className="text-sm font-semibold">
                {event.actorType === 'operator' ? t('actorOperator') : t('actorSubmitted')} ·{' '}
                {t(STATUS_LABEL_KEYS[event.status])}
              </p>
              {event.message && (
                <p className="mt-1 text-sm whitespace-pre-wrap break-words">{event.message}</p>
              )}
              <p className="mt-1 text-xs text-neutral-500">
                {formatDateTime(event.createdAt, locale)}
              </p>
            </li>
          ))}
        </ul>
      </section>
      <button
        onClick={() => window.location.reload()}
        className="mt-5 rounded-lg border px-4 py-2 font-semibold"
      >
        {t('refreshStatus')}
      </button>
      <EmergencyNotice />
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
