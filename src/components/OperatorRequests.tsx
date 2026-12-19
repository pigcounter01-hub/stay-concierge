import { friendlyErrorMessage } from '../lib/friendlyError'
import Toast from './Toast'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  fetchMyRequests,
  fetchNotificationLogs,
  fetchRequestEvents,
  fetchRequestPhotos,
  reissueRequestToken,
  retryNotification,
  updateGuestRequest,
  type RequestPhoto,
} from '../lib/api'
import {
  canRetryNotification,
  dedupeNotifications,
  type NotificationLog,
} from '../lib/notifications'
import { loadDemoRequests, updateDemoRequest, type DemoRequest } from '../lib/demoRequests'
import type { Property } from '../lib/properties'
import {
  nextStatuses,
  unprocessedCounts,
  type GuestRequest,
  type RequestEvent,
  type RequestStatus,
} from '../lib/requests'
import { formatDateTime } from '../lib/format'
import { checkAndMarkCooldown } from '../lib/rateLimit'
import { boardSummary } from '../lib/boardFeatures'
import { useI18n } from '../lib/i18n'
import { messageText } from '../lib/messageText'
import { clearDraft, loadDraft, saveDraft } from '../lib/edgeCases'
import { requestStatusUrl } from '../lib/requests'

const errorMessage = friendlyErrorMessage


export default function OperatorRequests({
  properties,
  demo,
}: {
  properties: Property[]
  demo: boolean
}) {
  const { locale, t } = useI18n()
  const [requests, setRequests] = useState<GuestRequest[]>([])
  const [loading, setLoading] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [message, setMessage] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [events, setEvents] = useState<RequestEvent[]>([])
  const [photos, setPhotos] = useState<RequestPhoto[]>([])
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [notifications, setNotifications] = useState<NotificationLog[]>([])
  const [reissuedUrl, setReissuedUrl] = useState('')
  const [replyRestored, setReplyRestored] = useState(false)

  const propertyIds = useMemo(() => properties.map((p) => p.id), [properties])
  const propertyName = useCallback(
    (id: string) =>
      properties.find((p) => p.id === id)?.name ?? t('oprPropertyFallback'),
    [properties, t],
  )
  const counts = useMemo(() => unprocessedCounts(requests), [requests])
  const selected = requests.find((r) => r.id === selectedId) ?? null

  const notificationErrorText = (notificationError: string | null): string => {
    if (!notificationError) return ''
    if (notificationError.startsWith('email_not_configured')) {
      return t('oprNotificationErrorNotConfigured')
    }
    if (notificationError.startsWith('no_recipient')) {
      return t('oprNotificationErrorNoRecipient')
    }
    return notificationError
  }

  const reload = useCallback(async () => {
    if (demo) {
      setRequests(
        loadDemoRequests().filter((r) => propertyIds.includes(r.propertyId)),
      )
      return
    }
    if (propertyIds.length === 0) {
      setRequests([])
      return
    }
    setLoading(true)
    setLoadFailed(false)
    try {
      const rows = await fetchMyRequests(propertyIds)
      setRequests(rows)
      try {
        setNotifications(
          dedupeNotifications(await fetchNotificationLogs(rows.map((r) => r.id))),
        )
      } catch {
        // 4주차 마이그레이션 적용 전이면 알림 기록이 없을 수 있다.
        setNotifications([])
      }
    } catch (e) {
      setLoadFailed(true)
      setMessage(t('oprLoadFailed', { message: errorMessage(e, locale) }))
    } finally {
      setLoading(false)
    }
    // labels는 locale에 따라 바뀌지만 재조회할 필요는 없다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, propertyIds, t])

  useEffect(() => {
    void reload()
  }, [reload])

  useEffect(() => {
    if (!selectedId) return
    if (reply.trim()) {
      saveDraft(`operator-reply:${selectedId}`, reply)
    } else {
      clearDraft(`operator-reply:${selectedId}`)
    }
  }, [selectedId, reply])

  async function openDetail(request: GuestRequest) {
    setSelectedId(request.id)
    // 작성 중이던 답변 초안 복원 (세션 만료·새로고침 대비)
    const draft = loadDraft<string>(`operator-reply:${request.id}`)
    setReply(draft ?? '')
    setReplyRestored(Boolean(draft))
    setReissuedUrl('')
    setEvents([])
    setPhotos([])
    try {
      if (demo) {
        const demoRequest = loadDemoRequests().find((r) => r.id === request.id) as
          | DemoRequest
          | undefined
        setEvents(demoRequest?.events ?? [])
      } else {
        const [eventRows, photoRows] = await Promise.all([
          fetchRequestEvents(request.id),
          fetchRequestPhotos(request.id),
        ])
        setEvents(eventRows)
        setPhotos(photoRows)
      }
    } catch (e) {
      setMessage(t('oprDetailLoadFailed', { message: errorMessage(e, locale) }))
    }
  }

  async function handleUpdate(
    status: RequestStatus,
    target: GuestRequest | null = selected,
    replyText: string = reply.trim(),
  ) {
    if (!target || busy) return
    setBusy(true)
    setMessage('')
    setLoadFailed(false)
    try {
      if (demo) {
        updateDemoRequest(target.id, status, replyText)
      } else {
        await updateGuestRequest({
          requestId: target.id,
          status,
          message: replyText,
        })
      }
      clearDraft(`operator-reply:${target.id}`)
      if (target.id === selectedId) {
        setReply('')
        setReplyRestored(false)
      }
      await reload()
      if (target.id === selectedId) await openDetail({ ...target, status })
      setMessage(
        status === 'completed'
          ? t('oprCompletedDone')
          : t('oprStatusChanged', { status: messageText(locale, `oprStatus${status}`) }),
      )
    } catch (e) {
      setMessage(t('oprStatusChangeFailed', { message: errorMessage(e, locale) }))
    } finally {
      setBusy(false)
    }
  }

  async function handleRetry(notificationId: string) {
    if (busy) return
    setBusy(true)
    setMessage('')
    setLoadFailed(false)
    try {
      const cooldown = checkAndMarkCooldown(`retry:${notificationId}`, 30_000)
      if (cooldown > 0) {
        setMessage(t('oprRetryCooldown', { seconds: Math.ceil(cooldown / 1000) }))
        return
      }
      await retryNotification(notificationId)
      setMessage(t('oprRetryQueued'))
      await reload()
    } catch (e) {
      setMessage(t('oprRetryFailed', { message: errorMessage(e, locale) }))
    } finally {
      setBusy(false)
    }
  }

  async function handleReissue() {
    if (!selected || busy || demo) return
    if (!window.confirm(t('edgeReissueConfirm'))) return
    const property = properties.find((p) => p.id === selected.propertyId)
    setBusy(true)
    setMessage('')
    setLoadFailed(false)
    try {
      const token = await reissueRequestToken(selected.id)
      setReissuedUrl(
        property
          ? requestStatusUrl(window.location.origin, property.publicSlug, token)
          : token,
      )
      setMessage(t('edgeReissueDone'))
    } catch (e) {
      setMessage(t('edgeReissueFailed', { message: errorMessage(e, locale) }))
    } finally {
      setBusy(false)
    }
  }

  async function copyReissuedUrl() {
    try {
      await navigator.clipboard.writeText(reissuedUrl)
      setMessage(t('copied'))
    } catch {
      setMessage(t('copyFailed'))
    }
  }

  const failedCount = notifications.filter((n) => n.status === 'failed').length
  const unprocessedTotal = requests.filter((r) => r.status !== 'completed').length

  return (
    <section className="mt-6 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-extrabold tracking-tight text-neutral-950 break-words">{t('oprTitle')}</h2>
        <button
          onClick={() => void reload()}
          className="rounded-lg border px-3 py-1.5 text-sm"
        >
          {t('oprRefresh')}
        </button>
      </div>

      <div className="mt-3 flex flex-wrap gap-2 text-sm">
        {properties.map((p) => (
          <span key={p.id} className="rounded-full bg-neutral-100 px-3 py-1">
            {t('oprUnprocessedForProperty', { name: p.name, count: counts.get(p.id) ?? 0 })}
          </span>
        ))}
        {properties.length === 0 && (
          <span className="text-neutral-600">{t('oprNoProperties')}</span>
        )}
      </div>

      {(unprocessedTotal > 0 || failedCount > 0) && (
        <div className="mt-3 flex flex-wrap gap-2 text-sm font-semibold">
          {unprocessedTotal > 0 && (
            <span className="rounded-full bg-red-600 px-3 py-1 text-white">
              {t('oprUnprocessedTotal', { count: unprocessedTotal })}
            </span>
          )}
          {failedCount > 0 && (
            <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-900">
              {t('oprNotificationFailed', { count: failedCount })}
            </span>
          )}
        </div>
      )}

      {/* 위쪽에만 뜨면 아래 목록에서 누른 결과를 못 봐 하단 토스트로 보여준다 */}
      <Toast message={message} onClose={() => setMessage('')}>
        {loadFailed ? (
          <button
            type="button"
            onClick={() => void reload()}
            className="mt-2 min-h-11 rounded-lg border border-white/40 px-3.5 py-2 font-semibold"
          >
            {t('retry')}
          </button>
        ) : undefined}
      </Toast>
      {loading && <p className="mt-3 text-sm text-neutral-600">{t('oprLoading')}</p>}

      <div className="mt-4 overflow-hidden rounded-xl border">
        <div
          aria-hidden="true"
          className="hidden grid-cols-[7rem_1fr_9rem] gap-2 border-b bg-neutral-50 px-3 py-2 text-xs font-semibold text-neutral-500 sm:grid"
        >
          <span>{t('oprColStatus')}</span>
          <span>{t('oprColTitleProperty')}</span>
          <span>{t('oprColReceived')}</span>
        </div>
        {requests.length === 0 && !loading && (
          <p className="p-6 text-center text-sm text-neutral-600 break-words">
            {properties.length === 0 ? t('oprNoProperties') : t('oprEmpty')}
          </p>
        )}
        <ul className="divide-y">
          {requests.map((request) => (
            <li
              key={request.id}
              className={`flex items-stretch gap-2 px-3 py-2 ${
                request.id === selectedId
                  ? 'bg-neutral-50 outline outline-1 outline-neutral-900'
                  : request.status !== 'completed'
                    ? 'bg-red-50/40'
                    : ''
              }`}
            >
              <button
                onClick={() => void openDetail(request)}
                aria-label={t('oprViewDetailAria', { type: request.type })}
                className="grid min-h-11 min-w-0 flex-1 grid-cols-1 gap-1 text-left sm:grid-cols-[7rem_1fr_9rem] sm:items-center sm:gap-2"
              >
                <span
                  className={`w-fit rounded-full px-2 py-0.5 text-xs font-semibold ${
                    request.status === 'completed'
                      ? 'bg-neutral-100 text-neutral-600'
                      : 'bg-red-50 text-red-800'
                  }`}
                >
                  {messageText(locale, `oprStatus${request.status}`)}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold break-words">
                    {boardSummary(request.body) || request.type}
                  </span>
                  <span className="block text-xs text-neutral-500 break-words">
                    {propertyName(request.propertyId)} · {request.type}
                    {notifications
                      .filter((n) => n.requestId === request.id)
                      .map(
                        (n) =>
                          ` · ${t('oprEmailNotification', { status: messageText(locale, `oprNotificationStatus${n.status}`) })}`,
                      )
                      .join('')}
                  </span>
                </span>
                <span className="text-xs text-neutral-500 break-words">
                  {formatDateTime(request.createdAt, locale)}
                </span>
              </button>
              {request.status !== 'completed' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleUpdate('completed', request, '')}
                  aria-label={t('oprCompleteAria', { type: request.type })}
                  className="min-h-11 shrink-0 self-center rounded-lg bg-neutral-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {t('oprComplete')}
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>

      {selected && (
        <div className="mt-4 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
          <h3 className="font-bold break-words">
            {propertyName(selected.propertyId)} · {selected.type} ·{' '}
            {messageText(locale, `oprStatus${selected.status}`)}
          </h3>
          <p className="mt-2 whitespace-pre-wrap break-words">{selected.body}</p>

          {!demo && (
            <div className="mt-3 rounded-lg bg-neutral-50 p-3">
              <p className="text-sm break-words text-neutral-600">
                {t('edgeReissueHint')}
              </p>
              <button
                type="button"
                onClick={() => void handleReissue()}
                disabled={busy}
                className="mt-2 min-h-11 rounded-lg border px-4 py-2 font-semibold disabled:opacity-50"
              >
                {t('edgeReissueLink')}
              </button>
              {reissuedUrl && (
                <div className="mt-3">
                  <p className="text-sm font-semibold">{t('edgeNewLinkLabel')}</p>
                  <p className="mt-1 text-sm break-all text-neutral-700">
                    {reissuedUrl}
                  </p>
                  <button
                    type="button"
                    onClick={() => void copyReissuedUrl()}
                    className="mt-2 min-h-11 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white"
                  >
                    {t('edgeCopyNewLink')}
                  </button>
                </div>
              )}
            </div>
          )}

          {photos.length > 0 && (
            <div className="mt-3 grid grid-cols-3 gap-2">
              {photos.map((photo) => (
                <a key={photo.id} href={photo.signedUrl} target="_blank" rel="noreferrer">
                  <img
                    src={photo.signedUrl}
                    alt={t('oprRequestPhotoAlt')}
                    loading="lazy"
                    decoding="async"
                    className="aspect-square w-full rounded-lg border object-cover"
                  />
                </a>
              ))}
            </div>
          )}

          {notifications
            .filter((n) => n.requestId === selected.id)
            .map((n) => (
              <div key={n.id} className="mt-3 rounded-lg bg-neutral-50 p-3 text-sm">
                <span className="font-semibold">
                  {t('oprEmailNotification', { status: messageText(locale, `oprNotificationStatus${n.status}`) })}
                </span>
                {n.attempts > 0 && <span> · {t('oprAttempts', { count: n.attempts })}</span>}
                {n.status === 'failed' && (
                  <span className="mt-1 block break-words text-amber-900">
                    {notificationErrorText(n.errorMessage)}
                  </span>
                )}
                {canRetryNotification(n) && !demo && (
                  <button
                    onClick={() => void handleRetry(n.id)}
                    disabled={busy}
                    className="mt-2 rounded-lg border px-3 py-1.5 font-semibold disabled:opacity-50"
                  >
                    {t('oprResendNotification')}
                  </button>
                )}
              </div>
            ))}

          <ul className="mt-4 space-y-2">
            {events.map((event, index) => (
              <li key={index} className="rounded-lg bg-neutral-50 p-3 text-sm">
                <span className="font-semibold">
                  {event.actorType === 'operator'
                    ? t('oprOperatorActor')
                    : t('oprReceivedActor')}{' '}
                  · {messageText(locale, `oprStatus${event.status}`)}
                </span>
                {event.message && (
                  <span className="mt-1 block whitespace-pre-wrap break-words">
                    {event.message}
                  </span>
                )}
                <span className="mt-1 block text-xs text-neutral-500">
                  {formatDateTime(event.createdAt, locale)}
                </span>
              </li>
            ))}
          </ul>

          {selected.status !== 'completed' ? (
            <>
              {replyRestored && reply && (
                <p role="status" className="mt-4 rounded-lg bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-900">
                  {t('edgeDraftRestored')}
                </p>
              )}
              <textarea
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                placeholder={t('oprReplyPlaceholder')}
                aria-label={t('oprReplyPlaceholder')}
                rows={3}
                maxLength={1000}
                className="mt-4 w-full rounded-lg border p-3"
              />
              <div className="mt-2 flex flex-wrap gap-2">
                {nextStatuses(selected.status).map((status) => (
                  <button
                    key={status}
                    onClick={() => void handleUpdate(status)}
                    disabled={busy}
                    className="rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50"
                  >
                    {status === 'completed'
                      ? t('oprComplete')
                      : t('oprChangeTo', { status: messageText(locale, `oprStatus${status}`) })}
                  </button>
                ))}
                <button
                  onClick={() => void handleUpdate(selected.status)}
                  disabled={busy || !reply.trim()}
                  className="rounded-lg border px-4 py-2 font-semibold disabled:opacity-50"
                >
                  {t('oprReplyOnly')}
                </button>
              </div>
            </>
          ) : (
            <p className="mt-4 text-sm text-neutral-600">{t('oprCompletedRequest')}</p>
          )}
        </div>
      )}
    </section>
  )
}
