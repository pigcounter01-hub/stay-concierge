import { useMemo, useState } from 'react'
import { LanguageSwitcher, useI18n } from '../lib/i18n'
import { formatDate, formatDateTime } from '../lib/format'
import type { SubscriptionStatus } from '../lib/master'
import {
  SAMPLE_AUDIT_LOGS,
  SAMPLE_ERROR_LOGS,
  SAMPLE_OPERATORS,
  filterPreviewOperators,
  previewStats,
  unprocessedCount,
  type PreviewOperator,
  type PreviewProperty,
} from '../lib/masterPreview'
import { messageText } from '../lib/messageText'
import { appRootUrl } from '../lib/basePath'

/**
 * 관리자(마스터) 대시보드 미리보기.
 * 실제 DB를 조회하지 않고 샘플 데이터만으로 마스터 화면 구조를 보여준다.
 * 수정·정지 등 실제 동작은 비활성이다.
 */
export default function MasterPreviewPage() {
  const { locale, t } = useI18n()
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'' | SubscriptionStatus>('')
  const [operator, setOperator] = useState<PreviewOperator | null>(SAMPLE_OPERATORS[0])
  const [property, setProperty] = useState<PreviewProperty | null>(
    SAMPLE_OPERATORS[0]?.properties[0] ?? null,
  )
  const [showAudit, setShowAudit] = useState(false)
  const [showErrors, setShowErrors] = useState(false)

  const operators = useMemo(
    () => filterPreviewOperators(SAMPLE_OPERATORS, search, statusFilter),
    [search, statusFilter],
  )
  const stats = useMemo(() => previewStats(SAMPLE_OPERATORS), [])

  function openOperator(next: PreviewOperator) {
    setOperator(next)
    setProperty(next.properties[0] ?? null)
  }

  const requestStatusLabel = (status: string) =>
    status === 'received'
      ? t('mpStatusReceived')
      : status === 'processing'
        ? t('mpStatusProcessing')
        : t('mpStatusDone')

  return (
    <main className="mx-auto max-w-3xl px-4 py-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <span className="inline-block rounded-full bg-amber-100 px-3 py-1 text-sm font-bold text-amber-900">
            {t('mpBadge')}
          </span>
          <h1 className="mt-2 text-2xl font-bold">{t('mstTitle')}</h1>
        </div>
        <LanguageSwitcher />
      </div>
      <p role="note" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
        {t('mpNotice')}
      </p>
      <p className="mt-2 text-sm text-neutral-600">{t('mstIntro')}</p>

      <div className="mt-4 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
        {[
          t('mpStatsOperators', { count: stats.operators }),
          t('mpStatsProperties', { count: stats.properties }),
          t('mpStatsActive', { count: stats.activeSubscriptions }),
          t('mpStatsUnprocessed', { count: stats.unprocessedRequests }),
        ].map((label) => (
          <div key={label} className="rounded-xl border p-3 font-semibold">
            {label}
          </div>
        ))}
      </div>

      <section className="mt-6 rounded-xl border-2 border-neutral-900 p-4">
        <div className="flex flex-wrap gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('mstSearchPlaceholder')}
            aria-label={t('mstSearchPlaceholder')}
            className="min-w-0 flex-1 rounded-lg border p-2.5 text-sm"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as '' | SubscriptionStatus)}
            aria-label={t('mstSubscriptionAll')}
            className="rounded-lg border p-2.5 text-sm"
          >
            <option value="">{t('mstSubscriptionAll')}</option>
            <option value="TRIAL">{t('mstSubscriptionTRIAL')}</option>
            <option value="ACTIVE">{t('mstSubscriptionACTIVE')}</option>
            <option value="EXPIRED">{t('mstSubscriptionEXPIRED')}</option>
          </select>
          <button
            type="button"
            onClick={() => setShowAudit((v) => !v)}
            className="min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold"
          >
            {t('mstAuditLog')}
          </button>
          <button
            type="button"
            onClick={() => setShowErrors((v) => !v)}
            className="min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold"
          >
            {t('mstErrorLog')}
          </button>
        </div>

        {showAudit && (
          <div className="mt-4 rounded-lg bg-neutral-50 p-3">
            <h2 className="font-bold">{t('mstAuditLogsTitle', { count: SAMPLE_AUDIT_LOGS.length })}</h2>
            <ul className="mt-2 space-y-2 text-sm">
              {SAMPLE_AUDIT_LOGS.map((log) => (
                <li key={log.id} className="rounded-lg border bg-white p-2.5">
                  <span className="font-semibold">
                    {messageText(locale, `mstAuditActions${log.action}`) || log.action}
                  </span>{' '}
                  · {log.target}
                  {log.reason && <span className="block text-neutral-600">{t('mstReasonLine', { reason: log.reason })}</span>}
                  <span className="block text-neutral-500">{formatDateTime(log.createdAt, locale)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {showErrors && (
          <div className="mt-4 rounded-lg bg-neutral-50 p-3">
            <h2 className="font-bold">{t('mstErrorLogsTitle', { count: SAMPLE_ERROR_LOGS.length })}</h2>
            <ul className="mt-2 space-y-2 text-sm">
              {SAMPLE_ERROR_LOGS.map((log) => (
                <li key={log.id} className="rounded-lg border bg-white p-2.5">
                  {log.message}
                  <span className="block text-neutral-500">
                    {log.path} · {formatDateTime(log.createdAt, locale)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <ul className="mt-4 space-y-2">
          {operators.length === 0 && <li className="text-sm text-neutral-600">{t('mstNoOperators')}</li>}
          {operators.map((item) => (
            <li key={item.id} className="rounded-lg border p-3">
              <button
                type="button"
                onClick={() => openOperator(item)}
                className="min-h-11 text-left font-bold underline"
              >
                {item.email}
              </button>
              <p className="text-sm text-neutral-600">
                {item.name} · {item.role === 'master' ? t('mstMaster') : t('mstOperator')} ·{' '}
                {t('mstPropertiesBadge', {
                  subscription: messageText(locale, `mstSubscription${item.subscription}`),
                  count: item.properties.length,
                  limit: item.propertyLimit,
                })}{' '}
                · {t('mstJoined', { date: formatDate(item.joinedAt, locale) })}
                {item.suspended && <span className="ml-1 font-bold text-red-700">{t('mstSuspended')}</span>}
              </p>
              <button
                type="button"
                disabled
                title={t('mpActionDisabled')}
                className="mt-2 min-h-11 rounded-lg border px-3 py-1.5 text-sm font-semibold opacity-50"
              >
                {item.suspended ? t('mstUnsuspend') : t('mstSuspendOperator')} · {t('mpActionDisabled')}
              </button>
            </li>
          ))}
        </ul>
      </section>

      {operator ? (
        <section className="mt-6 rounded-xl border p-4">
          <h2 className="font-bold">
            {t('mpOperatorDetail')}: {operator.email}
          </h2>
          <p className="mt-1 text-sm text-neutral-600">
            {t('mstNotifications', {
              value: operator.notificationEmail || t('mstEmailNotSet'),
            })}
          </p>

          <div className="mt-4 rounded-lg bg-neutral-50 p-3">
            <h3 className="font-bold">{t('mstSubscriptionManual')}</h3>
            <p className="mt-1 text-sm text-neutral-600">{t('mstSubscriptionHint')}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <span className="rounded-full border bg-white px-3 py-1.5 font-semibold">
                {messageText(locale, `mstSubscription${operator.subscription}`)}
              </span>
              <span>
                {t('mstPropertyLimit')} {operator.propertyLimit}
              </span>
              {operator.expiresAt && (
                <span>
                  {t('mstExpiresAt')} {formatDate(operator.expiresAt, locale)}
                </span>
              )}
              <button
                type="button"
                disabled
                title={t('mpActionDisabled')}
                className="min-h-11 rounded-lg border px-3 py-1.5 font-semibold opacity-50"
              >
                {t('mstSaveSubscription')} · {t('mpActionDisabled')}
              </button>
            </div>
          </div>

          <h3 className="mt-4 font-bold">{t('mstPropertiesTitle', { count: operator.properties.length })}</h3>
          {operator.properties.length === 0 && (
            <p className="mt-1 text-sm text-neutral-600">{t('mstNoProperties')}</p>
          )}
          <ul className="mt-2 space-y-2">
            {operator.properties.map((item) => (
              <li key={item.id} className="rounded-lg border p-3">
                <button
                  type="button"
                  onClick={() => setProperty(item)}
                  className="min-h-11 text-left font-bold underline"
                >
                  {item.name}
                </button>
                <p className="text-sm text-neutral-600">
                  {messageText(locale, `mstPropertyTypes${item.type}`) || item.type} ·{' '}
                  {item.published ? t('mstPublished') : t('mstUnpublished')} ·{' '}
                  {item.active ? t('mstActive') : t('mstInactive')} ·{' '}
                  {t('mstUnprocessed', { count: unprocessedCount(item) })}
                </p>
              </li>
            ))}
          </ul>
          {operator.properties.length > 0 && !property && (
            <p className="mt-2 text-sm text-neutral-600">{t('mpSelectProperty')}</p>
          )}
        </section>
      ) : (
        <p className="mt-6 text-sm text-neutral-600">{t('mpSelectOperator')}</p>
      )}

      {property && (
        <section className="mt-6 rounded-xl border p-4">
          <h2 className="font-bold">
            {t('mpPropertyDetail')}: {t('mstPropertyMasterView', { name: property.name })}
          </h2>

          <h3 className="mt-4 font-bold">{t('mstContentsTitle', { count: property.guides.length })}</h3>
          <ul className="mt-2 space-y-2">
            {property.guides.map((guide) => (
              <li key={guide.id} className="rounded-lg border p-3 text-sm">
                <span className="font-semibold">{guide.title}</span>{' '}
                <span className="text-neutral-600">
                  ({messageText(locale, `mstCategories${guide.category}`) || guide.category})
                </span>
                <span className="block text-neutral-600">
                  {guide.visibility === 'public' ? t('mstPublicSetting') : t('mstHidden')} ·{' '}
                  {guide.reviewed ? t('mstReviewed') : t('mstNotReviewed')}
                </span>
                <button
                  type="button"
                  disabled
                  title={t('mpActionDisabled')}
                  className="mt-2 min-h-11 rounded-lg border px-3 py-1.5 font-semibold opacity-50"
                >
                  {t('mstEdit')} · {t('mpActionDisabled')}
                </button>
              </li>
            ))}
          </ul>

          <h3 className="mt-4 font-bold">
            {t('mstRecentRequestsTitle', { count: property.requests.length })}
          </h3>
          {property.requests.length === 0 && (
            <p className="mt-1 text-sm text-neutral-600">{t('mstNoRequests')}</p>
          )}
          <ul className="mt-2 space-y-2">
            {property.requests.map((request) => (
              <li key={request.id} className="rounded-lg border p-3 text-sm">
                <span className="font-semibold">{request.title}</span>{' '}
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 font-semibold">
                  {requestStatusLabel(request.status)}
                </span>
                <span className="block text-neutral-500">
                  {messageText(locale, `mstRequestTypes${request.type}`) || request.type} ·{' '}
                  {formatDateTime(request.createdAt, locale)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <a href={appRootUrl(window.location.origin)} className="mt-6 inline-flex min-h-11 items-center font-semibold underline">
        {t('backToLogin')}
      </a>
    </main>
  )
}
