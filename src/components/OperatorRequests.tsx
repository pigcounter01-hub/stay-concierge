import { friendlyErrorMessage } from '../lib/friendlyError'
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
  canRetryNotification,
  dedupeNotifications,
  type NotificationLog,
  type NotificationStatus,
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
import { useI18n, type Locale } from '../lib/i18n'

const errorMessage = friendlyErrorMessage

const LABELS: Record<
  Locale,
  {
    propertyFallback: string
    loadFailed: (message: string) => string
    detailLoadFailed: (message: string) => string
    completedDone: string
    statusChanged: (status: string) => string
    statusChangeFailed: (message: string) => string
    retryCooldown: (seconds: number) => string
    retryQueued: string
    retryFailed: (message: string) => string
    title: string
    refresh: string
    unprocessedForProperty: (name: string, count: number) => string
    noProperties: string
    unprocessedTotal: (count: number) => string
    notificationFailed: (count: number) => string
    loading: string
    colStatus: string
    colTitleProperty: string
    colReceived: string
    empty: string
    viewDetailAria: (type: string) => string
    emailNotification: (status: string) => string
    complete: string
    completeAria: (type: string) => string
    requestPhotoAlt: string
    attempts: (count: number) => string
    resendNotification: string
    operatorActor: string
    receivedActor: string
    replyPlaceholder: string
    changeTo: (status: string) => string
    replyOnly: string
    completedRequest: string
    status: Record<RequestStatus, string>
    notificationStatus: Record<NotificationStatus, string>
    notificationErrorNotConfigured: string
    notificationErrorNoRecipient: string
  }
> = {
  ko: {
    propertyFallback: '숙소',
    loadFailed: (message) => `요청을 불러오지 못했어요: ${message}`,
    detailLoadFailed: (message) => `요청 상세를 불러오지 못했어요: ${message}`,
    completedDone: '도움 요청을 완료 처리했어요.',
    statusChanged: (status) => `요청을 ${status} 상태로 바꿨어요.`,
    statusChangeFailed: (message) => `상태를 바꾸지 못했어요: ${message}`,
    retryCooldown: (seconds) =>
      `재발송은 30초에 한 번만 할 수 있어요. ${seconds}초 뒤 다시 시도해 주세요.`,
    retryQueued: '알림을 재발송 대기로 바꿨어요. 발송 작업이 돌면 다시 보냅니다.',
    retryFailed: (message) => `재발송하지 못했어요: ${message}`,
    title: '현황판 · 도움 요청 게시판',
    refresh: '새로고침',
    unprocessedForProperty: (name, count) => `${name} 미처리 ${count}건`,
    noProperties: '숙소를 등록하면 요청 현황이 보여요.',
    unprocessedTotal: (count) => `미처리 요청 ${count}건`,
    notificationFailed: (count) => `알림 발송 실패 ${count}건`,
    loading: '요청을 불러오는 중…',
    colStatus: '상태',
    colTitleProperty: '제목 · 숙소',
    colReceived: '접수일',
    empty: '아직 접수된 요청이 없어요.',
    viewDetailAria: (type) => `${type} 요청 상세 보기`,
    emailNotification: (status) => `이메일 알림 ${status}`,
    complete: '완료',
    completeAria: (type) => `${type} 요청 완료 처리`,
    requestPhotoAlt: '요청 사진',
    attempts: (count) => `시도 ${count}회`,
    resendNotification: '알림 재발송',
    operatorActor: '운영자',
    receivedActor: '접수',
    replyPlaceholder: '이용자에게 남길 답변 (선택, 확인 링크에서 보여요)',
    changeTo: (status) => `${status}으로 변경`,
    replyOnly: '답변만 남기기',
    completedRequest: '완료된 요청이에요.',
    status: {
      received: '접수',
      in_progress: '처리 중',
      completed: '완료',
    },
    notificationStatus: {
      pending: '발송 대기',
      sending: '발송 중',
      sent: '발송 완료',
      failed: '발송 실패',
    },
    notificationErrorNotConfigured:
      '이메일 발송 설정이 아직 안 됐어요. 설정 후 재발송해 주세요.',
    notificationErrorNoRecipient: '알림 이메일이 설정되지 않았거나 꺼져 있어요.',
  },
  en: {
    propertyFallback: 'Property',
    loadFailed: (message) => `Could not load requests: ${message}`,
    detailLoadFailed: (message) => `Could not load request details: ${message}`,
    completedDone: 'Marked the help request as completed.',
    statusChanged: (status) => `Changed the request status to ${status}.`,
    statusChangeFailed: (message) => `Could not change the status: ${message}`,
    retryCooldown: (seconds) =>
      `You can resend only once every 30 seconds. Please try again in ${seconds} seconds.`,
    retryQueued: 'Queued the notification for resending. It will be sent again when the sending job runs.',
    retryFailed: (message) => `Could not resend: ${message}`,
    title: 'Dashboard · Help request board',
    refresh: 'Refresh',
    unprocessedForProperty: (name, count) => `${name}: ${count} unprocessed`,
    noProperties: 'Register a property to see request status here.',
    unprocessedTotal: (count) => `${count} unprocessed requests`,
    notificationFailed: (count) => `${count} failed notifications`,
    loading: 'Loading requests…',
    colStatus: 'Status',
    colTitleProperty: 'Title · Property',
    colReceived: 'Received',
    empty: 'No requests have been received yet.',
    viewDetailAria: (type) => `View ${type} request details`,
    emailNotification: (status) => `Email notification ${status}`,
    complete: 'Complete',
    completeAria: (type) => `Mark ${type} request as completed`,
    requestPhotoAlt: 'Request photo',
    attempts: (count) => `${count} attempts`,
    resendNotification: 'Resend notification',
    operatorActor: 'Host',
    receivedActor: 'Received',
    replyPlaceholder: 'Reply to the guest (optional, shown on their confirmation link)',
    changeTo: (status) => `Change to ${status}`,
    replyOnly: 'Leave reply only',
    completedRequest: 'This request is completed.',
    status: {
      received: 'Received',
      in_progress: 'In progress',
      completed: 'Completed',
    },
    notificationStatus: {
      pending: 'Pending',
      sending: 'Sending',
      sent: 'Sent',
      failed: 'Failed',
    },
    notificationErrorNotConfigured:
      'Email sending is not set up yet. Please set it up and resend.',
    notificationErrorNoRecipient: 'The notification email is not set up or is turned off.',
  },
  ja: {
    propertyFallback: '宿泊施設',
    loadFailed: (message) => `リクエストを読み込めませんでした: ${message}`,
    detailLoadFailed: (message) => `リクエストの詳細を読み込めませんでした: ${message}`,
    completedDone: 'ヘルプリクエストを完了として処理しました。',
    statusChanged: (status) => `リクエストを${status}の状態に変更しました。`,
    statusChangeFailed: (message) => `状態を変更できませんでした: ${message}`,
    retryCooldown: (seconds) =>
      `再送信は30秒に1回だけできます。${seconds}秒後にもう一度お試しください。`,
    retryQueued: '通知を再送信待ちにしました。送信ジョブが実行されると再送されます。',
    retryFailed: (message) => `再送信できませんでした: ${message}`,
    title: 'ダッシュボード · ヘルプリクエスト掲示板',
    refresh: '更新',
    unprocessedForProperty: (name, count) => `${name} 未処理 ${count}件`,
    noProperties: '宿泊施設を登録するとリクエスト状況が表示されます。',
    unprocessedTotal: (count) => `未処理リクエスト ${count}件`,
    notificationFailed: (count) => `通知送信失敗 ${count}件`,
    loading: 'リクエストを読み込んでいます…',
    colStatus: '状態',
    colTitleProperty: 'タイトル · 宿泊施設',
    colReceived: '受付日',
    empty: 'まだ受付されたリクエストはありません。',
    viewDetailAria: (type) => `${type}リクエストの詳細を見る`,
    emailNotification: (status) => `メール通知 ${status}`,
    complete: '完了',
    completeAria: (type) => `${type}リクエストを完了として処理`,
    requestPhotoAlt: 'リクエスト写真',
    attempts: (count) => `試行 ${count}回`,
    resendNotification: '通知を再送信',
    operatorActor: 'ホスト',
    receivedActor: '受付',
    replyPlaceholder: 'ゲストへの返信（任意、確認リンクに表示されます）',
    changeTo: (status) => `${status}に変更`,
    replyOnly: '返信のみ残す',
    completedRequest: '完了したリクエストです。',
    status: {
      received: '受付',
      in_progress: '処理中',
      completed: '完了',
    },
    notificationStatus: {
      pending: '送信待ち',
      sending: '送信中',
      sent: '送信完了',
      failed: '送信失敗',
    },
    notificationErrorNotConfigured:
      'メール送信の設定がまだ完了していません。設定後に再送信してください。',
    notificationErrorNoRecipient: '通知メールが設定されていないか、オフになっています。',
  },
  zh: {
    propertyFallback: '房源',
    loadFailed: (message) => `无法加载请求：${message}`,
    detailLoadFailed: (message) => `无法加载请求详情：${message}`,
    completedDone: '已将帮助请求标记为完成。',
    statusChanged: (status) => `已将请求状态改为${status}。`,
    statusChangeFailed: (message) => `无法更改状态：${message}`,
    retryCooldown: (seconds) => `每30秒只能重新发送一次。请在${seconds}秒后重试。`,
    retryQueued: '已将通知设为待重新发送。发送任务运行时会再次发送。',
    retryFailed: (message) => `无法重新发送：${message}`,
    title: '概览 · 帮助请求列表',
    refresh: '刷新',
    unprocessedForProperty: (name, count) => `${name} 未处理 ${count}条`,
    noProperties: '添加房源后即可在此查看请求状态。',
    unprocessedTotal: (count) => `未处理请求 ${count}条`,
    notificationFailed: (count) => `通知发送失败 ${count}条`,
    loading: '正在加载请求…',
    colStatus: '状态',
    colTitleProperty: '标题 · 房源',
    colReceived: '受理日期',
    empty: '尚未收到任何请求。',
    viewDetailAria: (type) => `查看${type}请求详情`,
    emailNotification: (status) => `邮件通知 ${status}`,
    complete: '完成',
    completeAria: (type) => `将${type}请求标记为完成`,
    requestPhotoAlt: '请求照片',
    attempts: (count) => `尝试 ${count}次`,
    resendNotification: '重新发送通知',
    operatorActor: '房东',
    receivedActor: '已受理',
    replyPlaceholder: '回复住客（可选，将显示在确认链接中）',
    changeTo: (status) => `改为${status}`,
    replyOnly: '仅留下回复',
    completedRequest: '该请求已完成。',
    status: {
      received: '已受理',
      in_progress: '处理中',
      completed: '已完成',
    },
    notificationStatus: {
      pending: '等待发送',
      sending: '发送中',
      sent: '发送完成',
      failed: '发送失败',
    },
    notificationErrorNotConfigured: '尚未完成邮件发送设置。请设置后重新发送。',
    notificationErrorNoRecipient: '通知邮箱尚未设置或已关闭。',
  },
}

export default function OperatorRequests({
  properties,
  demo,
}: {
  properties: Property[]
  demo: boolean
}) {
  const { locale } = useI18n()
  const labels = LABELS[locale]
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
    (id: string) =>
      properties.find((p) => p.id === id)?.name ?? labels.propertyFallback,
    [properties, labels],
  )
  const counts = useMemo(() => unprocessedCounts(requests), [requests])
  const selected = requests.find((r) => r.id === selectedId) ?? null

  const notificationErrorText = (notificationError: string | null): string => {
    if (!notificationError) return ''
    if (notificationError.startsWith('email_not_configured')) {
      return labels.notificationErrorNotConfigured
    }
    if (notificationError.startsWith('no_recipient')) {
      return labels.notificationErrorNoRecipient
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
      setMessage(labels.loadFailed(errorMessage(e, locale)))
    } finally {
      setLoading(false)
    }
    // labels는 locale에 따라 바뀌지만 재조회할 필요는 없다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      setMessage(labels.detailLoadFailed(errorMessage(e, locale)))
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
          ? labels.completedDone
          : labels.statusChanged(labels.status[status]),
      )
    } catch (e) {
      setMessage(labels.statusChangeFailed(errorMessage(e, locale)))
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
        setMessage(labels.retryCooldown(Math.ceil(cooldown / 1000)))
        return
      }
      await retryNotification(notificationId)
      setMessage(labels.retryQueued)
      await reload()
    } catch (e) {
      setMessage(labels.retryFailed(errorMessage(e, locale)))
    } finally {
      setBusy(false)
    }
  }

  const failedCount = notifications.filter((n) => n.status === 'failed').length
  const unprocessedTotal = requests.filter((r) => r.status !== 'completed').length

  return (
    <section className="mt-6 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold break-words">{labels.title}</h2>
        <button
          onClick={() => void reload()}
          className="rounded-lg border px-3 py-1.5 text-sm"
        >
          {labels.refresh}
        </button>
      </div>

      <div className="mt-3 flex flex-wrap gap-2 text-sm">
        {properties.map((p) => (
          <span key={p.id} className="rounded-full bg-neutral-100 px-3 py-1">
            {labels.unprocessedForProperty(p.name, counts.get(p.id) ?? 0)}
          </span>
        ))}
        {properties.length === 0 && (
          <span className="text-neutral-600">{labels.noProperties}</span>
        )}
      </div>

      {(unprocessedTotal > 0 || failedCount > 0) && (
        <div className="mt-3 flex flex-wrap gap-2 text-sm font-semibold">
          {unprocessedTotal > 0 && (
            <span className="rounded-full bg-red-600 px-3 py-1 text-white">
              {labels.unprocessedTotal(unprocessedTotal)}
            </span>
          )}
          {failedCount > 0 && (
            <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-900">
              {labels.notificationFailed(failedCount)}
            </span>
          )}
        </div>
      )}

      {message && <p className="mt-3 rounded-lg bg-neutral-100 p-3 text-sm">{message}</p>}
      {loading && <p className="mt-3 text-sm text-neutral-600">{labels.loading}</p>}

      <div className="mt-4 overflow-hidden rounded-xl border">
        <div
          aria-hidden="true"
          className="hidden grid-cols-[7rem_1fr_9rem] gap-2 border-b bg-neutral-50 px-3 py-2 text-xs font-semibold text-neutral-500 sm:grid"
        >
          <span>{labels.colStatus}</span>
          <span>{labels.colTitleProperty}</span>
          <span>{labels.colReceived}</span>
        </div>
        {requests.length === 0 && !loading && (
          <p className="p-6 text-center text-sm text-neutral-600 break-words">
            {labels.empty}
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
                aria-label={labels.viewDetailAria(request.type)}
                className="grid min-h-11 min-w-0 flex-1 grid-cols-1 gap-1 text-left sm:grid-cols-[7rem_1fr_9rem] sm:items-center sm:gap-2"
              >
                <span
                  className={`w-fit rounded-full px-2 py-0.5 text-xs font-semibold ${
                    request.status === 'completed'
                      ? 'bg-neutral-100 text-neutral-600'
                      : 'bg-red-50 text-red-800'
                  }`}
                >
                  {labels.status[request.status]}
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
                          ` · ${labels.emailNotification(labels.notificationStatus[n.status])}`,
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
                  aria-label={labels.completeAria(request.type)}
                  className="min-h-11 shrink-0 self-center rounded-lg bg-neutral-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {labels.complete}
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
            {labels.status[selected.status]}
          </h3>
          <p className="mt-2 whitespace-pre-wrap break-words">{selected.body}</p>

          {photos.length > 0 && (
            <div className="mt-3 grid grid-cols-3 gap-2">
              {photos.map((photo) => (
                <a key={photo.id} href={photo.signedUrl} target="_blank" rel="noreferrer">
                  <img
                    src={photo.signedUrl}
                    alt={photo.fileName || labels.requestPhotoAlt}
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
                  {labels.emailNotification(labels.notificationStatus[n.status])}
                </span>
                {n.attempts > 0 && <span> · {labels.attempts(n.attempts)}</span>}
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
                    {labels.resendNotification}
                  </button>
                )}
              </div>
            ))}

          <ul className="mt-4 space-y-2">
            {events.map((event, index) => (
              <li key={index} className="rounded-lg bg-neutral-50 p-3 text-sm">
                <span className="font-semibold">
                  {event.actorType === 'operator'
                    ? labels.operatorActor
                    : labels.receivedActor}{' '}
                  · {labels.status[event.status]}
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
              <textarea
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                placeholder={labels.replyPlaceholder}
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
                      ? labels.complete
                      : labels.changeTo(labels.status[status])}
                  </button>
                ))}
                <button
                  onClick={() => void handleUpdate(selected.status)}
                  disabled={busy || !reply.trim()}
                  className="rounded-lg border px-4 py-2 font-semibold disabled:opacity-50"
                >
                  {labels.replyOnly}
                </button>
              </div>
            </>
          ) : (
            <p className="mt-4 text-sm text-neutral-600">{labels.completedRequest}</p>
          )}
        </div>
      )}
    </section>
  )
}
