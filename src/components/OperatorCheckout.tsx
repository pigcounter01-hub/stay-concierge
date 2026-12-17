import { friendlyErrorMessage } from '../lib/friendlyError'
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
  type CheckoutStatus,
  type Feedback,
  type FeedbackCategoryKey,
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
  type NotificationStatus,
} from '../lib/notifications'
import type { Property } from '../lib/properties'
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
    confirmedDone: string
    cancelledDone: string
    actionFailed: (message: string) => string
    cancelReasonTooShort: string
    cancelReasonTooLong: string
    retryCooldown: (seconds: number) => string
    retryQueued: string
    retryFailed: (message: string) => string
    title: string
    refresh: string
    pendingReports: (count: number) => string
    loading: string
    checkoutBoardTitle: string
    checkoutNotice: string
    colStatus: string
    colTitleProperty: string
    colReported: string
    emptyReports: string
    checkoutCheckSummary: (count: number) => string
    cancelReason: (reason: string) => string
    emailNotification: (status: string) => string
    resendNotification: string
    confirmCheckout: string
    cancelReasonPlaceholder: string
    cancelReport: string
    feedbackBoardTitle: string
    feedbackNotice: string
    feedbackSummary: (count: number, average: number | null) => string
    categoryScore: (label: string, score: number) => string
    emptyFeedback: string
    colScore: string
    colWritten: string
    overallScore: (score: number) => string
    feedbackFallback: string
    anonymousUnverified: string
    noCategoryScores: string
    noComment: string
    checkoutStatus: Record<CheckoutStatus, string>
    notificationStatus: Record<NotificationStatus, string>
    feedbackCategories: Record<FeedbackCategoryKey, string>
    notificationErrorNotConfigured: string
    notificationErrorNoRecipient: string
  }
> = {
  ko: {
    propertyFallback: '숙소',
    loadFailed: (message) =>
      `퇴실·만족도를 불러오지 못했어요. 5주차 마이그레이션 적용 전이면 정상입니다: ${message}`,
    confirmedDone: '퇴실 신고를 확인했어요.',
    cancelledDone: '퇴실 신고를 취소했어요. 사유가 기록됐습니다.',
    actionFailed: (message) => `처리하지 못했어요: ${message}`,
    cancelReasonTooShort: '취소 사유를 2자 이상 입력해 주세요.',
    cancelReasonTooLong: '취소 사유는 500자 이하로 입력해 주세요.',
    retryCooldown: (seconds) =>
      `재발송은 30초에 한 번만 할 수 있어요. ${seconds}초 뒤 다시 시도해 주세요.`,
    retryQueued: '알림을 재발송 대기로 바꿨어요.',
    retryFailed: (message) => `재발송하지 못했어요: ${message}`,
    title: '퇴실 신고 · 만족도 게시판',
    refresh: '새로고침',
    pendingReports: (count) => `확인 대기 퇴실 신고 ${count}건`,
    loading: '불러오는 중…',
    checkoutBoardTitle: '퇴실 신고 게시판',
    checkoutNotice: '신고는 실제 퇴실의 증거가 아닙니다. 확인 전에는 숙소 상태를 바꾸지 마세요.',
    colStatus: '상태',
    colTitleProperty: '제목 · 숙소',
    colReported: '신고일',
    emptyReports: '아직 퇴실 신고가 없어요.',
    checkoutCheckSummary: (count) => `퇴실 체크 ${count}개 확인`,
    cancelReason: (reason) => `취소 사유: ${reason}`,
    emailNotification: (status) => `이메일 알림 ${status}`,
    resendNotification: '알림 재발송',
    confirmCheckout: '퇴실 확인',
    cancelReasonPlaceholder: '취소 사유 (예: 잘못 신고됨)',
    cancelReport: '신고 취소',
    feedbackBoardTitle: '만족도 게시판',
    feedbackNotice:
      '익명·미검증 응답입니다. 실제 투숙 여부와 무관하게 남길 수 있어 참고용으로만 보세요.',
    feedbackSummary: (count, average) => `응답 ${count}건 · 전체 평균 ${average}점`,
    categoryScore: (label, score) => `${label} ${score}점`,
    emptyFeedback: '아직 만족도 응답이 없어요.',
    colScore: '점수',
    colWritten: '작성일',
    overallScore: (score) => `전체 ${score}점`,
    feedbackFallback: '만족도 응답',
    anonymousUnverified: '익명·미검증',
    noCategoryScores: '항목별 점수 없음',
    noComment: '남긴 의견이 없어요.',
    checkoutStatus: {
      reported: '퇴실 신고 접수',
      confirmed: '운영자 확인 완료',
      cancelled: '취소됨',
    },
    notificationStatus: {
      pending: '발송 대기',
      sending: '발송 중',
      sent: '발송 완료',
      failed: '발송 실패',
    },
    feedbackCategories: {
      cleanliness: '청결',
      guide: '안내',
      convenience: '편의',
    },
    notificationErrorNotConfigured:
      '이메일 발송 설정이 아직 안 됐어요. 설정 후 재발송해 주세요.',
    notificationErrorNoRecipient: '알림 이메일이 설정되지 않았거나 꺼져 있어요.',
  },
  en: {
    propertyFallback: 'Property',
    loadFailed: (message) =>
      `Could not load checkout reports and feedback. This is expected before the week 5 migration is applied: ${message}`,
    confirmedDone: 'Confirmed the checkout report.',
    cancelledDone: 'Cancelled the checkout report. The reason has been recorded.',
    actionFailed: (message) => `Could not process this: ${message}`,
    cancelReasonTooShort: 'Please enter a cancellation reason of at least 2 characters.',
    cancelReasonTooLong: 'Please keep the cancellation reason to 500 characters or fewer.',
    retryCooldown: (seconds) =>
      `You can resend only once every 30 seconds. Please try again in ${seconds} seconds.`,
    retryQueued: 'Queued the notification for resending.',
    retryFailed: (message) => `Could not resend: ${message}`,
    title: 'Checkout reports · Feedback board',
    refresh: 'Refresh',
    pendingReports: (count) => `${count} checkout reports awaiting confirmation`,
    loading: 'Loading…',
    checkoutBoardTitle: 'Checkout report board',
    checkoutNotice:
      'A report is not proof of actual checkout. Do not change the property status before confirming.',
    colStatus: 'Status',
    colTitleProperty: 'Title · Property',
    colReported: 'Reported',
    emptyReports: 'No checkout reports yet.',
    checkoutCheckSummary: (count) => `${count} checkout items checked`,
    cancelReason: (reason) => `Cancellation reason: ${reason}`,
    emailNotification: (status) => `Email notification ${status}`,
    resendNotification: 'Resend notification',
    confirmCheckout: 'Confirm checkout',
    cancelReasonPlaceholder: 'Cancellation reason (e.g. reported by mistake)',
    cancelReport: 'Cancel report',
    feedbackBoardTitle: 'Feedback board',
    feedbackNotice:
      'These are anonymous, unverified responses. They can be left regardless of an actual stay, so treat them as reference only.',
    feedbackSummary: (count, average) => `${count} responses · Overall average ${average}`,
    categoryScore: (label, score) => `${label} ${score}`,
    emptyFeedback: 'No feedback responses yet.',
    colScore: 'Score',
    colWritten: 'Date',
    overallScore: (score) => `Overall ${score}`,
    feedbackFallback: 'Feedback response',
    anonymousUnverified: 'Anonymous · Unverified',
    noCategoryScores: 'No category scores',
    noComment: 'No comment was left.',
    checkoutStatus: {
      reported: 'Checkout reported',
      confirmed: 'Confirmed by host',
      cancelled: 'Cancelled',
    },
    notificationStatus: {
      pending: 'Pending',
      sending: 'Sending',
      sent: 'Sent',
      failed: 'Failed',
    },
    feedbackCategories: {
      cleanliness: 'Cleanliness',
      guide: 'Guide',
      convenience: 'Convenience',
    },
    notificationErrorNotConfigured:
      'Email sending is not set up yet. Please set it up and resend.',
    notificationErrorNoRecipient: 'The notification email is not set up or is turned off.',
  },
  ja: {
    propertyFallback: '宿泊施設',
    loadFailed: (message) =>
      `チェックアウト・満足度を読み込めませんでした。5週目のマイグレーション適用前であれば正常です: ${message}`,
    confirmedDone: 'チェックアウト報告を確認しました。',
    cancelledDone: 'チェックアウト報告を取り消しました。理由が記録されました。',
    actionFailed: (message) => `処理できませんでした: ${message}`,
    cancelReasonTooShort: '取消理由を2文字以上入力してください。',
    cancelReasonTooLong: '取消理由は500文字以下で入力してください。',
    retryCooldown: (seconds) =>
      `再送信は30秒に1回だけできます。${seconds}秒後にもう一度お試しください。`,
    retryQueued: '通知を再送信待ちにしました。',
    retryFailed: (message) => `再送信できませんでした: ${message}`,
    title: 'チェックアウト報告 · 満足度掲示板',
    refresh: '更新',
    pendingReports: (count) => `確認待ちチェックアウト報告 ${count}件`,
    loading: '読み込んでいます…',
    checkoutBoardTitle: 'チェックアウト報告掲示板',
    checkoutNotice:
      '報告は実際のチェックアウトの証拠ではありません。確認前には宿泊施設の状態を変更しないでください。',
    colStatus: '状態',
    colTitleProperty: 'タイトル · 宿泊施設',
    colReported: '報告日',
    emptyReports: 'まだチェックアウト報告はありません。',
    checkoutCheckSummary: (count) => `チェックアウト項目 ${count}件確認`,
    cancelReason: (reason) => `取消理由: ${reason}`,
    emailNotification: (status) => `メール通知 ${status}`,
    resendNotification: '通知を再送信',
    confirmCheckout: 'チェックアウト確認',
    cancelReasonPlaceholder: '取消理由（例：誤って報告された）',
    cancelReport: '報告を取り消す',
    feedbackBoardTitle: '満足度掲示板',
    feedbackNotice:
      '匿名・未検証の回答です。実際の宿泊の有無にかかわらず残せるため、参考用としてのみご覧ください。',
    feedbackSummary: (count, average) => `回答 ${count}件 · 全体平均 ${average}点`,
    categoryScore: (label, score) => `${label} ${score}点`,
    emptyFeedback: 'まだ満足度の回答はありません。',
    colScore: '点数',
    colWritten: '作成日',
    overallScore: (score) => `全体 ${score}点`,
    feedbackFallback: '満足度回答',
    anonymousUnverified: '匿名・未検証',
    noCategoryScores: '項目別点数なし',
    noComment: '残された意見はありません。',
    checkoutStatus: {
      reported: 'チェックアウト報告受付',
      confirmed: 'ホスト確認完了',
      cancelled: '取消済み',
    },
    notificationStatus: {
      pending: '送信待ち',
      sending: '送信中',
      sent: '送信完了',
      failed: '送信失敗',
    },
    feedbackCategories: {
      cleanliness: '清潔さ',
      guide: '案内',
      convenience: '利便性',
    },
    notificationErrorNotConfigured:
      'メール送信の設定がまだ完了していません。設定後に再送信してください。',
    notificationErrorNoRecipient: '通知メールが設定されていないか、オフになっています。',
  },
  zh: {
    propertyFallback: '房源',
    loadFailed: (message) =>
      `无法加载退房与满意度。在应用第5周迁移之前出现此情况属正常：${message}`,
    confirmedDone: '已确认退房报告。',
    cancelledDone: '已取消退房报告。原因已记录。',
    actionFailed: (message) => `无法处理：${message}`,
    cancelReasonTooShort: '请输入至少2个字符的取消原因。',
    cancelReasonTooLong: '取消原因请控制在500个字符以内。',
    retryCooldown: (seconds) => `每30秒只能重新发送一次。请在${seconds}秒后重试。`,
    retryQueued: '已将通知设为待重新发送。',
    retryFailed: (message) => `无法重新发送：${message}`,
    title: '退房报告 · 满意度列表',
    refresh: '刷新',
    pendingReports: (count) => `待确认退房报告 ${count}条`,
    loading: '加载中…',
    checkoutBoardTitle: '退房报告列表',
    checkoutNotice: '报告并非实际退房的证据。确认前请勿更改房源状态。',
    colStatus: '状态',
    colTitleProperty: '标题 · 房源',
    colReported: '报告日期',
    emptyReports: '尚无退房报告。',
    checkoutCheckSummary: (count) => `已确认 ${count}项退房检查`,
    cancelReason: (reason) => `取消原因：${reason}`,
    emailNotification: (status) => `邮件通知 ${status}`,
    resendNotification: '重新发送通知',
    confirmCheckout: '确认退房',
    cancelReasonPlaceholder: '取消原因（例如：误报）',
    cancelReport: '取消报告',
    feedbackBoardTitle: '满意度列表',
    feedbackNotice: '这些是匿名、未经验证的回复。无论是否实际入住均可提交，仅供参考。',
    feedbackSummary: (count, average) => `回复 ${count}条 · 总体平均 ${average}分`,
    categoryScore: (label, score) => `${label} ${score}分`,
    emptyFeedback: '尚无满意度回复。',
    colScore: '分数',
    colWritten: '日期',
    overallScore: (score) => `总体 ${score}分`,
    feedbackFallback: '满意度回复',
    anonymousUnverified: '匿名·未经验证',
    noCategoryScores: '无分项分数',
    noComment: '未留下意见。',
    checkoutStatus: {
      reported: '已收到退房报告',
      confirmed: '房东已确认',
      cancelled: '已取消',
    },
    notificationStatus: {
      pending: '等待发送',
      sending: '发送中',
      sent: '发送完成',
      failed: '发送失败',
    },
    feedbackCategories: {
      cleanliness: '清洁',
      guide: '指南',
      convenience: '便利',
    },
    notificationErrorNotConfigured: '尚未完成邮件发送设置。请设置后重新发送。',
    notificationErrorNoRecipient: '通知邮箱尚未设置或已关闭。',
  },
}

/** 운영자 퇴실 신고·만족도 현황. 만족도는 익명·미검증 응답임을 표시한다. */
export default function OperatorCheckout({
  properties,
  demo,
}: {
  properties: Property[]
  demo: boolean
}) {
  const { locale } = useI18n()
  const labels = LABELS[locale]
  const [reports, setReports] = useState<CheckoutReport[]>([])
  const [feedback, setFeedback] = useState<Feedback[]>([])
  const [notifications, setNotifications] = useState<NotificationLog[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [cancelReasons, setCancelReasons] = useState<Record<string, string>>({})

  const propertyIds = useMemo(() => properties.map((p) => p.id), [properties])
  const propertyName = useCallback(
    (id: string) =>
      properties.find((p) => p.id === id)?.name ?? labels.propertyFallback,
    [properties, labels],
  )
  const summary = useMemo(() => summarizeFeedback(feedback), [feedback])
  const pendingCount = reports.filter((r) => r.status === 'reported').length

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

  async function handleUpdate(
    report: CheckoutReport,
    status: 'confirmed' | 'cancelled',
  ) {
    if (busy || !canTransitionCheckout(report.status, status)) return
    const reason = (cancelReasons[report.id] ?? '').trim()
    if (status === 'cancelled') {
      const error = validateCheckoutCancel(reason)
      if (error) {
        setMessage(
          reason.length > 500
            ? labels.cancelReasonTooLong
            : labels.cancelReasonTooShort,
        )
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
        status === 'confirmed' ? labels.confirmedDone : labels.cancelledDone,
      )
      await reload()
    } catch (e) {
      setMessage(labels.actionFailed(errorMessage(e, locale)))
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
      {pendingCount > 0 && (
        <p className="mt-3">
          <span className="rounded-full bg-red-600 px-3 py-1 text-sm font-semibold text-white">
            {labels.pendingReports(pendingCount)}
          </span>
        </p>
      )}
      {message && <p className="mt-3 rounded-lg bg-neutral-100 p-3 text-sm">{message}</p>}
      {loading && <p className="mt-3 text-sm text-neutral-600">{labels.loading}</p>}

      <h3 className="mt-5 font-bold break-words">{labels.checkoutBoardTitle}</h3>
      <p className="mt-1 text-sm text-neutral-600">{labels.checkoutNotice}</p>
      <div className="mt-3 overflow-hidden rounded-xl border">
        <div
          aria-hidden="true"
          className="hidden grid-cols-[7rem_1fr_9rem] gap-2 border-b bg-neutral-50 px-3 py-2 text-xs font-semibold text-neutral-500 sm:grid"
        >
          <span>{labels.colStatus}</span>
          <span>{labels.colTitleProperty}</span>
          <span>{labels.colReported}</span>
        </div>
        {reports.length === 0 && !loading && (
          <p className="p-6 text-center text-sm text-neutral-600 break-words">
            {labels.emptyReports}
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
                  {labels.checkoutStatus[report.status]}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold break-words">
                    {boardSummary(report.note) ||
                      labels.checkoutCheckSummary(report.checkedItems.length)}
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
                {labels.cancelReason(report.cancelReason)}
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
                    {labels.emailNotification(labels.notificationStatus[n.status])}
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
                      {labels.resendNotification}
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
                    {labels.confirmCheckout}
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
                    placeholder={labels.cancelReasonPlaceholder}
                    className="min-w-0 flex-1 rounded-lg border p-2 text-sm"
                  />
                  <button
                    onClick={() => void handleUpdate(report, 'cancelled')}
                    disabled={busy}
                    className="rounded-lg border px-4 py-2 font-semibold disabled:opacity-50"
                  >
                    {labels.cancelReport}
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

      <h3 className="mt-6 font-bold break-words">{labels.feedbackBoardTitle}</h3>
      <p className="mt-1 text-sm text-neutral-600">{labels.feedbackNotice}</p>
      {summary.count > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <span className="rounded-full bg-neutral-100 px-3 py-1">
            {labels.feedbackSummary(summary.count, summary.overallAverage)}
          </span>
          {FEEDBACK_CATEGORIES.map(({ key }) =>
            summary.categoryAverages[key] != null ? (
              <span key={key} className="rounded-full bg-neutral-100 px-3 py-1">
                {labels.categoryScore(
                  labels.feedbackCategories[key],
                  summary.categoryAverages[key],
                )}
              </span>
            ) : null,
          )}
        </div>
      ) : (
        <p className="mt-3 rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600">
          {labels.emptyFeedback}
        </p>
      )}
      <div className="mt-3 overflow-hidden rounded-xl border">
        <div
          aria-hidden="true"
          className="hidden grid-cols-[7rem_1fr_9rem] gap-2 border-b bg-neutral-50 px-3 py-2 text-xs font-semibold text-neutral-500 sm:grid"
        >
          <span>{labels.colScore}</span>
          <span>{labels.colTitleProperty}</span>
          <span>{labels.colWritten}</span>
        </div>
        <ul className="divide-y">
          {feedback.map((item) => (
            <li key={item.id}>
              <details>
                <summary className="grid min-h-11 cursor-pointer grid-cols-1 gap-1 px-3 py-2 sm:grid-cols-[7rem_1fr_9rem] sm:items-center sm:gap-2">
                  <span className="w-fit rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                    {labels.overallScore(item.overallScore)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold break-words">
                      {boardSummary(item.comment) || labels.feedbackFallback}
                    </span>
                    <span className="block text-xs text-neutral-500 break-words">
                      {propertyName(item.propertyId)} · {labels.anonymousUnverified}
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
                        : [labels.categoryScore(labels.feedbackCategories[key], value)]
                    }).join(' · ') || labels.noCategoryScores}
                  </p>
                  {item.comment ? (
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm">
                      {item.comment}
                    </p>
                  ) : (
                    <p className="mt-2 text-sm text-neutral-500 break-words">
                      {labels.noComment}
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
