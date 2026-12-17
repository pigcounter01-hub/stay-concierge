import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  fetchMyRequests,
  fetchRequestEvents,
  fetchRequestPhotos,
  updateGuestRequest,
  type RequestPhoto,
} from '../lib/api'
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
      setRequests(await fetchMyRequests(propertyIds))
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

  async function handleUpdate(status: RequestStatus) {
    if (!selected || busy) return
    setBusy(true)
    setMessage('')
    try {
      if (demo) {
        updateDemoRequest(selected.id, status, reply.trim())
      } else {
        await updateGuestRequest({
          requestId: selected.id,
          status,
          message: reply.trim(),
        })
      }
      setReply('')
      await reload()
      await openDetail({ ...selected, status })
      setMessage(`요청을 ${STATUS_LABELS[status]} 상태로 바꿨어요.`)
    } catch (e) {
      setMessage(`상태를 바꾸지 못했어요: ${errorMessage(e)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-6 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">현황판 · 도움 요청</h2>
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

      {message && <p className="mt-3 rounded-lg bg-neutral-100 p-3 text-sm">{message}</p>}
      {loading && <p className="mt-3 text-sm text-neutral-600">요청을 불러오는 중…</p>}

      <ul className="mt-4 space-y-2">
        {requests.length === 0 && !loading && (
          <li className="rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600">
            아직 접수된 요청이 없어요.
          </li>
        )}
        {requests.map((request) => (
          <li key={request.id}>
            <button
              onClick={() => void openDetail(request)}
              className={`w-full rounded-xl border p-3 text-left ${
                request.id === selectedId ? 'border-neutral-900' : ''
              }`}
            >
              <span className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                    request.status === 'completed'
                      ? 'bg-neutral-100 text-neutral-600'
                      : 'bg-red-50 text-red-800'
                  }`}
                >
                  {STATUS_LABELS[request.status]}
                </span>
                <span className="text-xs font-semibold text-neutral-500">
                  {propertyName(request.propertyId)} · {request.type}
                </span>
                <span className="text-xs text-neutral-500">
                  {new Date(request.createdAt).toLocaleString('ko-KR')}
                </span>
              </span>
              <span className="mt-1 line-clamp-2 block break-words">{request.body}</span>
            </button>
          </li>
        ))}
      </ul>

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
                  {new Date(event.createdAt).toLocaleString('ko-KR')}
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
                    {STATUS_LABELS[status]}으로 변경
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
