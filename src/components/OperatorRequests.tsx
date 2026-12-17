import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  fetchMyRequests,
  fetchNotificationLogs,
  fetchRequestEvents,
  fetchRequestPhotos,
  retryNotification,
  updateGuestRequest,
  type RequestPhoto,
} from '../lib/api'
import {
  NOTIFICATION_STATUS_LABELS,
  canRetryNotification,
  dedupeNotifications,
  notificationErrorLabel,
  type NotificationLog,
} from '../lib/notifications'
import { loadDemoRequests, updateDemoRequest, type DemoRequest } from '../lib/demoRequests'
import type { Property } from '../lib/properties'
import {
  STATUS_LABELS,
  nextStatuses,
  unprocessedCounts,
  type GuestRequest,
  type RequestEvent,
  type RequestStatus,
} from '../lib/requests'
import { formatDateTime } from '../lib/format'
import { checkAndMarkCooldown } from '../lib/rateLimit'
import { boardSummary } from '../lib/boardFeatures'

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : '알 수 없는 오류가 발생했어요.'
}

export default function OperatorRequests({
  properties,
  demo,
}: {
  properties: Property[]
  demo: boolean
}) {
  const [requests, setRequests] = useState<GuestRequest[]>([])
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [events, setEvents] = useState<RequestEvent[]>([])
  const [photos, setPhotos] = useState<RequestPhoto[]>([])
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [notifications, setNotifications] = useState<NotificationLog[]>([])

  const propertyIds = useMemo(() => properties.map((p) => p.id), [properties])
  const propertyName = useCallback(
    (id: string) => properties.find((p) => p.id === id)?.name ?? '숙소',
    [properties],
  )
  const counts = useMemo(() => unprocessedCounts(requests), [requests])
  const selected = requests.find((r) => r.id === selectedId) ?? null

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
      setMessage(`요청을 불러오지 못했어요: ${errorMessage(e)}`)
    } finally {
      setLoading(false)
    }
  }, [demo, propertyIds])

  useEffect(() => {
    void reload()
  }, [reload])

  async function openDetail(request: GuestRequest) {
    setSelectedId(request.id)
    setReply('')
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
      setMessage(`요청 상세를 불러오지 못했어요: ${errorMessage(e)}`)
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
      if (target.id === selectedId) setReply('')
      await reload()
      if (target.id === selectedId) await openDetail({ ...target, status })
      setMessage(
        status === 'completed'
          ? '도움 요청을 완료 처리했어요.'
          : `요청을 ${STATUS_LABELS[status]} 상태로 바꿨어요.`,
      )
    } catch (e) {
      setMessage(`상태를 바꾸지 못했어요: ${errorMessage(e)}`)
    } finally {
      setBusy(false)
    }
  }

  async function handleRetry(notificationId: string) {
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      const cooldown = checkAndMarkCooldown(`retry:${notificationId}`, 30_000)
      if (cooldown > 0) {
        setMessage(`재발송은 30초에 한 번만 할 수 있어요. ${Math.ceil(cooldown / 1000)}초 뒤 다시 시도해 주세요.`)
        return
      }
      await retryNotification(notificationId)
      setMessage('알림을 재발송 대기로 바꿨어요. 발송 작업이 돌면 다시 보냅니다.')
      await reload()
    } catch (e) {
      setMessage(`재발송하지 못했어요: ${errorMessage(e)}`)
    } finally {
      setBusy(false)
    }
  }

  const failedCount = notifications.filter((n) => n.status === 'failed').length
  const unprocessedTotal = requests.filter((r) => r.status !== 'completed').length

  return (
    <section className="mt-6 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold break-words">현황판 · 도움 요청 게시판</h2>
        <button
          onClick={() => void reload()}
          className="rounded-lg border px-3 py-1.5 text-sm"
        >
          새로고침
        </button>
      </div>

      <div className="mt-3 flex flex-wrap gap-2 text-sm">
        {properties.map((p) => (
          <span key={p.id} className="rounded-full bg-neutral-100 px-3 py-1">
            {p.name} 미처리 {counts.get(p.id) ?? 0}건
          </span>
        ))}
        {properties.length === 0 && (
          <span className="text-neutral-600">숙소를 등록하면 요청 현황이 보여요.</span>
        )}
      </div>

      {(unprocessedTotal > 0 || failedCount > 0) && (
        <div className="mt-3 flex flex-wrap gap-2 text-sm font-semibold">
          {unprocessedTotal > 0 && (
            <span className="rounded-full bg-red-600 px-3 py-1 text-white">
              미처리 요청 {unprocessedTotal}건
            </span>
          )}
          {failedCount > 0 && (
            <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-900">
              알림 발송 실패 {failedCount}건
            </span>
          )}
        </div>
      )}

      {message && <p className="mt-3 rounded-lg bg-neutral-100 p-3 text-sm">{message}</p>}
      {loading && <p className="mt-3 text-sm text-neutral-600">요청을 불러오는 중…</p>}

      <div className="mt-4 overflow-hidden rounded-xl border">
        <div
          aria-hidden="true"
          className="hidden grid-cols-[7rem_1fr_9rem] gap-2 border-b bg-neutral-50 px-3 py-2 text-xs font-semibold text-neutral-500 sm:grid"
        >
          <span>상태</span>
          <span>제목 · 숙소</span>
          <span>접수일</span>
        </div>
        {requests.length === 0 && !loading && (
          <p className="p-6 text-center text-sm text-neutral-600 break-words">
            아직 접수된 요청이 없어요.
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
                aria-label={`${request.type} 요청 상세 보기`}
                className="grid min-h-11 min-w-0 flex-1 grid-cols-1 gap-1 text-left sm:grid-cols-[7rem_1fr_9rem] sm:items-center sm:gap-2"
              >
                <span
                  className={`w-fit rounded-full px-2 py-0.5 text-xs font-semibold ${
                    request.status === 'completed'
                      ? 'bg-neutral-100 text-neutral-600'
                      : 'bg-red-50 text-red-800'
                  }`}
                >
                  {STATUS_LABELS[request.status]}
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
                          ` · 이메일 알림 ${NOTIFICATION_STATUS_LABELS[n.status]}`,
                      )
                      .join('')}
                  </span>
                </span>
                <span className="text-xs text-neutral-500 break-words">
                  {formatDateTime(request.createdAt)}
                </span>
              </button>
              {request.status !== 'completed' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleUpdate('completed', request, '')}
                  aria-label={`${request.type} 요청 완료 처리`}
                  className="min-h-11 shrink-0 self-center rounded-lg bg-neutral-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  완료
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>

      {selected && (
        <div className="mt-4 rounded-xl border p-4">
          <h3 className="font-bold break-words">
            {propertyName(selected.propertyId)} · {selected.type} ·{' '}
            {STATUS_LABELS[selected.status]}
          </h3>
          <p className="mt-2 whitespace-pre-wrap break-words">{selected.body}</p>

          {photos.length > 0 && (
            <div className="mt-3 grid grid-cols-3 gap-2">
              {photos.map((photo) => (
                <a key={photo.id} href={photo.signedUrl} target="_blank" rel="noreferrer">
                  <img
                    src={photo.signedUrl}
                    alt={photo.fileName || '요청 사진'}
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
                  이메일 알림 {NOTIFICATION_STATUS_LABELS[n.status]}
                </span>
                {n.attempts > 0 && <span> · 시도 {n.attempts}회</span>}
                {n.status === 'failed' && (
                  <span className="mt-1 block break-words text-amber-900">
                    {notificationErrorLabel(n.errorMessage)}
                  </span>
                )}
                {canRetryNotification(n) && !demo && (
                  <button
                    onClick={() => void handleRetry(n.id)}
                    disabled={busy}
                    className="mt-2 rounded-lg border px-3 py-1.5 font-semibold disabled:opacity-50"
                  >
                    알림 재발송
                  </button>
                )}
              </div>
            ))}

          <ul className="mt-4 space-y-2">
            {events.map((event, index) => (
              <li key={index} className="rounded-lg bg-neutral-50 p-3 text-sm">
                <span className="font-semibold">
                  {event.actorType === 'operator' ? '운영자' : '접수'} ·{' '}
                  {STATUS_LABELS[event.status]}
                </span>
                {event.message && (
                  <span className="mt-1 block whitespace-pre-wrap break-words">
                    {event.message}
                  </span>
                )}
                <span className="mt-1 block text-xs text-neutral-500">
                  {formatDateTime(event.createdAt)}
                </span>
              </li>
            ))}
          </ul>

          {selected.status !== 'completed' ? (
            <>
              <textarea
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                placeholder="이용자에게 남길 답변 (선택, 확인 링크에서 보여요)"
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
                      ? '완료'
                      : `${STATUS_LABELS[status]}으로 변경`}
                  </button>
                ))}
                <button
                  onClick={() => void handleUpdate(selected.status)}
                  disabled={busy || !reply.trim()}
                  className="rounded-lg border px-4 py-2 font-semibold disabled:opacity-50"
                >
                  답변만 남기기
                </button>
              </div>
            </>
          ) : (
            <p className="mt-4 text-sm text-neutral-600">완료된 요청이에요.</p>
          )}
        </div>
      )}
    </section>
  )
}
