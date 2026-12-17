import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  fetchMyCheckoutReports,
  fetchMyFeedback,
  fetchNotificationLogs,
  retryNotification,
  updateCheckoutReport,
} from '../lib/api'
import {
  CHECKOUT_STATUS_LABELS,
  FEEDBACK_CATEGORIES,
  canTransitionCheckout,
  summarizeFeedback,
  validateCheckoutCancel,
  type CheckoutReport,
  type Feedback,
} from '../lib/checkout'
import {
  loadDemoCheckoutReports,
  loadDemoFeedback,
  updateDemoCheckoutReport,
} from '../lib/demoCheckout'
import {
  NOTIFICATION_STATUS_LABELS,
  canRetryNotification,
  dedupeNotifications,
  notificationErrorLabel,
  type NotificationLog,
} from '../lib/notifications'
import type { Property } from '../lib/properties'
import { formatDateTime } from '../lib/format'
import { checkAndMarkCooldown } from '../lib/rateLimit'
import { boardSummary } from '../lib/boardFeatures'

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : '알 수 없는 오류가 발생했어요.'
}

/** 운영자 퇴실 신고·만족도 현황. 만족도는 익명·미검증 응답임을 표시한다. */
export default function OperatorCheckout({
  properties,
  demo,
}: {
  properties: Property[]
  demo: boolean
}) {
  const [reports, setReports] = useState<CheckoutReport[]>([])
  const [feedback, setFeedback] = useState<Feedback[]>([])
  const [notifications, setNotifications] = useState<NotificationLog[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [cancelReasons, setCancelReasons] = useState<Record<string, string>>({})

  const propertyIds = useMemo(() => properties.map((p) => p.id), [properties])
  const propertyName = useCallback(
    (id: string) => properties.find((p) => p.id === id)?.name ?? '숙소',
    [properties],
  )
  const summary = useMemo(() => summarizeFeedback(feedback), [feedback])
  const pendingCount = reports.filter((r) => r.status === 'reported').length

  const reload = useCallback(async () => {
    if (demo) {
      setReports(
        loadDemoCheckoutReports().filter((r) => propertyIds.includes(r.propertyId)),
      )
      setFeedback(loadDemoFeedback().filter((f) => propertyIds.includes(f.propertyId)))
      return
    }
    if (propertyIds.length === 0) {
      setReports([])
      setFeedback([])
      return
    }
    setLoading(true)
    try {
      const [reportRows, feedbackRows] = await Promise.all([
        fetchMyCheckoutReports(propertyIds),
        fetchMyFeedback(propertyIds),
      ])
      setReports(reportRows)
      setFeedback(feedbackRows)
      try {
        setNotifications(
          dedupeNotifications(
            await fetchNotificationLogs(
              [],
              reportRows.map((r) => r.id),
            ),
          ),
        )
      } catch {
        setNotifications([])
      }
    } catch (e) {
      setMessage(
        `퇴실·만족도를 불러오지 못했어요. 5주차 마이그레이션 적용 전이면 정상입니다: ${errorMessage(e)}`,
      )
    } finally {
      setLoading(false)
    }
  }, [demo, propertyIds])

  useEffect(() => {
    void reload()
  }, [reload])

  async function handleUpdate(
    report: CheckoutReport,
    status: 'confirmed' | 'cancelled',
  ) {
    if (busy || !canTransitionCheckout(report.status, status)) return
    const reason = (cancelReasons[report.id] ?? '').trim()
    if (status === 'cancelled') {
      const error = validateCheckoutCancel(reason)
      if (error) {
        setMessage(error)
        return
      }
    }
    setBusy(true)
    setMessage('')
    try {
      if (demo) {
        updateDemoCheckoutReport(report.id, status, reason)
      } else {
        await updateCheckoutReport({ reportId: report.id, status, reason })
      }
      setMessage(
        status === 'confirmed'
          ? '퇴실 신고를 확인했어요.'
          : '퇴실 신고를 취소했어요. 사유가 기록됐습니다.',
      )
      await reload()
    } catch (e) {
      setMessage(`처리하지 못했어요: ${errorMessage(e)}`)
    } finally {
      setBusy(false)
    }
  }

  async function handleRetry(notificationId: string) {
    if (busy) return
    setBusy(true)
    try {
      const cooldown = checkAndMarkCooldown(`retry:${notificationId}`, 30_000)
      if (cooldown > 0) {
        setMessage(`재발송은 30초에 한 번만 할 수 있어요. ${Math.ceil(cooldown / 1000)}초 뒤 다시 시도해 주세요.`)
        return
      }
      await retryNotification(notificationId)
      setMessage('알림을 재발송 대기로 바꿨어요.')
      await reload()
    } catch (e) {
      setMessage(`재발송하지 못했어요: ${errorMessage(e)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-6 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold break-words">퇴실 신고 · 만족도 게시판</h2>
        <button
          onClick={() => void reload()}
          className="rounded-lg border px-3 py-1.5 text-sm"
        >
          새로고침
        </button>
      </div>
      {pendingCount > 0 && (
        <p className="mt-3">
          <span className="rounded-full bg-red-600 px-3 py-1 text-sm font-semibold text-white">
            확인 대기 퇴실 신고 {pendingCount}건
          </span>
        </p>
      )}
      {message && <p className="mt-3 rounded-lg bg-neutral-100 p-3 text-sm">{message}</p>}
      {loading && <p className="mt-3 text-sm text-neutral-600">불러오는 중…</p>}

      <h3 className="mt-5 font-bold break-words">퇴실 신고 게시판</h3>
      <p className="mt-1 text-sm text-neutral-600">
        신고는 실제 퇴실의 증거가 아닙니다. 확인 전에는 숙소 상태를 바꾸지 마세요.
      </p>
      <div className="mt-3 overflow-hidden rounded-xl border">
        <div
          aria-hidden="true"
          className="hidden grid-cols-[7rem_1fr_9rem] gap-2 border-b bg-neutral-50 px-3 py-2 text-xs font-semibold text-neutral-500 sm:grid"
        >
          <span>상태</span>
          <span>제목 · 숙소</span>
          <span>신고일</span>
        </div>
        {reports.length === 0 && !loading && (
          <p className="p-6 text-center text-sm text-neutral-600 break-words">
            아직 퇴실 신고가 없어요.
          </p>
        )}
        <ul className="divide-y">
        {reports.map((report) => (
          <li
            key={report.id}
            className={report.status === 'reported' ? 'bg-red-50/40' : ''}
          >
            <details>
              <summary className="grid min-h-11 cursor-pointer grid-cols-1 gap-1 px-3 py-2 sm:grid-cols-[7rem_1fr_9rem] sm:items-center sm:gap-2">
                <span className="w-fit rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold">
                  {CHECKOUT_STATUS_LABELS[report.status]}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold break-words">
                    {boardSummary(report.note) ||
                      `퇴실 체크 ${report.checkedItems.length}개 확인`}
                  </span>
                  <span className="block text-xs text-neutral-500 break-words">
                    {propertyName(report.propertyId)}
                  </span>
                </span>
                <span className="text-xs text-neutral-500 break-words">
                  {formatDateTime(report.createdAt)}
                </span>
              </summary>
              <div className="border-t px-3 py-3">
            {report.checkedItems.length > 0 && (
              <ul className="mt-2 list-inside list-disc text-sm text-neutral-700">
                {report.checkedItems.map((item) => (
                  <li key={item} className="break-words">
                    {item}
                  </li>
                ))}
              </ul>
            )}
            {report.note && (
              <p className="mt-2 whitespace-pre-wrap break-words text-sm">{report.note}</p>
            )}
            {report.status === 'cancelled' && report.cancelReason && (
              <p className="mt-2 text-sm text-neutral-600">
                취소 사유: {report.cancelReason}
              </p>
            )}
            {notifications
              .filter((n) => n.checkoutReportId === report.id)
              .map((n) => (
                <div key={n.id} className="mt-2 text-sm">
                  <span
                    className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${
                      n.status === 'failed'
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-neutral-100 text-neutral-600'
                    }`}
                  >
                    이메일 알림 {NOTIFICATION_STATUS_LABELS[n.status]}
                  </span>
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
            {report.status === 'reported' && (
              <div className="mt-3 space-y-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => void handleUpdate(report, 'confirmed')}
                    disabled={busy}
                    className="rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50"
                  >
                    퇴실 확인
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    value={cancelReasons[report.id] ?? ''}
                    onChange={(e) =>
                      setCancelReasons((prev) => ({
                        ...prev,
                        [report.id]: e.target.value,
                      }))
                    }
                    placeholder="취소 사유 (예: 잘못 신고됨)"
                    className="min-w-0 flex-1 rounded-lg border p-2 text-sm"
                  />
                  <button
                    onClick={() => void handleUpdate(report, 'cancelled')}
                    disabled={busy}
                    className="rounded-lg border px-4 py-2 font-semibold disabled:opacity-50"
                  >
                    신고 취소
                  </button>
                </div>
              </div>
            )}
              </div>
            </details>
          </li>
        ))}
        </ul>
      </div>

      <h3 className="mt-6 font-bold break-words">만족도 게시판</h3>
      <p className="mt-1 text-sm text-neutral-600">
        익명·미검증 응답입니다. 실제 투숙 여부와 무관하게 남길 수 있어 참고용으로만
        보세요.
      </p>
      {summary.count > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <span className="rounded-full bg-neutral-100 px-3 py-1">
            응답 {summary.count}건 · 전체 평균 {summary.overallAverage}점
          </span>
          {FEEDBACK_CATEGORIES.map(({ key, label }) =>
            summary.categoryAverages[key] != null ? (
              <span key={key} className="rounded-full bg-neutral-100 px-3 py-1">
                {label} {summary.categoryAverages[key]}점
              </span>
            ) : null,
          )}
        </div>
      ) : (
        <p className="mt-3 rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600">
          아직 만족도 응답이 없어요.
        </p>
      )}
      <div className="mt-3 overflow-hidden rounded-xl border">
        <div
          aria-hidden="true"
          className="hidden grid-cols-[7rem_1fr_9rem] gap-2 border-b bg-neutral-50 px-3 py-2 text-xs font-semibold text-neutral-500 sm:grid"
        >
          <span>점수</span>
          <span>제목 · 숙소</span>
          <span>작성일</span>
        </div>
        <ul className="divide-y">
          {feedback.map((item) => (
            <li key={item.id}>
              <details>
                <summary className="grid min-h-11 cursor-pointer grid-cols-1 gap-1 px-3 py-2 sm:grid-cols-[7rem_1fr_9rem] sm:items-center sm:gap-2">
                  <span className="w-fit rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                    전체 {item.overallScore}점
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold break-words">
                      {boardSummary(item.comment) || '만족도 응답'}
                    </span>
                    <span className="block text-xs text-neutral-500 break-words">
                      {propertyName(item.propertyId)} · 익명·미검증
                    </span>
                  </span>
                  <span className="text-xs text-neutral-500 break-words">
                    {formatDateTime(item.createdAt)}
                  </span>
                </summary>
                <div className="border-t px-3 py-3">
                  <p className="text-sm text-neutral-600 break-words">
                    {FEEDBACK_CATEGORIES.flatMap(({ key, label }) => {
                      const value = item[`${key}Score`]
                      return value == null ? [] : [`${label} ${value}점`]
                    }).join(' · ') || '항목별 점수 없음'}
                  </p>
                  {item.comment ? (
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm">
                      {item.comment}
                    </p>
                  ) : (
                    <p className="mt-2 text-sm text-neutral-500 break-words">
                      남긴 의견이 없어요.
                    </p>
                  )}
                </div>
              </details>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
