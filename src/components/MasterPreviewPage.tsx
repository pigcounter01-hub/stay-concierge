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
import {
  Badge,
  CellLabel,
  FieldRow,
  OPERATOR_GRID,
  SectionCard,
  StatCard,
  TableHead,
} from './dashboardUi'
import { requestTone, subscriptionTone } from '../lib/dashboardTone'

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

  const toggleButton = (active: boolean) =>
    `min-h-11 rounded-lg border px-4 py-2 text-sm font-bold ${
      active
        ? 'border-neutral-900 bg-neutral-900 text-white'
        : 'border-neutral-300 bg-white text-neutral-800 hover:bg-neutral-50'
    }`

  return (
    <main className="min-h-screen bg-neutral-50">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <Badge tone="warning">{t('mpBadge')}</Badge>
            <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-neutral-950 sm:text-4xl">
              {t('mstTitle')}
            </h1>
            <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-neutral-600">
              {t('mstIntro')}
            </p>
          </div>
          <LanguageSwitcher />
        </header>

        <p
          role="note"
          className="mt-5 rounded-xl border border-amber-300 border-l-4 bg-amber-50 px-4 py-3 text-sm leading-relaxed font-semibold text-amber-950"
        >
          {t('mpNotice')}
        </p>

        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label={t('dashOperators')} value={stats.operators} hint={t('dashOperatorsHint')} />
          <StatCard label={t('dashProperties')} value={stats.properties} hint={t('dashPropertiesHint')} />
          <StatCard label={t('dashPaid')} value={stats.activeSubscriptions} hint={t('dashPaidHint')} />
          <StatCard
            label={t('dashOpenRequests')}
            value={stats.unprocessedRequests}
            hint={t('dashOpenRequestsHint')}
            tone={stats.unprocessedRequests > 0 ? 'danger' : 'neutral'}
          />
        </div>

        <SectionCard
          title={
            <span className="flex flex-wrap items-center gap-2">
              {t('dashOperatorsTitle')}
              <Badge tone="info">{operators.length}</Badge>
            </span>
          }
          className="mt-6"
        >
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('mstSearchPlaceholder')}
              aria-label={t('mstSearchPlaceholder')}
              className="min-h-11 w-full min-w-0 rounded-lg border border-neutral-300 bg-white px-3.5 py-2.5 text-[15px]"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as '' | SubscriptionStatus)}
              aria-label={t('mstSubscriptionAll')}
              className="min-h-11 rounded-lg border border-neutral-300 bg-white px-3 py-2.5 text-[15px] font-semibold"
            >
              <option value="">{t('mstSubscriptionAll')}</option>
              <option value="TRIAL">{t('mstSubscriptionTRIAL')}</option>
              <option value="ACTIVE">{t('mstSubscriptionACTIVE')}</option>
              <option value="EXPIRED">{t('mstSubscriptionEXPIRED')}</option>
            </select>
            <button
              type="button"
              aria-pressed={showAudit}
              onClick={() => setShowAudit((v) => !v)}
              className={toggleButton(showAudit)}
            >
              {t('mstAuditLog')}
            </button>
            <button
              type="button"
              aria-pressed={showErrors}
              onClick={() => setShowErrors((v) => !v)}
              className={toggleButton(showErrors)}
            >
              {t('mstErrorLog')}
            </button>
          </div>

          {showAudit && (
            <div className="mt-5 rounded-xl bg-neutral-50 p-4">
              <h3 className="font-extrabold text-neutral-950">
                {t('mstAuditLogsTitle', { count: SAMPLE_AUDIT_LOGS.length })}
              </h3>
              <ul className="mt-3 divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white">
                {SAMPLE_AUDIT_LOGS.map((log) => (
                  <li key={log.id} className="px-4 py-3 text-sm">
                    <span className="font-bold text-neutral-950">
                      {messageText(locale, `mstAuditActions${log.action}`) || log.action}
                    </span>
                    <span className="text-neutral-600"> · {log.target}</span>
                    {log.reason && (
                      <span className="mt-0.5 block text-neutral-700">
                        {t('mstReasonLine', { reason: log.reason })}
                      </span>
                    )}
                    <span className="mt-0.5 block text-[13px] text-neutral-500">
                      {formatDateTime(log.createdAt, locale)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {showErrors && (
            <div className="mt-5 rounded-xl bg-red-50 p-4">
              <h3 className="font-extrabold text-red-950">
                {t('mstErrorLogsTitle', { count: SAMPLE_ERROR_LOGS.length })}
              </h3>
              <ul className="mt-3 divide-y divide-red-100 rounded-xl border border-red-200 bg-white">
                {SAMPLE_ERROR_LOGS.map((log) => (
                  <li key={log.id} className="px-4 py-3 text-sm">
                    <span className="font-semibold break-words text-neutral-950">{log.message}</span>
                    <span className="mt-0.5 block text-[13px] break-all text-neutral-500">
                      {log.path} · {formatDateTime(log.createdAt, locale)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-5">
            <TableHead
              columns={[
                t('dashColOperator'),
                t('dashColSubscription'),
                t('dashColProperties'),
                t('dashColJoined'),
                t('dashColStatus'),
              ]}
            />
            {operators.length === 0 && (
              <p className="rounded-xl border border-dashed border-neutral-300 px-4 py-8 text-center text-[15px] font-semibold text-neutral-600">
                {t('mstNoOperators')}
              </p>
            )}
            <ul className="divide-y divide-neutral-200">
              {operators.map((item) => {
                const selected = operator?.id === item.id
                return (
                  <li
                    key={item.id}
                    className={`rounded-xl px-3 py-3 transition-colors sm:rounded-none sm:px-4 ${
                      selected ? 'bg-blue-50 ring-1 ring-blue-300 ring-inset sm:ring-0' : 'hover:bg-neutral-50'
                    }`}
                  >
                    <div className={`grid items-center gap-x-3 gap-y-2 ${OPERATOR_GRID}`}>
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => openOperator(item)}
                          aria-current={selected || undefined}
                          className="min-h-11 text-left text-[15px] font-extrabold break-all text-blue-900 underline decoration-blue-300 decoration-2 underline-offset-4 hover:decoration-blue-700"
                        >
                          {item.email}
                        </button>
                        <p className="text-sm font-semibold text-neutral-600">
                          {item.name} · {item.role === 'master' ? t('mstMaster') : t('mstOperator')}
                        </p>
                      </div>
                      <p>
                        <CellLabel>{t('dashColSubscription')}</CellLabel>
                        <Badge tone={subscriptionTone(item.subscription)}>
                          {messageText(locale, `mstSubscription${item.subscription}`)}
                        </Badge>
                      </p>
                      <p className="text-[15px] font-bold text-neutral-900 tabular-nums">
                        <CellLabel>{t('dashColProperties')}</CellLabel>
                        {item.properties.length}
                        <span className="font-semibold text-neutral-500"> / {item.propertyLimit}</span>
                      </p>
                      <p className="text-[15px] font-semibold text-neutral-700">
                        <CellLabel>{t('dashColJoined')}</CellLabel>
                        {formatDate(item.joinedAt, locale)}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        {item.suspended ? (
                          <Badge tone="danger">{t('mstSuspended')}</Badge>
                        ) : (
                          <Badge tone="success">{t('dashNormal')}</Badge>
                        )}
                        <button
                          type="button"
                          disabled
                          title={t('mpActionDisabled')}
                          className="min-h-11 rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-bold text-neutral-500 opacity-60"
                        >
                          {item.suspended ? t('mstUnsuspend') : t('mstSuspendOperator')}
                        </button>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        </SectionCard>

        {operator ? (
          <SectionCard
            title={
              <span className="break-all">
                {t('mpOperatorDetail')}: {operator.email}
              </span>
            }
            className="mt-6"
          >
            <div className="grid gap-6 lg:grid-cols-2">
              <div>
                <dl>
                  <FieldRow label={t('dashRole')}>
                    {operator.role === 'master' ? t('mstMaster') : t('mstOperator')}
                  </FieldRow>
                  <FieldRow label={t('dashColJoined')}>{formatDate(operator.joinedAt, locale)}</FieldRow>
                  <FieldRow label={t('dashNotificationEmail')}>
                    {operator.notificationEmail || t('mstEmailNotSet')}
                  </FieldRow>
                  <FieldRow label={t('dashColStatus')}>
                    {operator.suspended ? (
                      <Badge tone="danger">{t('mstSuspended')}</Badge>
                    ) : (
                      <Badge tone="success">{t('dashNormal')}</Badge>
                    )}
                  </FieldRow>
                </dl>

                <div className="mt-5 rounded-xl bg-neutral-50 p-4">
                  <h3 className="font-extrabold text-neutral-950">{t('mstSubscriptionManual')}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-neutral-600">{t('mstSubscriptionHint')}</p>
                  <dl className="mt-2">
                    <FieldRow label={t('dashSubscriptionStatus')}>
                      <Badge tone={subscriptionTone(operator.subscription)}>
                        {messageText(locale, `mstSubscription${operator.subscription}`)}
                      </Badge>
                    </FieldRow>
                    <FieldRow label={t('mstPropertyLimit')}>{operator.propertyLimit}</FieldRow>
                    {operator.expiresAt && (
                      <FieldRow label={t('mstExpiresAt')}>{formatDate(operator.expiresAt, locale)}</FieldRow>
                    )}
                  </dl>
                  <button
                    type="button"
                    disabled
                    title={t('mpActionDisabled')}
                    className="mt-3 min-h-11 rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-bold text-neutral-500 opacity-60"
                  >
                    {t('mstSaveSubscription')} · {t('mpActionDisabled')}
                  </button>
                </div>
              </div>

              <div>
                <h3 className="flex flex-wrap items-center gap-2 font-extrabold text-neutral-950">
                  {t('dashProperties')}
                  <Badge tone="info">{operator.properties.length}</Badge>
                </h3>
                {operator.properties.length === 0 && (
                  <p className="mt-3 rounded-xl border border-dashed border-neutral-300 px-4 py-6 text-center text-[15px] font-semibold text-neutral-600">
                    {t('mstNoProperties')}
                  </p>
                )}
                <ul className="mt-3 space-y-3">
                  {operator.properties.map((item) => {
                    const selected = property?.id === item.id
                    const open = unprocessedCount(item)
                    return (
                      <li
                        key={item.id}
                        className={`rounded-xl border p-4 ${
                          selected ? 'border-blue-400 bg-blue-50' : 'border-neutral-200 bg-white hover:bg-neutral-50'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setProperty(item)}
                          aria-current={selected || undefined}
                          className="min-h-11 text-left text-base font-extrabold break-words text-blue-900 underline decoration-blue-300 decoration-2 underline-offset-4 hover:decoration-blue-700"
                        >
                          {item.name}
                        </button>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          <Badge tone="neutral">
                            {messageText(locale, `mstPropertyTypes${item.type}`) || item.type}
                          </Badge>
                          <Badge tone={item.published ? 'success' : 'warning'}>
                            {item.published ? t('mstPublished') : t('mstUnpublished')}
                          </Badge>
                          <Badge tone={item.active ? 'info' : 'neutral'}>
                            {item.active ? t('mstActive') : t('mstInactive')}
                          </Badge>
                          {open > 0 && <Badge tone="danger">{t('mstUnprocessed', { count: open })}</Badge>}
                        </div>
                      </li>
                    )
                  })}
                </ul>
                {operator.properties.length > 0 && !property && (
                  <p className="mt-3 text-sm font-semibold text-neutral-600">{t('mpSelectProperty')}</p>
                )}
              </div>
            </div>
          </SectionCard>
        ) : (
          <p className="mt-6 rounded-2xl border border-dashed border-neutral-300 bg-white px-4 py-8 text-center text-[15px] font-semibold text-neutral-600">
            {t('mpSelectOperator')}
          </p>
        )}

        {property && (
          <SectionCard
            title={
              <span className="break-words">
                {t('mpPropertyDetail')}: {t('mstPropertyMasterView', { name: property.name })}
              </span>
            }
            className="mt-6"
          >
            <div className="grid gap-6 lg:grid-cols-2">
              <div>
                <h3 className="flex flex-wrap items-center gap-2 font-extrabold text-neutral-950">
                  {t('mstContentsTitle', { count: property.guides.length })}
                </h3>
                <ul className="mt-3 divide-y divide-neutral-200 rounded-xl border border-neutral-200">
                  {property.guides.map((guide) => (
                    <li key={guide.id} className="px-4 py-3">
                      <p className="text-[15px] font-bold break-words text-neutral-950">
                        {guide.title}
                        <span className="ml-2 text-sm font-semibold text-neutral-500">
                          {messageText(locale, `mstCategories${guide.category}`) || guide.category}
                        </span>
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <Badge tone={guide.visibility === 'public' ? 'success' : 'neutral'}>
                          {guide.visibility === 'public' ? t('mstPublicSetting') : t('mstHidden')}
                        </Badge>
                        <Badge tone={guide.reviewed ? 'info' : 'warning'}>
                          {guide.reviewed ? t('mstReviewed') : t('mstNotReviewed')}
                        </Badge>
                        <button
                          type="button"
                          disabled
                          title={t('mpActionDisabled')}
                          className="ml-auto min-h-11 rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-bold text-neutral-500 opacity-60"
                        >
                          {t('mstEdit')}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="font-extrabold text-neutral-950">
                  {t('mstRecentRequestsTitle', { count: property.requests.length })}
                </h3>
                {property.requests.length === 0 && (
                  <p className="mt-3 rounded-xl border border-dashed border-neutral-300 px-4 py-6 text-center text-[15px] font-semibold text-neutral-600">
                    {t('mstNoRequests')}
                  </p>
                )}
                <ul className="mt-3 divide-y divide-neutral-200 rounded-xl border border-neutral-200">
                  {property.requests.map((request) => (
                    <li key={request.id} className="px-4 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[15px] font-bold break-words text-neutral-950">
                          {request.title}
                        </span>
                        <Badge tone={requestTone(request.status)}>
                          {requestStatusLabel(request.status)}
                        </Badge>
                      </div>
                      <p className="mt-1 text-sm font-semibold text-neutral-600">
                        {messageText(locale, `mstRequestTypes${request.type}`) || request.type} ·{' '}
                        {formatDateTime(request.createdAt, locale)}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </SectionCard>
        )}

        <a
          href={appRootUrl(window.location.origin)}
          className="mt-8 inline-flex min-h-11 items-center rounded-lg border border-neutral-300 bg-white px-4 py-2 font-bold text-neutral-900 hover:bg-neutral-50"
        >
          {t('backToLogin')}
        </a>
      </div>
    </main>
  )
}
