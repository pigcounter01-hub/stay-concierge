import { useMemo, useState } from 'react'
import { LanguageSwitcher, useI18n } from '../lib/i18n'
import { formatDate, formatDateTime } from '../lib/format'
import type { SubscriptionStatus } from '../lib/master'
import {
  SAMPLE_AUDIT_LOGS,
  SAMPLE_CLEANING_JOBS,
  SAMPLE_ERROR_LOGS,
  SAMPLE_LOG_COUNTS,
  SAMPLE_OPERATORS,
  filterPreviewOperators,
  previewStats,
  unprocessedCount,
  type PreviewOperator,
  type PreviewProperty,
} from '../lib/masterPreview'
import {
  expiringSoon,
  groupBySubscription,
  recentOperators,
  subscriptionDistribution,
  type MasterMenu,
} from '../lib/masterDashboard'
import { messageText } from '../lib/messageText'
import { appRootUrl } from '../lib/basePath'
import { adminUrl } from '../lib/publicGuide'
import {
  Badge,
  CellLabel,
  FieldRow,
  OPERATOR_GRID,
  SectionCard,
  StatCard,
  TableHead,
} from './dashboardUi'
import MasterShell from './MasterShell'
import { useMasterMenu } from './useMasterMenu'
import LogPurgePanel from './LogPurgePanel'
import MasterCommunity from './MasterCommunity'
import {
  SAMPLE_COMMUNITY_REPORTS,
  SAMPLE_HELP_POSTS,
  SAMPLE_MARKET_POSTS,
} from '../lib/communitySample'
import { requestTone, subscriptionTone } from '../lib/dashboardTone'
import { CLEANING_STATUS_LABEL_KEYS, cleaningTone } from '../lib/cleaning'

/**
 * 관리자(마스터) 대시보드 미리보기.
 * 왼쪽 사이드바 메뉴 + 요약 메인 구조를 샘플 데이터로 보여준다.
 * 실제 DB를 조회하지 않으며 수정·정지 동작은 비활성이다.
 */
export default function MasterPreviewPage() {
  const { locale, t } = useI18n()
  const [menu, setMenu] = useMasterMenu()
  // 새 알림 강조 미리보기: 메뉴를 열면 원래색으로 돌아간다.
  const [sampleNew, setSampleNew] = useState<Partial<Record<MasterMenu, number>>>({
    operators: 1,
    requests: 2,
    community: 1,
    errors: 1,
  })
  function selectPreviewMenu(next: MasterMenu) {
    setMenu(next)
    setSampleNew((prev) => ({ ...prev, [next]: 0 }))
  }
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'' | SubscriptionStatus>('')
  const [requestFilter, setRequestFilter] = useState('')
  const [selectedOperator, setOperator] = useState<PreviewOperator | null>(SAMPLE_OPERATORS[0])
  const [selectedProperty, setProperty] = useState<PreviewProperty | null>(
    SAMPLE_OPERATORS[0]?.properties[0] ?? null,
  )

  const operators = useMemo(
    () => filterPreviewOperators(SAMPLE_OPERATORS, search, statusFilter),
    [search, statusFilter],
  )
  // 검색·필터 결과에 없는 운영자 상세가 남아 있지 않게 동기화한다.
  const operator =
    operators.find((op) => op.id === selectedOperator?.id) ??
    operators[0] ??
    null
  const property =
    operator?.properties.find((prop) => prop.id === selectedProperty?.id) ??
    operator?.properties[0] ??
    null

  const stats = useMemo(() => previewStats(SAMPLE_OPERATORS), [])
  const allProperties = useMemo(
    () =>
      SAMPLE_OPERATORS.flatMap((op) =>
        op.properties.map((prop) => ({ operator: op, property: prop })),
      ),
    [],
  )
  const allRequests = useMemo(
    () =>
      allProperties
        .flatMap(({ operator: op, property: prop }) =>
          prop.requests.map((request) => ({ operator: op, property: prop, request })),
        )
        .sort((a, b) => b.request.createdAt.localeCompare(a.request.createdAt)),
    [allProperties],
  )
  const distribution = subscriptionDistribution(
    SAMPLE_OPERATORS.map((op) => ({ subscriptionStatus: op.subscription })),
  )
  const grouped = groupBySubscription(
    SAMPLE_OPERATORS.map((op) => ({ ...op, subscriptionStatus: op.subscription })),
  )
  const expiring = expiringSoon(
    SAMPLE_OPERATORS.map((op) => ({ ...op, subscriptionExpiresAt: op.expiresAt })),
    new Date(),
  )
  const suspended = SAMPLE_OPERATORS.filter((op) => op.suspended)

  function openOperator(next: PreviewOperator) {
    setOperator(next)
    setProperty(next.properties[0] ?? null)
    setMenu('operators')
  }

  function openProperty(op: PreviewOperator, prop: PreviewProperty) {
    setOperator(op)
    setProperty(prop)
    setMenu('properties')
  }

  const requestStatusLabel = (status: string) =>
    status === 'received'
      ? t('mpStatusReceived')
      : status === 'processing'
        ? t('mpStatusProcessing')
        : t('mpStatusDone')

  const attention: { label: string; menu: MasterMenu }[] = [
    ...(stats.unprocessedRequests > 0
      ? [{ label: t('dashAttentionOpen', { count: stats.unprocessedRequests }), menu: 'requests' as MasterMenu }]
      : []),
    ...(expiring.length > 0
      ? [{ label: t('dashAttentionExpiring', { count: expiring.length }), menu: 'subscriptions' as MasterMenu }]
      : []),
    ...(distribution.EXPIRED > 0
      ? [{ label: t('dashAttentionExpired', { count: distribution.EXPIRED }), menu: 'subscriptions' as MasterMenu }]
      : []),
    ...(suspended.length > 0
      ? [{ label: t('dashAttentionSuspended', { count: suspended.length }), menu: 'operators' as MasterMenu }]
      : []),
    ...(SAMPLE_ERROR_LOGS.length > 0
      ? [{ label: t('dashAttentionErrors', { count: SAMPLE_ERROR_LOGS.length }), menu: 'errors' as MasterMenu }]
      : []),
  ]

  return (
    <main className="min-h-screen bg-neutral-50">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-10">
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

        <div className="mt-6">
          <MasterShell
            menu={menu}
            onMenu={selectPreviewMenu}
            newCounts={sampleNew}
            title={t('mstTitle')}
            counts={{
              operators: stats.operators,
              properties: stats.properties,
              requests: stats.unprocessedRequests,
              errors: SAMPLE_ERROR_LOGS.length,
            }}
          >
            {menu === 'summary' && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-2xl font-extrabold tracking-tight text-neutral-950">
                    {t('dashSummaryTitle')}
                  </h2>
                  <p className="mt-1 text-[15px] text-neutral-600">{t('dashSummaryHint')}</p>
                </div>
                <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
                  <StatCard label={t('dashOperators')} value={stats.operators} hint={t('dashOperatorsHint')} onClick={() => setMenu('operators')} />
                  <StatCard label={t('dashProperties')} value={stats.properties} hint={t('dashPropertiesHint')} onClick={() => setMenu('properties')} />
                  <StatCard label={t('dashPaid')} value={stats.activeSubscriptions} hint={t('dashPaidHint')} onClick={() => setMenu('subscriptions')} />
                  <StatCard
                    label={t('dashOpenRequests')}
                    value={stats.unprocessedRequests}
                    hint={t('dashOpenRequestsHint')}
                    tone={stats.unprocessedRequests > 0 ? 'danger' : 'neutral'}
                    onClick={() => setMenu('requests')}
                  />
                  <StatCard
                    label={t('mstSuspended')}
                    value={suspended.length}
                    hint={t('dashSuspendedHint')}
                    tone={suspended.length > 0 ? 'danger' : 'neutral'}
                    onClick={() => setMenu('operators')}
                  />
                </div>

                <SectionCard
                  title={t('dashAttention')}
                  action={
                    <button type="button" onClick={() => setMenu('requests')} className="min-h-11 text-sm font-extrabold text-blue-900 underline underline-offset-4">
                      {t('dashViewAll')}
                    </button>
                  }
                >
                  {attention.length === 0 ? (
                    <p className="text-[15px] font-semibold text-neutral-600">{t('dashAttentionNone')}</p>
                  ) : (
                    <ul className="flex flex-wrap gap-2">
                      {attention.map((item) => (
                        <li key={item.label}>
                          <button
                            type="button"
                            onClick={() => setMenu(item.menu)}
                            className="min-h-11 rounded-full border border-red-300 bg-red-50 px-4 py-2 text-sm font-extrabold text-red-900 hover:bg-red-100"
                          >
                            {item.label}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </SectionCard>

                <SectionCard
                  title={
                    <span className="flex flex-wrap items-center gap-2">
                      {t('mpCleaningTitle')}
                      <Badge tone="info">{SAMPLE_CLEANING_JOBS.length}</Badge>
                      {SAMPLE_CLEANING_JOBS.some((job) => job.status === 'submitted') && (
                        <Badge tone="danger">
                          {t('clnStatusSubmitted')}{' '}
                          {SAMPLE_CLEANING_JOBS.filter((job) => job.status === 'submitted').length}
                        </Badge>
                      )}
                    </span>
                  }
                  description={t('mpCleaningHint')}
                >
                  <ul className="divide-y divide-neutral-200">
                    {SAMPLE_CLEANING_JOBS.map((job) => (
                      <li
                        key={job.id}
                        className={`flex flex-wrap items-center justify-between gap-2 py-3 ${
                          job.status === 'submitted' ? 'rounded-lg bg-amber-50 px-2' : ''
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block text-[15px] font-extrabold break-words text-neutral-950">
                            {job.propertyName} · {formatDateTime(job.scheduledAt, locale)}
                          </span>
                          <span className="mt-0.5 block text-sm font-semibold text-neutral-600">
                            {job.operatorEmail} · {job.assigneeName} ·{' '}
                            {t('clnCheckedCount', {
                              done: job.checkedCount,
                              total: job.checklistTotal,
                            })}{' '}
                            · {t('clnPhotosTitle')} {job.photoCount}
                          </span>
                        </span>
                        <Badge tone={cleaningTone(job.status)}>
                          {t(CLEANING_STATUS_LABEL_KEYS[job.status])}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                </SectionCard>

                <div className="grid gap-6 xl:grid-cols-2">
                  <SectionCard
                    title={t('dashRecentRequests')}
                    action={
                      <button type="button" onClick={() => setMenu('requests')} className="min-h-11 text-sm font-extrabold text-blue-900 underline underline-offset-4">
                        {t('dashViewAll')}
                      </button>
                    }
                  >
                    <ul className="divide-y divide-neutral-200">
                      {allRequests.slice(0, 5).map(({ operator: op, property: prop, request }) => (
                        <li key={request.id} className="py-3">
                          <button type="button" onClick={() => openProperty(op, prop)} className="flex w-full flex-wrap items-center justify-between gap-2 text-left">
                            <span className="min-w-0">
                              <span className="block truncate text-[15px] font-extrabold text-neutral-950">{request.title}</span>
                              <span className="mt-0.5 block text-sm font-semibold text-neutral-600">
                                {prop.name} · {formatDateTime(request.createdAt, locale)}
                              </span>
                            </span>
                            <Badge tone={requestTone(request.status)}>{requestStatusLabel(request.status)}</Badge>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </SectionCard>

                  <div className="space-y-6">
                    <SectionCard
                      title={t('dashRecentOperators')}
                      action={
                        <button type="button" onClick={() => setMenu('operators')} className="min-h-11 text-sm font-extrabold text-blue-900 underline underline-offset-4">
                          {t('dashViewAll')}
                        </button>
                      }
                    >
                      <ul className="divide-y divide-neutral-200">
                        {recentOperators(SAMPLE_OPERATORS.map((op) => ({ ...op, createdAt: op.joinedAt }))).map((op) => (
                          <li key={op.id} className="py-3">
                            <button type="button" onClick={() => openOperator(op)} className="flex w-full flex-wrap items-center justify-between gap-2 text-left">
                              <span className="min-w-0">
                                <span className="block truncate text-[15px] font-extrabold text-neutral-950">{op.email}</span>
                                <span className="mt-0.5 block text-sm font-semibold text-neutral-600">{formatDate(op.joinedAt, locale)}</span>
                              </span>
                              <Badge tone={subscriptionTone(op.subscription)}>
                                {messageText(locale, `mstSubscription${op.subscription}`)}
                              </Badge>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </SectionCard>

                    <SectionCard
                      title={t('dashSubscriptionDist')}
                      action={
                        <button type="button" onClick={() => setMenu('subscriptions')} className="min-h-11 text-sm font-extrabold text-blue-900 underline underline-offset-4">
                          {t('dashViewAll')}
                        </button>
                      }
                    >
                      <ul className="space-y-3">
                        {(['TRIAL', 'ACTIVE', 'EXPIRED'] as SubscriptionStatus[]).map((status) => (
                          <li key={status} className="flex items-center gap-3">
                            <Badge tone={subscriptionTone(status)}>
                              {messageText(locale, `mstSubscription${status}`)}
                            </Badge>
                            <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-neutral-100">
                              <span
                                className="block h-full rounded-full bg-neutral-800"
                                style={{ width: `${stats.operators ? (distribution[status] / stats.operators) * 100 : 0}%` }}
                              />
                            </span>
                            <span className="w-8 text-right text-[15px] font-extrabold tabular-nums">{distribution[status]}</span>
                          </li>
                        ))}
                      </ul>
                    </SectionCard>
                  </div>
                </div>
              </div>
            )}

            {menu === 'operators' && (
              <div className="space-y-6">
                <SectionCard
                  title={
                    <span className="flex flex-wrap items-center gap-2">
                      {t('dashOperatorsTitle')}
                      <Badge tone="info">{operators.length}</Badge>
                    </span>
                  }
                >
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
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
                  </div>
                  <div className="mt-5">
                    <TableHead columns={[t('dashColOperator'), t('dashColSubscription'), t('dashColProperties'), t('dashColJoined'), t('dashColOpenRequests'), t('dashColStatus')]} />
                    {operators.length === 0 && (
                      <p className="rounded-xl border border-dashed border-neutral-300 px-4 py-8 text-center text-[15px] font-semibold text-neutral-600">
                        {t('mstNoOperators')}
                      </p>
                    )}
                    <ul className="divide-y divide-neutral-200">
                      {operators.map((item) => {
                        const selected = operator?.id === item.id
                        return (
                          <li key={item.id} className={`rounded-xl px-3 py-3 sm:rounded-none sm:px-4 ${selected ? 'bg-blue-50 ring-1 ring-blue-300 ring-inset sm:ring-0' : 'hover:bg-neutral-50'}`}>
                            <div className={`grid items-center gap-x-3 gap-y-2 ${OPERATOR_GRID}`}>
                              <div className="min-w-0">
                                <button type="button" onClick={() => openOperator(item)} aria-current={selected || undefined} className="min-h-11 text-left text-[15px] font-extrabold break-all text-blue-900 underline decoration-blue-300 decoration-2 underline-offset-4 hover:decoration-blue-700">
                                  {item.email}
                                </button>
                                <p className="text-sm font-semibold text-neutral-600">
                                  {item.name} · {item.role === 'master' ? t('mstMaster') : t('mstOperator')}
                                </p>
                              </div>
                              <p>
                                <CellLabel>{t('dashColSubscription')}</CellLabel>
                                <Badge tone={subscriptionTone(item.subscription)}>{messageText(locale, `mstSubscription${item.subscription}`)}</Badge>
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
                              <p>
                                <CellLabel>{t('dashColOpenRequests')}</CellLabel>
                                {(() => {
                                  const open = item.properties.reduce((sum, prop) => sum + unprocessedCount(prop), 0)
                                  return open > 0 ? <Badge tone="danger">{open}</Badge> : <span className="text-[15px] font-bold text-neutral-500 tabular-nums">0</span>
                                })()}
                              </p>
                              <div className="flex flex-wrap items-center gap-2">
                                {item.suspended ? <Badge tone="danger">{t('mstSuspended')}</Badge> : <Badge tone="success">{t('dashNormal')}</Badge>}
                                <button type="button" disabled title={t('mpActionDisabled')} className="min-h-11 rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-bold text-neutral-500 opacity-60">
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

                {operator && (
                  <SectionCard title={<span className="break-all">{t('mpOperatorDetail')}: {operator.email}</span>}>
                    <div className="grid gap-6 lg:grid-cols-2">
                      <div>
                        <dl>
                          <FieldRow label={t('dashRole')}>{operator.role === 'master' ? t('mstMaster') : t('mstOperator')}</FieldRow>
                          <FieldRow label={t('dashColJoined')}>{formatDate(operator.joinedAt, locale)}</FieldRow>
                          <FieldRow label={t('dashNotificationEmail')}>{operator.notificationEmail || t('mstEmailNotSet')}</FieldRow>
                          <FieldRow label={t('dashColStatus')}>
                            {operator.suspended ? <Badge tone="danger">{t('mstSuspended')}</Badge> : <Badge tone="success">{t('dashNormal')}</Badge>}
                          </FieldRow>
                        </dl>
                        <div className="mt-5 rounded-xl bg-neutral-50 p-4">
                          <h3 className="font-extrabold text-neutral-950">{t('mstSubscriptionManual')}</h3>
                          <p className="mt-1 text-sm leading-relaxed text-neutral-600">{t('mstSubscriptionHint')}</p>
                          <dl className="mt-2">
                            <FieldRow label={t('dashSubscriptionStatus')}>
                              <Badge tone={subscriptionTone(operator.subscription)}>{messageText(locale, `mstSubscription${operator.subscription}`)}</Badge>
                            </FieldRow>
                            <FieldRow label={t('mstPropertyLimit')}>{operator.propertyLimit}</FieldRow>
                            {operator.expiresAt && <FieldRow label={t('mstExpiresAt')}>{formatDate(operator.expiresAt, locale)}</FieldRow>}
                          </dl>
                          <button type="button" disabled title={t('mpActionDisabled')} className="mt-3 min-h-11 rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-bold text-neutral-500 opacity-60">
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
                          <p className="mt-3 rounded-xl border border-dashed border-neutral-300 px-4 py-6 text-center text-[15px] font-semibold text-neutral-600">{t('mstNoProperties')}</p>
                        )}
                        <ul className="mt-3 space-y-3">
                          {operator.properties.map((item) => (
                            <li key={item.id} className="rounded-xl border border-neutral-200 bg-white p-4 hover:bg-neutral-50">
                              <button type="button" onClick={() => openProperty(operator, item)} className="min-h-11 text-left text-base font-extrabold break-words text-blue-900 underline decoration-blue-300 decoration-2 underline-offset-4 hover:decoration-blue-700">
                                {item.name}
                              </button>
                              <PropertyBadges property={item} />
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </SectionCard>
                )}
              </div>
            )}

            {menu === 'properties' && (
              <div className="space-y-6">
                <SectionCard title={<span className="flex flex-wrap items-center gap-2">{t('dashPropertiesTitle')}<Badge tone="info">{allProperties.length}</Badge></span>}>
                  <ul className="grid gap-3 md:grid-cols-2">
                    {allProperties.map(({ operator: op, property: prop }) => (
                      <li key={prop.id} className={`rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm ${property?.id === prop.id ? 'border-blue-400 bg-blue-50' : 'border-neutral-200 bg-white hover:bg-neutral-50'}`}>
                        <button type="button" onClick={() => openProperty(op, prop)} className="min-h-11 text-left text-base font-extrabold break-words text-blue-900 underline decoration-blue-300 decoration-2 underline-offset-4 hover:decoration-blue-700">
                          {prop.name}
                        </button>
                        <p className="mt-1 text-sm font-semibold break-all text-neutral-600">{op.email}</p>
                        <PropertyBadges property={prop} />
                      </li>
                    ))}
                  </ul>
                </SectionCard>
                {property && operator && (
                  <SectionCard title={<span className="break-words">{t('mpPropertyDetail')}: {t('mstPropertyMasterView', { name: property.name })}</span>}>
                    <dl className="mb-6 grid gap-2 rounded-xl border border-neutral-200 bg-neutral-50/60 p-4 text-[15px] sm:grid-cols-2">
                      <div className="flex flex-wrap gap-x-2"><dt className="font-bold text-neutral-950">{t('publicOperator')}</dt><dd className="text-neutral-700">{property.operatorName} · {property.operatorPhone}</dd></div>
                      <div className="flex flex-wrap gap-x-2"><dt className="font-bold text-neutral-950">{t('publicAddressLabel')}</dt><dd className="text-neutral-700 break-words">{property.address}</dd></div>
                      <div className="flex flex-wrap gap-x-2"><dt className="font-bold text-neutral-950">{t('checkInTime')} / {t('checkOutTime')}</dt><dd className="text-neutral-700">{t('publicCheckInOut', { checkIn: property.checkInTime, checkOut: property.checkOutTime })}</dd></div>
                      <div className="flex flex-wrap gap-x-2"><dt className="font-bold text-neutral-950">{t('maxGuests')}</dt><dd className="text-neutral-700">{t('publicMaxGuests', { count: property.maxGuests })}</dd></div>
                    </dl>
                    <div className="grid gap-6 lg:grid-cols-2">
                      <div>
                        <h3 className="font-extrabold text-neutral-950">{t('mstContentsTitle', { count: property.guides.length })}</h3>
                        <ul className="mt-3 divide-y divide-neutral-200 rounded-xl border border-neutral-200">
                          {property.guides.map((guide) => (
                            <li key={guide.id} className="px-4 py-3">
                              <p className="text-[15px] font-bold break-words text-neutral-950">
                                {guide.title}
                                <span className="ml-2 text-sm font-semibold text-neutral-500">{messageText(locale, `mstCategories${guide.category}`) || guide.category}</span>
                              </p>
                              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                <Badge tone={guide.visibility === 'public' ? 'success' : 'neutral'}>{guide.visibility === 'public' ? t('mstPublicSetting') : t('mstHidden')}</Badge>
                                <Badge tone={guide.reviewed ? 'info' : 'warning'}>{guide.reviewed ? t('mstReviewed') : t('mstNotReviewed')}</Badge>
                                <button type="button" disabled title={t('mpActionDisabled')} className="ml-auto min-h-11 rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-bold text-neutral-500 opacity-60">{t('mstEdit')}</button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <h3 className="font-extrabold text-neutral-950">{t('mstRecentRequestsTitle', { count: property.requests.length })}</h3>
                        {property.requests.length === 0 && (
                          <p className="mt-3 rounded-xl border border-dashed border-neutral-300 px-4 py-6 text-center text-[15px] font-semibold text-neutral-600">{t('mstNoRequests')}</p>
                        )}
                        <ul className="mt-3 divide-y divide-neutral-200 rounded-xl border border-neutral-200">
                          {property.requests.map((request) => (
                            <li key={request.id} className="px-4 py-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[15px] font-bold break-words text-neutral-950">{request.title}</span>
                                <Badge tone={requestTone(request.status)}>{requestStatusLabel(request.status)}</Badge>
                              </div>
                              <p className="mt-1 text-sm font-semibold text-neutral-600">
                                {messageText(locale, `mstRequestTypes${request.type}`) || request.type} · {formatDateTime(request.createdAt, locale)}
                              </p>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </SectionCard>
                )}
              </div>
            )}

            {menu === 'requests' && (
              <SectionCard title={<span className="flex flex-wrap items-center gap-2">{t('dashRequestsTitle')}<Badge tone="info">{allRequests.length}</Badge></span>}>
                <select
                  value={requestFilter}
                  onChange={(e) => setRequestFilter(e.target.value)}
                  aria-label={t('dashRequestStatusAll')}
                  className="min-h-11 rounded-lg border border-neutral-300 bg-white px-3 py-2.5 text-[15px] font-semibold"
                >
                  <option value="">{t('dashRequestStatusAll')}</option>
                  <option value="received">{t('mpStatusReceived')}</option>
                  <option value="processing">{t('mpStatusProcessing')}</option>
                  <option value="done">{t('mpStatusDone')}</option>
                </select>
                <ul className="mt-4 divide-y divide-neutral-200">
                  {allRequests
                    .filter(({ request }) => !requestFilter || request.status === requestFilter)
                    .map(({ operator: op, property: prop, request }) => (
                      <li key={request.id} className="py-3">
                        <button type="button" onClick={() => openProperty(op, prop)} className="flex w-full flex-wrap items-center justify-between gap-2 text-left">
                          <span className="min-w-0">
                            <span className="block text-[15px] font-extrabold break-words text-neutral-950">{request.title}</span>
                            <span className="mt-0.5 block text-sm font-semibold text-neutral-600">
                              {prop.name} · {op.email} · {formatDateTime(request.createdAt, locale)}
                            </span>
                          </span>
                          <Badge tone={requestTone(request.status)}>{requestStatusLabel(request.status)}</Badge>
                        </button>
                      </li>
                    ))}
                </ul>
              </SectionCard>
            )}

            {menu === 'community' && (
              <MasterCommunity
                previewOverview={{
                  openHelpCount: SAMPLE_HELP_POSTS.length,
                  openMarketCount: SAMPLE_MARKET_POSTS.length,
                  openReportCount: SAMPLE_COMMUNITY_REPORTS.filter(
                    (report) => report.status === 'open',
                  ).length,
                  completedCount: 0,
                  helpPosts: SAMPLE_HELP_POSTS,
                  marketPosts: SAMPLE_MARKET_POSTS,
                  reports: SAMPLE_COMMUNITY_REPORTS,
                }}
              />
            )}

            {menu === 'subscriptions' && (
              <div className="space-y-6">
                <h2 className="text-2xl font-extrabold tracking-tight text-neutral-950">{t('dashSubscriptionsTitle')}</h2>
                {(['ACTIVE', 'TRIAL', 'EXPIRED'] as SubscriptionStatus[]).map((status) => (
                  <SectionCard
                    key={status}
                    title={
                      <span className="flex flex-wrap items-center gap-2">
                        <Badge tone={subscriptionTone(status)}>{messageText(locale, `mstSubscription${status}`)}</Badge>
                        <Badge tone="info">{grouped[status].length}</Badge>
                      </span>
                    }
                  >
                    {grouped[status].length === 0 ? (
                      <p className="text-[15px] font-semibold text-neutral-600">{t('mstNoOperators')}</p>
                    ) : (
                      <ul className="divide-y divide-neutral-200">
                        {grouped[status].map((op) => (
                          <li key={op.id} className="py-3">
                            <button type="button" onClick={() => openOperator(op)} className="flex w-full flex-wrap items-center justify-between gap-2 text-left">
                              <span className="min-w-0">
                                <span className="block truncate text-[15px] font-extrabold text-neutral-950">{op.email}</span>
                                <span className="mt-0.5 block text-sm font-semibold text-neutral-600">
                                  {t('dashProperties')} {op.properties.length} / {op.propertyLimit}
                                </span>
                              </span>
                              {op.expiresAt && (
                                <span className="text-sm font-bold text-neutral-700">
                                  {t('dashExpiresAt')} {formatDate(op.expiresAt, locale)}
                                </span>
                              )}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </SectionCard>
                ))}
              </div>
            )}

            {menu === 'audit' && (
              <div className="space-y-6">
              <LogPurgePanel kind="audit" counts={SAMPLE_LOG_COUNTS} preview />
              <SectionCard title={t('mstAuditLogsTitle', { count: SAMPLE_AUDIT_LOGS.length })}>
                <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200">
                  {SAMPLE_AUDIT_LOGS.map((log) => (
                    <li key={log.id} className="px-4 py-3 text-sm">
                      <span className="font-bold text-neutral-950">{messageText(locale, `mstAuditActions${log.action}`) || log.action}</span>
                      <span className="text-neutral-600"> · {log.target}</span>
                      {log.reason && <span className="mt-0.5 block text-neutral-700">{t('mstReasonLine', { reason: log.reason })}</span>}
                      <span className="mt-0.5 block text-[13px] text-neutral-500">{formatDateTime(log.createdAt, locale)}</span>
                    </li>
                  ))}
                </ul>
              </SectionCard>
              </div>
            )}

            {menu === 'errors' && (
              <div className="space-y-6">
              <LogPurgePanel kind="error" counts={SAMPLE_LOG_COUNTS} preview />
              <LogPurgePanel kind="notification" counts={SAMPLE_LOG_COUNTS} preview />
              <SectionCard title={t('mstErrorLogsTitle', { count: SAMPLE_ERROR_LOGS.length })}>
                <ul className="divide-y divide-red-100 rounded-xl border border-red-200">
                  {SAMPLE_ERROR_LOGS.map((log) => (
                    <li key={log.id} className="px-4 py-3 text-sm">
                      <span className="font-semibold break-words text-neutral-950">{log.message}</span>
                      <span className="mt-0.5 block text-[13px] break-all text-neutral-500">
                        {log.path} · {formatDateTime(log.createdAt, locale)}
                      </span>
                    </li>
                  ))}
                </ul>
              </SectionCard>
              </div>
            )}
          </MasterShell>
        </div>

        <div className="mt-8 flex flex-wrap gap-2">
          <a
            href={adminUrl(window.location.origin)}
            className="inline-flex min-h-11 items-center rounded-lg bg-neutral-900 px-4 py-2 font-bold text-white"
          >
            {t('adminLoginTitle')}
          </a>
          <a
            href={appRootUrl(window.location.origin)}
            className="inline-flex min-h-11 items-center rounded-lg border border-neutral-300 bg-white px-4 py-2 font-bold text-neutral-900 hover:bg-neutral-50"
          >
            {t('adminBackToOperator')}
          </a>
        </div>
      </div>
    </main>
  )

  function PropertyBadges({ property: prop }: { property: PreviewProperty }) {
    const open = unprocessedCount(prop)
    return (
      <div className="mt-2 flex flex-wrap gap-1.5">
        <Badge tone="neutral">{messageText(locale, `mstPropertyTypes${prop.type}`) || prop.type}</Badge>
        <Badge tone={prop.published ? 'success' : 'warning'}>{prop.published ? t('mstPublished') : t('mstUnpublished')}</Badge>
        <Badge tone={prop.active ? 'info' : 'neutral'}>{prop.active ? t('mstActive') : t('mstInactive')}</Badge>
        {open > 0 && <Badge tone="danger">{t('mstUnprocessed', { count: open })}</Badge>}
      </div>
    )
  }
}
