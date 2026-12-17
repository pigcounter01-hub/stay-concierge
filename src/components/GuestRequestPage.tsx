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

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : '알 수 없는 오류가 발생했어요.'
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
    const validation = validateRequest({ type, body }) ?? validatePhotos(files)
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
        if (!property) throw new Error('안내가 발행되지 않은 숙소예요.')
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
        throw new Error(
          '이미 접수된 요청이에요. 처음 접수할 때 받은 확인 링크로 상태를 확인해 주세요.',
        )
      }
      const warnings: string[] = []
      for (const file of files) {
        try {
          await uploadRequestPhoto(submitted.token, await compressImage(file))
        } catch (err) {
          warnings.push(`${file.name}: ${errorMessage(err)}`)
        }
      }
      if (warnings.length > 0) {
        setPhotoWarning(`요청은 접수됐지만 사진 일부가 올라가지 않았어요. ${warnings.join(' / ')}`)
      }
      setDoneUrl(requestStatusUrl(window.location.origin, slug, submitted.token))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (doneUrl) {
    return (
      <main className="mx-auto max-w-xl px-5 py-10">
        <h1 className="text-2xl font-bold">{t('requestDone')}</h1>
        <p className="mt-2 text-sm leading-relaxed text-neutral-700">
          아래 비공개 확인 링크에서 처리 상태와 운영자 답변을 볼 수 있어요. 이 링크를 잃어버리면
          다시 발급할 수 없으니 저장해 두세요. 다른 사람에게 공유하지 마세요.
        </p>
        {photoWarning && (
          <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{photoWarning}</p>
        )}
        <a
          href={doneUrl}
          className="mt-5 block rounded-lg bg-neutral-900 p-3 text-center font-semibold text-white"
        >
          내 요청 상태 확인하기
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
          value={type}
          onChange={(e) => setType(e.target.value as RequestType)}
          className="w-full rounded-lg border p-3"
        >
          {REQUEST_TYPES.map((t) => (
            <option key={t}>{t}</option>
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
          {locale === 'ko' ? `사진 첨부 (선택, 최대 ${MAX_PHOTOS}장, 장당 5MB, JPEG/PNG/WebP, 위치정보는 자동 제거)` : `Attach photos (optional, up to ${MAX_PHOTOS}, 5MB each, JPEG/PNG/WebP; location data is removed)`}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, MAX_PHOTOS))}
            className="mt-2 w-full rounded-lg border p-3"
          />
        </label>
        <p className="text-xs text-neutral-500">
          신분증·얼굴·개인 물품이 사진에 불필요하게 들어가지 않게 해 주세요.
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
  const token = window.location.hash.replace(/^#/, '')
  const [status, setStatus] = useState<GuestRequestStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    if (!isTokenFormat(token)) {
      setLoading(false)
      setError('확인 링크가 올바르지 않아요. 접수할 때 받은 링크 전체를 열어 주세요.')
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
          setError('요청을 찾을 수 없어요. 링크가 만료됐거나 폐기됐을 수 있습니다.')
        } else {
          setStatus(result)
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(errorMessage(e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [slug, token])

  if (loading) {
    return (
      <main className="mx-auto max-w-xl px-5 py-10">
        <p className="text-sm text-neutral-600">요청 상태를 불러오는 중…</p>
      </main>
    )
  }

  if (error || !status) {
    return (
      <main className="mx-auto max-w-xl px-5 py-10">
        <h1 className="text-xl font-bold">요청을 확인할 수 없어요</h1>
        <p className="mt-2 text-sm text-neutral-600">{error}</p>
        <a
          href={guideUrl(window.location.origin, slug)}
          className="mt-4 inline-block rounded-lg border px-4 py-2 font-semibold"
        >
          안내로 돌아가기
        </a>
        <EmergencyNotice />
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-xl px-5 py-8">
      <a href={guideUrl(window.location.origin, slug)} className="text-sm underline">
        ← {status.propertyName} 안내로 돌아가기
      </a>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold">내 요청</h1>
        <span className="rounded-full bg-neutral-900 px-3 py-1 text-sm font-semibold text-white">
          {STATUS_LABELS[status.status]}
        </span>
        <span className="rounded-full bg-neutral-100 px-3 py-1 text-sm">{status.type}</span>
      </div>
      <p className="mt-3 rounded-xl border p-4 whitespace-pre-wrap break-words">{status.body}</p>
      <p className="mt-2 text-sm text-neutral-600">
        접수 {formatDateTime(status.createdAt)}
        {status.attachmentCount > 0 && ` · 사진 ${status.attachmentCount}장`}
      </p>

      <section className="mt-6">
        <h2 className="font-bold">처리 기록</h2>
        <ul className="mt-3 space-y-2">
          {status.events.map((event, index) => (
            <li key={index} className="rounded-xl border p-3">
              <p className="text-sm font-semibold">
                {event.actorType === 'operator' ? '운영자' : '접수'} ·{' '}
                {STATUS_LABELS[event.status]}
              </p>
              {event.message && (
                <p className="mt-1 text-sm whitespace-pre-wrap break-words">{event.message}</p>
              )}
              <p className="mt-1 text-xs text-neutral-500">
                {formatDateTime(event.createdAt)}
              </p>
            </li>
          ))}
        </ul>
      </section>
      <button
        onClick={() => window.location.reload()}
        className="mt-5 rounded-lg border px-4 py-2 font-semibold"
      >
        상태 새로고침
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
