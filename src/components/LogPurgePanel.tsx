import { useState } from 'react'
import { useI18n } from '../lib/i18n'
import {
  LOG_PURGE_OPTIONS,
  logKindTotal,
  logPurgeTargetCount,
  type LogCounts,
  type LogKind,
} from '../lib/logPurge'
import { Badge, SectionCard } from './dashboardUi'
import { useFocusTrap } from './useFocusTrap'

const KIND_LABEL_KEY = {
  error: 'logKindError',
  audit: 'logKindAudit',
  notification: 'logKindNotification',
} as const

/**
 * 로그 정리 패널: 전체 건수 + 기간별 삭제 버튼 + 확인 모달.
 * preview면 버튼을 비활성으로 보여주고 실제 삭제는 하지 않는다.
 * 삭제 중에는 버튼을 잠가 중복 클릭을 막는다.
 */
export default function LogPurgePanel({
  kind,
  counts,
  preview = false,
  busy = false,
  onPurge,
}: {
  kind: LogKind
  counts: LogCounts | null
  preview?: boolean
  busy?: boolean
  onPurge?: (kind: LogKind, olderThanDays: number) => Promise<void>
}) {
  const { t } = useI18n()
  const [confirmDays, setConfirmDays] = useState<number | null>(null)
  const [deleting, setDeleting] = useState(false)
  const trapRef = useFocusTrap<HTMLDivElement>(
    confirmDays !== null,
    () => {
      if (!deleting) setConfirmDays(null)
    },
  )
  const total = counts ? logKindTotal(counts, kind) : null
  const kindLabel = t(KIND_LABEL_KEY[kind])

  async function confirmPurge() {
    if (confirmDays === null || deleting || !onPurge) return
    setDeleting(true)
    try {
      await onPurge(kind, confirmDays)
      setConfirmDays(null)
    } finally {
      setDeleting(false)
    }
  }

  const confirmCount =
    counts && confirmDays !== null
      ? logPurgeTargetCount(counts, kind, confirmDays)
      : 0

  return (
    <SectionCard
      title={
        <span className="flex flex-wrap items-center gap-2">
          {t('logPurgeTitle')} · {kindLabel}
          {total !== null && <Badge tone="info">{t('logTotalCount', { count: total })}</Badge>}
        </span>
      }
    >
      <p className="text-sm leading-relaxed text-neutral-600">
        {t('logPurgeHint')}
        {kind === 'audit' && <> {t('logPurgeAuditHint')}</>}
        {kind === 'notification' && <> {t('logPurgeNotificationHint')}</>}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {LOG_PURGE_OPTIONS[kind].map(({ olderThanDays }) => {
          const count = counts ? logPurgeTargetCount(counts, kind, olderThanDays) : 0
          const label =
            olderThanDays === 0
              ? t('logPurgeAll', { count })
              : olderThanDays === 365
                ? t('logPurgeYear', { count })
                : t('logPurgeOlder', { days: olderThanDays, count })
          return (
            <button
              key={olderThanDays}
              type="button"
              disabled={preview || busy || deleting || !counts || count === 0}
              title={preview ? t('logPurgePreviewNote') : undefined}
              onClick={() => setConfirmDays(olderThanDays)}
              className={`min-h-11 rounded-lg border px-4 py-2 text-sm font-bold disabled:opacity-50 ${
                olderThanDays === 0
                  ? 'border-red-400 bg-red-50 text-red-900 hover:bg-red-100'
                  : 'border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-50'
              }`}
            >
              {label}
              {preview && <> · {t('logPurgePreviewNote')}</>}
            </button>
          )
        })}
      </div>

      {confirmDays !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('logPurgeConfirmTitle')}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => !deleting && setConfirmDays(null)}
        >
          <div
            ref={trapRef}
            tabIndex={-1}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-extrabold text-neutral-950">
              {t('logPurgeConfirmTitle')}
            </h3>
            <p className="mt-2 text-[15px] leading-relaxed text-neutral-700">
              {t('logPurgeConfirmBody', { kind: kindLabel, count: confirmCount })}
            </p>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDays(null)}
                className="min-h-11 rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-bold text-neutral-800 disabled:opacity-50"
              >
                {t('mstCancel')}
              </button>
              <button
                type="button"
                disabled={deleting || confirmCount === 0}
                onClick={() => void confirmPurge()}
                className="min-h-11 rounded-lg bg-red-700 px-4 py-2 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-50"
              >
                {deleting ? t('logPurgeDeleting') : t('logPurgeConfirmDelete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </SectionCard>
  )
}
