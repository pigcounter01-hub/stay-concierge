import { useCallback, useEffect, useState } from 'react'
import { useI18n } from '../lib/i18n'
import { formatDateTime } from '../lib/format'
import { friendlyErrorMessage } from '../lib/friendlyError'
import { Badge, SectionCard, StatCard } from './dashboardUi'
import Toast from './Toast'
import { isValidReportThreshold } from '../lib/edgeCases'
import {
  HELP_CATEGORY_KEYS,
  HELP_STATUS_KEYS,
  MARKET_CATEGORY_KEYS,
  MARKET_KIND_KEYS,
  MARKET_STATUS_KEYS,
} from '../lib/communityLabels'
import {
  fetchAdminCommunityOverview,
  moderateCommunity,
  setReportThreshold,
  type AdminCommunityOverview,
} from '../lib/communityApi'

/**
 * 관리자 커뮤니티 관리: 전체 글·신고 목록, 숨김/해제, 신고 처리.
 * 주소·연락처는 이 화면에 표시하지 않는다(분쟁 시 감사 로그를 남기는
 * 별도 열람 경로가 필요하며, 목록 RPC 응답에도 포함되지 않는다).
 * 미리보기에서는 샘플 overview를 받아 동작만 비활성화한다.
 */
export default function MasterCommunity({
  previewOverview,
}: {
  previewOverview?: AdminCommunityOverview
}) {
  const { t, locale } = useI18n()
  const preview = Boolean(previewOverview)
  const [overview, setOverview] = useState<AdminCommunityOverview | null>(
    previewOverview ?? null,
  )
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [loadError, setLoadError] = useState('')
  const [threshold, setThreshold] = useState('5')
  const [thresholdBusy, setThresholdBusy] = useState(false)

  const reload = useCallback(async () => {
    if (preview) return
    try {
      setOverview(await fetchAdminCommunityOverview())
      setLoadError('')
    } catch (e) {
      setLoadError(
        t('cmuAdminLoadFailed', { message: friendlyErrorMessage(e, locale) }),
      )
    }
  }, [preview, locale, t])

  useEffect(() => {
    void reload()
  }, [reload])

  async function moderate(
    action: 'hide' | 'unhide' | 'resolve_report' | 'dismiss_report',
    targetType: 'help' | 'market',
    targetId: string,
  ) {
    if (preview || busy) return
    setBusy(true)
    try {
      await moderateCommunity({ action, targetType, targetId, reason })
      setMessage(t('cmuAdminModerateDone'))
      await reload()
    } catch (e) {
      setMessage(
        t('cmuActionFailed', { message: friendlyErrorMessage(e, locale) }),
      )
    } finally {
      setBusy(false)
    }
  }

  async function saveThreshold() {
    if (preview || thresholdBusy) return
    const value = Number(threshold)
    if (!isValidReportThreshold(value)) {
      setMessage(t('edgeReportThresholdInvalid'))
      return
    }
    setThresholdBusy(true)
    try {
      await setReportThreshold(value)
      setMessage(t('edgeReportThresholdSaved', { count: value }))
    } catch (e) {
      setMessage(
        t('edgeReportThresholdFailed', {
          message: friendlyErrorMessage(e, locale),
        }),
      )
    } finally {
      setThresholdBusy(false)
    }
  }

  const ghostBtn =
    'min-h-11 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-bold text-neutral-800 disabled:opacity-50'

  return (
    <div className="space-y-4">
      <Toast message={message} onClose={() => setMessage('')} />
      <p className="text-[15px] leading-relaxed text-neutral-600">{t('cmuAdminIntro')}</p>
      {loadError && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold break-words text-red-800">
          {loadError}
        </p>
      )}
      {!overview ? (
        <div aria-busy="true" className="space-y-3">
          <div className="h-24 animate-pulse rounded-xl bg-neutral-100" />
          <p className="text-sm text-neutral-700">{t('loading')}</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label={t('cmuAdminOpenHelp')} value={overview.openHelpCount} />
            <StatCard label={t('cmuAdminOpenMarket')} value={overview.openMarketCount} />
            <StatCard
              label={t('cmuAdminReportsOpen')}
              value={overview.openReportCount}
              tone={overview.openReportCount > 0 ? 'danger' : 'neutral'}
            />
            <StatCard label={t('cmuAdminCompleted')} value={overview.completedCount} />
          </div>

          <SectionCard title={t('edgeReportThresholdTitle')}>
            <p className="text-sm break-words text-neutral-600">
              {t('edgeReportThresholdHint')}
            </p>
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <label className="block">
                <span className="mb-1 block text-sm font-extrabold text-neutral-800">
                  {t('edgeReportThresholdLabel')}
                </span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={100}
                  step={1}
                  value={threshold}
                  onChange={(e) => setThreshold(e.target.value)}
                  disabled={preview || thresholdBusy}
                  className="min-h-11 w-28 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-[15px] disabled:opacity-50"
                />
              </label>
              <button
                type="button"
                onClick={() => void saveThreshold()}
                disabled={preview || thresholdBusy}
                className="min-h-11 rounded-lg bg-neutral-900 px-4 py-2 font-bold text-white disabled:opacity-50"
              >
                {t('edgeReportThresholdSave')}
              </button>
            </div>
          </SectionCard>

          <label className="block">
            <span className="mb-1 block text-sm font-extrabold text-neutral-800">
              {t('cmuAdminReasonLabel')}
            </span>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={preview}
              className="min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-[15px] disabled:opacity-50"
            />
          </label>

          <SectionCard title={t('cmuAdminReportsTitle')}>
            {overview.reports.length === 0 ? (
              <p className="text-sm font-semibold text-neutral-500">{t('cmuAdminNoReports')}</p>
            ) : (
              <ul className="space-y-3">
                {overview.reports.map((report) => (
                  <li key={report.id} className="rounded-xl border border-neutral-200 p-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={report.status === 'open' ? 'danger' : 'neutral'}>
                        {t(
                          report.status === 'open'
                            ? 'cmuAdminReportStatusOpen'
                            : report.status === 'resolved'
                              ? 'cmuAdminReportStatusResolved'
                              : 'cmuAdminReportStatusDismissed',
                        )}
                      </Badge>
                      <Badge>
                        {report.targetType === 'help' ? t('cmuTabHelp') : t('cmuTabMarket')}
                      </Badge>
                      <span className="text-sm font-semibold text-neutral-500">
                        {formatDateTime(report.createdAt, locale)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[15px] font-extrabold break-words text-neutral-950">
                      {report.targetTitle}
                    </p>
                    <p className="mt-0.5 text-sm font-semibold break-words text-neutral-700">
                      {t('cmuAdminReporter')}: {report.reporterName || '—'} ·{' '}
                      {t('cmuReportReasonLabel')}: {report.reason}
                      {report.detail ? ` · ${report.detail}` : ''}
                    </p>
                    {report.status === 'open' && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={preview || busy}
                          onClick={() =>
                            void moderate('resolve_report', report.targetType, report.id)
                          }
                          className={ghostBtn}
                        >
                          {t('cmuAdminResolve')}
                        </button>
                        <button
                          type="button"
                          disabled={preview || busy}
                          onClick={() =>
                            void moderate('dismiss_report', report.targetType, report.id)
                          }
                          className={ghostBtn}
                        >
                          {t('cmuAdminDismiss')}
                        </button>
                        <button
                          type="button"
                          disabled={preview || busy}
                          onClick={() =>
                            void moderate('hide', report.targetType, report.targetId)
                          }
                          className={ghostBtn}
                        >
                          {t('cmuAdminHide')}
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard title={t('cmuAdminPostsTitle')}>
            {overview.helpPosts.length + overview.marketPosts.length === 0 ? (
              <p className="text-sm font-semibold text-neutral-500">{t('cmuAdminNoPosts')}</p>
            ) : (
              <ul className="space-y-3">
                {overview.helpPosts.map((post) => (
                  <li key={post.id} className="rounded-xl border border-neutral-200 p-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge>{t('cmuTabHelp')}</Badge>
                      <Badge>{t(HELP_CATEGORY_KEYS[post.category])}</Badge>
                      <Badge>{t(HELP_STATUS_KEYS[post.status])}</Badge>
                      {post.hidden && <Badge tone="danger">{t('cmuHiddenBadge')}</Badge>}
                      <span className="text-sm font-semibold text-neutral-500">
                        {post.region} · {formatDateTime(post.createdAt, locale)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[15px] font-semibold break-words text-neutral-900">
                      {post.description}
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-neutral-600">
                      {t('cmuAdminAuthor')}: {post.author.displayName || '—'} ·{' '}
                      {t('cmuRewardLine', {
                        amount: post.rewardKrw.toLocaleString(locale),
                      })}{' '}
                      · {t('cmuApplicationCount', { count: post.applicationCount })}
                    </p>
                    <button
                      type="button"
                      disabled={preview || busy}
                      onClick={() =>
                        void moderate(post.hidden ? 'unhide' : 'hide', 'help', post.id)
                      }
                      className={`${ghostBtn} mt-2`}
                    >
                      {post.hidden ? t('cmuAdminUnhide') : t('cmuAdminHide')}
                    </button>
                  </li>
                ))}
                {overview.marketPosts.map((post) => (
                  <li key={post.id} className="rounded-xl border border-neutral-200 p-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge>{t('cmuTabMarket')}</Badge>
                      <Badge>{t(MARKET_KIND_KEYS[post.kind])}</Badge>
                      <Badge>{t(MARKET_CATEGORY_KEYS[post.category])}</Badge>
                      <Badge>{t(MARKET_STATUS_KEYS[post.status])}</Badge>
                      {post.hidden && <Badge tone="danger">{t('cmuHiddenBadge')}</Badge>}
                      <span className="text-sm font-semibold text-neutral-500">
                        {post.region} · {formatDateTime(post.createdAt, locale)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[15px] font-extrabold break-words text-neutral-950">
                      {post.title}
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-neutral-600">
                      {t('cmuAdminAuthor')}: {post.author.displayName || '—'} ·{' '}
                      {t('cmuInquiryCount', { count: post.inquiryCount })}
                    </p>
                    <button
                      type="button"
                      disabled={preview || busy}
                      onClick={() =>
                        void moderate(post.hidden ? 'unhide' : 'hide', 'market', post.id)
                      }
                      className={`${ghostBtn} mt-2`}
                    >
                      {post.hidden ? t('cmuAdminUnhide') : t('cmuAdminHide')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </>
      )}
    </div>
  )
}
