import { friendlyErrorMessage } from '../lib/friendlyError'
import Toast from './Toast'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  fetchMyCheckoutReports,
  fetchMyFeedback,
  fetchNotificationLogs,
  retryNotification,
  updateCheckoutReport,
} from '../lib/api'
import {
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
  canRetryNotification,
  dedupeNotifications,
  type NotificationLog,
} from '../lib/notifications'
import type { Property } from '../lib/properties'
import { formatDateTime } from '../lib/format'
import { checkAndMarkCooldown } from '../lib/rateLimit'
import { boardSummary } from '../lib/boardFeatures'
import { useI18n } from '../lib/i18n'
import { messageText } from '../lib/messageText'
import ListTruncatedNotice from './ListNotice'
import { CHECKOUT_LIST_LIMIT, LIST_LIMIT } from '../lib/listLimit'

const errorMessage = friendlyErrorMessage


/** 운영자 퇴실 신고·만족도 현황. 만족도는 익명·미검증 응답임을 표시한다. */
export default function OperatorCheckout({
  properties,
  demo,
}: {
  properties: Property[]
  demo: boolean
}) {
  const { locale, t } = useI18n()
  const [reports, setReports] = useState<CheckoutReport[]>([])
  const [feedback, setFeedback] = useState<Feedback[]>([])
  const [notifications, setNotifications] = useState<NotificationLog[]>([])
  const [loading, setLoading] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [cancelReasons, setCancelReasons] = useState<Record<string, string>>({})

  const propertyIds = useMemo(() => properties.map((p) => p.id), [properties])
  const propertyName = useCallback(
    (id: string) =>
      properties.find((p) => p.id === id)?.name ?? t('opcPropertyFallback'),
    [properties, t],
  )
  const summary = useMemo(() => summarizeFeedback(feedback), [feedback])
  const pendingCount = reports.filter((r) => r.status === 'reported').length

  const notificationErrorText = (notificationError: string | null): string => {
    if (!notificationError) return ''
    if (notificationError.startsWith('email_not_configured')) {
      return t('opcNotificationErrorNotConfigured')
    }
    if (notificationError.startsWith('no_recipient')) {
      return t('opcNotificationErrorNoRecipient')
    }
    return notificationError
  }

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
    setLoadFailed(false)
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
      setLoadFailed(true)
      setMessage(t('opcLoadFailed', { message: errorMessage(e, locale) }))
    } finally {
      setLoading(false)
    }
    // labels는 locale에 따라 바뀌지만 재조회할 필요는 없다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, propertyIds, t])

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
      const error = validateCheckoutCancel(reason, locale)
      if (error) {
        setMessage(
          reason.length > 500
            ? t('opcCancelReasonTooLong')
            : t('opcCancelReasonTooShort'),
        )
        return
      }
    }
    setBusy(true)
    setMessage('')
    setLoadFailed(false)
    try {
      if (demo) {
        updateDemoCheckoutReport(report.id, status, reason)
      } else {
        await updateCheckoutReport({ reportId: report.id, status, reason })
      }
      setMessage(
        status === 'confirmed' ? t('opcConfirmedDone') : t('opcCancelledDone'),
      )
      await reload()
    } catch (e) {
      setMessage(t('opcActionFailed', { message: errorMessage(e, locale) }))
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
        setMessage(t('opcRetryCooldown', { seconds: Math.ceil(cooldown / 1000) }))
        return
      }
      await retryNotification(notificationId)
      setMessage(t('opcRetryQueued'))
      await reload()
    } catch (e) {
      setMessage(t('opcRetryFailed', { message: errorMessage(e, locale) }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-6 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-extrabold tracking-tight text-neutral-950 break-words">{t('opcTitle')}</h2>
        <button
          onClick={() => void reload()}
          className="rounded-lg border px-3 py-1.5 text-sm"
        >
          {t('opcRefresh')}
        </button>
      </div>
      {pendingCount > 0 && (
        <p className="mt-3">
          <span className="rounded-full bg-red-600 px-3 py-1 text-sm font-semibold text-white">
            {t('opcPendingReports', { count: pendingCount })}
          </span>
        </p>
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
      {loading && <p className="mt-3 text-sm text-neutral-600">{t('opcLoading')}</p>}
      <ListTruncatedNotice count={reports.length} limit={CHECKOUT_LIST_LIMIT} />
      <ListTruncatedNotice count={feedback.length} limit={LIST_LIMIT} />

      <h3 className="mt-5 font-bold break-words">{t('opcCheckoutBoardTitle')}</h3>
      <p className="mt-1 text-sm text-neutral-600">{t('opcCheckoutNotice')}</p>
      <div className="mt-3 overflow-hidden rounded-xl border">
        <div
          aria-hidden="true"
          className="hidden grid-cols-[7rem_1fr_9rem] gap-2 border-b bg-neutral-50 px-3 py-2 text-xs font-semibold text-neutral-500 sm:grid"
        >
          <span>{t('opcColStatus')}</span>
          <span>{t('opcColTitleProperty')}</span>
          <span>{t('opcColReported')}</span>
        </div>
        {reports.length === 0 && !loading && (
          <p className="p-6 text-center text-sm text-neutral-600 break-words">
            {t('opcEmptyReports')}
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
                  {messageText(locale, `opcCheckoutStatus${report.status}`)}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold break-words">
                    {boardSummary(report.note) ||
                      t('opcCheckoutCheckSummary', { count: report.checkedItems.length })}
                  </span>
                  <span className="block text-xs text-neutral-500 break-words">
                    {propertyName(report.propertyId)}
                  </span>
                </span>
                <span className="text-xs text-neutral-500 break-words">
                  {formatDateTime(report.createdAt, locale)}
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
                {t('opcCancelReason', { reason: report.cancelReason })}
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
                    {t('opcEmailNotification', { status: messageText(locale, `opcNotificationStatus${n.status}`) })}
                  </span>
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
                      {t('opcResendNotification')}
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
                    {t('opcConfirmCheckout')}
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
                    placeholder={t('opcCancelReasonPlaceholder')}
                    aria-label={t('opcCancelReasonPlaceholder')}
                    className="min-w-0 flex-1 rounded-lg border p-2 text-sm"
                  />
                  <button
                    onClick={() => void handleUpdate(report, 'cancelled')}
                    disabled={busy}
                    className="rounded-lg border px-4 py-2 font-semibold disabled:opacity-50"
                  >
                    {t('opcCancelReport')}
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

      <h3 className="mt-6 font-bold break-words">{t('opcFeedbackBoardTitle')}</h3>
      <p className="mt-1 text-sm text-neutral-600">{t('opcFeedbackNotice')}</p>
      {summary.count > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <span className="rounded-full bg-neutral-100 px-3 py-1">
            {t('opcFeedbackSummary', { count: summary.count, average: summary.overallAverage })}
          </span>
          {FEEDBACK_CATEGORIES.map(({ key }) =>
            summary.categoryAverages[key] != null ? (
              <span key={key} className="rounded-full bg-neutral-100 px-3 py-1">
                {t('opcCategoryScore', { label: messageText(locale, `opcFeedbackCategories${key}`), score: summary.categoryAverages[key] })}
              </span>
            ) : null,
          )}
        </div>
      ) : (
        <p className="mt-3 rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600">
          {t('opcEmptyFeedback')}
        </p>
      )}
      {feedback.length > 0 && (
      <div className="mt-3 overflow-hidden rounded-xl border">
        <div
          aria-hidden="true"
          className="hidden grid-cols-[7rem_1fr_9rem] gap-2 border-b bg-neutral-50 px-3 py-2 text-xs font-semibold text-neutral-500 sm:grid"
        >
          <span>{t('opcColScore')}</span>
          <span>{t('opcColTitleProperty')}</span>
          <span>{t('opcColWritten')}</span>
        </div>
        <ul className="divide-y">
          {feedback.map((item) => (
            <li key={item.id}>
              <details>
                <summary className="grid min-h-11 cursor-pointer grid-cols-1 gap-1 px-3 py-2 sm:grid-cols-[7rem_1fr_9rem] sm:items-center sm:gap-2">
                  <span className="w-fit rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                    {t('opcOverallScore', { score: item.overallScore })}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold break-words">
                      {boardSummary(item.comment) || t('opcFeedbackFallback')}
                    </span>
                    <span className="block text-xs text-neutral-500 break-words">
                      {propertyName(item.propertyId)} · {t('opcAnonymousUnverified')}
                    </span>
                  </span>
                  <span className="text-xs text-neutral-500 break-words">
                    {formatDateTime(item.createdAt, locale)}
                  </span>
                </summary>
                <div className="border-t px-3 py-3">
                  <p className="text-sm text-neutral-600 break-words">
                    {FEEDBACK_CATEGORIES.flatMap(({ key }) => {
                      const value = item[`${key}Score`]
                      return value == null
                        ? []
                        : [t('opcCategoryScore', { label: messageText(locale, `opcFeedbackCategories${key}`), score: value })]
                    }).join(' · ') || t('opcNoCategoryScores')}
                  </p>
                  {item.comment ? (
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm">
                      {item.comment}
                    </p>
                  ) : (
                    <p className="mt-2 text-sm text-neutral-500 break-words">
                      {t('opcNoComment')}
                    </p>
                  )}
                </div>
              </details>
            </li>
          ))}
        </ul>
      </div>
      )}
    </section>
  )
}
