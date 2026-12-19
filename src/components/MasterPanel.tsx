import { friendlyErrorMessage } from '../lib/friendlyError'
import Toast from './Toast'
import NewAlertToast from './NewAlertToast'
import { useNewAlerts } from './useNewAlerts'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  masterGetOperator,
  masterGetProperty,
  masterListAuditLogs,
  masterListErrorLogs,
  masterListOperators,
  masterListProperties,
  masterListRequests,
  masterLogCounts,
  masterPurgeLogs,
  type MasterPropertyListItem,
  type MasterRequestListItem,
  masterSetOperatorSuspension,
  type ErrorLog,
  masterUpdateContent,
  masterUpdateProperty,
  masterUpdateSubscription,
  type MasterOperatorDetail,
  type MasterPropertyDetail,
} from '../lib/api'
import {
  masterAccess,
  validateReason,
  validateSubscription,
  type AuditLog,
  type OperatorSummary,
  type Role,
  type SubscriptionStatus,
} from '../lib/master'
import type { PropertyType } from '../lib/properties'
import { formatDate, formatDateTime } from '../lib/format'
import { useI18n } from '../lib/i18n'
import type { Locale } from '../lib/i18nCore'
import { messageText } from '../lib/messageText'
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
import ListTruncatedNotice from './ListNotice'
import { LIST_LIMIT } from '../lib/listLimit'
import { appRootUrl } from '../lib/basePath'
import PropertyBasicsFields from './PropertyBasicsFields'
import {
  normalizePropertyBasics,
  validatePropertyBasics,
  type PropertyBasics,
} from '../lib/propertyBasics'
import LogPurgePanel from './LogPurgePanel'
import MasterCommunity from './MasterCommunity'
import { AdminAccountsPanel, MigrationStatusPanel } from './AdminOpsPanel'
import type { LogCounts, LogKind } from '../lib/logPurge'
import {
  expiringSoon,
  groupBySubscription,
  recentOperators,
  subscriptionDistribution,
  type MasterMenu,
} from '../lib/masterDashboard'
import { requestTone, subscriptionTone } from '../lib/dashboardTone'

const errorMessage = friendlyErrorMessage

const TYPES: PropertyType[] = ['원룸', '오피스텔', '투룸', '레지던스']


/** lib 검증은 그대로 쓰고, 표시 문구만 locale에 맞춘다. */
function localizedReasonError(reason: string, locale: Locale): string | null {
  return validateReason(reason, locale)
}

function localizedSubscriptionError(
  input: { status: SubscriptionStatus; propertyLimit: number },
  locale: Locale,
): string | null {
  return validateSubscription(input, locale)
}

/**
 * 마스터 화면 M01~M03: 운영자 목록 → 아이디 클릭 → 운영자 상세 → 숙소 상세.
 * 읽기 전용이 기본이고, 수정은 사유 입력 후에만 서버 RPC로 가능하다.
 * 모든 열람·수정은 서버가 audit_logs에 기록한다.
 */
const MENU_LABEL_KEYS = {
  summary: 'dashMenuSummary',
  operators: 'dashMenuOperators',
  properties: 'dashMenuProperties',
  requests: 'dashMenuRequests',
  community: 'dashMenuCommunity',
  subscriptions: 'dashMenuSubscriptions',
  audit: 'dashMenuAudit',
  errors: 'dashMenuErrors',
} as const

export default function MasterPanel({
  role,
  aal,
  demo,
  userId = '',
}: {
  role: Role | null
  aal: string | null
  demo: boolean
  userId?: string
}) {
  const access = demo ? 'not_master' : masterAccess(role, aal)
  const [operators, setOperators] = useState<OperatorSummary[]>([])
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'' | SubscriptionStatus>('')
  const [detail, setDetail] = useState<MasterOperatorDetail | null>(null)
  const [propertyDetail, setPropertyDetail] = useState<MasterPropertyDetail | null>(null)
  const [auditLogs, setAuditLogs] = useState<AuditLog[] | null>(null)
  const [errorLogs, setErrorLogs] = useState<ErrorLog[] | null>(null)
  const { locale, t } = useI18n()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [reason, setReason] = useState('')
  const [menu, setMenu] = useMasterMenu()
  const [requestFilter, setRequestFilter] = useState('')
  const [now] = useState(() => new Date())
  // 전체 숙소·요청은 관리자 전용 목록 RPC로 불러온다(요약도 전체 기준).
  const [allProperties, setAllProperties] = useState<MasterPropertyListItem[]>([])
  const [allRequests, setAllRequests] = useState<MasterRequestListItem[]>([])
  const [openRequestCount, setOpenRequestCount] = useState(0)
  const [totalRequestCount, setTotalRequestCount] = useState(0)
  const [logCounts, setLogCounts] = useState<LogCounts | null>(null)
  const [propertySearch, setPropertySearch] = useState('')
  const [requestSearch, setRequestSearch] = useState('')
  const [loadError, setLoadError] = useState('')
  const [backgroundFailed, setBackgroundFailed] = useState(false)



  const summary = useMemo(() => {
    const distribution = subscriptionDistribution(operators)
    const expiring = expiringSoon(operators, now)
    const suspendedCount = operators.filter((operator) => operator.suspendedAt).length
    return { distribution, expiring, suspendedCount, openRequests: openRequestCount }
  }, [operators, openRequestCount, now])

  const reloadOperators = useCallback(async () => {
    if (access !== 'allowed') return
    setBusy(true)
    try {
      setOperators(await masterListOperators(search, statusFilter))
    } catch (e) {
      setMessage(t('mstLoadOperatorsFailed', { message: errorMessage(e, locale) }))
    } finally {
      setBusy(false)
    }
  }, [access, search, statusFilter, locale, t])

  const reloadLists = useCallback(async () => {
    if (access !== 'allowed') return
    try {
      const [properties, requests] = await Promise.all([
        masterListProperties(),
        masterListRequests(),
      ])
      setAllProperties(properties)
      setAllRequests(requests.requests)
      setOpenRequestCount(requests.openCount)
      setTotalRequestCount(requests.totalCount)
      setLoadError('')
    } catch (e) {
      setLoadError(t('dashReloadFailed', { message: errorMessage(e, locale) }))
    }
  }, [access, locale, t])

  const reloadLogCounts = useCallback(async () => {
    if (access !== 'allowed') return
    try {
      setLogCounts(await masterLogCounts())
    } catch (e) {
      setMessage(t('logCountsFailed', { message: errorMessage(e, locale) }))
    }
  }, [access, locale, t])

  useEffect(() => {
    void reloadOperators()
    void reloadLists()
    // 오류 로그도 처음부터 불러와 새 오류 강조 기준점을 잡는다.
    if (access === 'allowed') {
      masterListErrorLogs(50)
        .then((rows) => { setErrorLogs(rows); setBackgroundFailed(false) })
        .catch(() => setBackgroundFailed(true))
    }
    // 검색 입력마다 다시 부르지 않고 처음 열릴 때만 자동 조회한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access])

  // 새 운영자·요청·오류를 60초마다 확인해 메뉴를 강조한다.
  useEffect(() => {
    if (access !== 'allowed') return
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      void reloadLists()
      masterListOperators('', '')
        .then(setOperators)
        .catch(() => {})
      masterListErrorLogs(50)
        .then((rows) => { setErrorLogs(rows); setBackgroundFailed(false) })
        .catch(() => setBackgroundFailed(true))
    }, 60000)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access])

  const alertItems = useMemo(
    () => ({
      summary: [],
      operators,
      properties: allProperties.map((item) => item.property),
      requests: allRequests.map((item) => item.request),
      community: [],
      subscriptions: [],
      audit: auditLogs ?? [],
      errors: errorLogs ?? [],
    }),
    [operators, allProperties, allRequests, auditLogs, errorLogs],
  )
  const {
    newCounts: masterNewCounts,
    alert: masterAlert,
    dismissAlert: dismissMasterAlert,
  } = useNewAlerts({
    scope: userId ? `admin:${userId}` : '',
    itemsBySection: alertItems,
    activeSection: menu,
    enabled: access === 'allowed' && Boolean(userId),
  })

  // 새로고침으로 감사/오류 메뉴가 복원돼도 데이터가 비지 않게 불러온다.
  useEffect(() => {
    if (access !== 'allowed') return
    if (menu === 'audit' && auditLogs === null) void loadAuditLogs()
    if (menu === 'errors' && errorLogs === null) void loadErrorLogs()
    if ((menu === 'audit' || menu === 'errors') && logCounts === null) {
      void reloadLogCounts()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access, menu])

  if (access === 'not_master') return null

  if (access === 'mfa_required') {
    return (
      <section className="mt-6 rounded-2xl border border-amber-300 border-l-4 bg-amber-50 p-5 shadow-sm">
        <h2 className="text-xl font-extrabold tracking-tight text-neutral-950">{t('mstTitle')}</h2>
        <p className="mt-2 text-[15px] leading-relaxed text-amber-950">{t('mstMfaRequired')}</p>
        <a
          href={`${appRootUrl(window.location.origin)}#mfa-settings`}
          className="mt-3 inline-flex min-h-11 items-center rounded-lg border bg-white px-4 py-2 font-semibold"
        >
          {t('mstGoMfa')}
        </a>
      </section>
    )
  }

  async function openOperator(operatorId: string) {
    setMenu('operators')
    setBusy(true)
    setMessage('')
    setPropertyDetail(null)
    try {
      const loaded = await masterGetOperator(operatorId, reason.trim())
      setDetail(loaded)
    } catch (e) {
      setMessage(t('mstLoadOperatorFailed', { message: errorMessage(e, locale) }))
    } finally {
      setBusy(false)
    }
  }

  async function openProperty(propertyId: string) {
    setMenu('properties')
    setBusy(true)
    setMessage('')
    try {
      const loaded = await masterGetProperty(propertyId, reason.trim())
      setPropertyDetail(loaded)
    } catch (e) {
      setMessage(t('mstLoadPropertyFailed', { message: errorMessage(e, locale) }))
    } finally {
      setBusy(false)
    }
  }

  async function loadErrorLogs() {
    setBusy(true)
    setMessage('')
    try {
      setErrorLogs(await masterListErrorLogs(50))
    } catch (e) {
      setMessage(t('mstLoadErrorLogsFailed', { message: errorMessage(e, locale) }))
    } finally {
      setBusy(false)
    }
  }

  async function toggleSuspension(operator: OperatorSummary) {
    const reasonError = localizedReasonError(reason, locale)
    if (reasonError) {
      setMessage(t('mstSuspensionReasonRequired', { reasonError: reasonError }))
      return
    }
    setBusy(true)
    setMessage('')
    try {
      await masterSetOperatorSuspension({
        operatorId: operator.id,
        suspended: !operator.suspendedAt,
        reason: reason.trim(),
      })
      setMessage(operator.suspendedAt ? t('mstUnsuspendedDone') : t('mstSuspendedDone'))
      await reloadOperators()
    } catch (e) {
      setMessage(t('mstSuspensionFailed', { message: errorMessage(e, locale) }))
    } finally {
      setBusy(false)
    }
  }

  async function loadAuditLogs() {
    setBusy(true)
    setMessage('')
    try {
      setAuditLogs(await masterListAuditLogs(100))
    } catch (e) {
      setMessage(t('mstLoadAuditLogsFailed', { message: errorMessage(e, locale) }))
    } finally {
      setBusy(false)
    }
  }

  async function purgeLogs(kind: LogKind, olderThanDays: number) {
    setBusy(true)
    setMessage('')
    try {
      const deleted = await masterPurgeLogs(kind, olderThanDays)
      const kindLabel = t(
        kind === 'error'
          ? 'logKindError'
          : kind === 'audit'
            ? 'logKindAudit'
            : 'logKindNotification',
      )
      setMessage(t('logPurgeDone', { kind: kindLabel, count: deleted }))
      await reloadLogCounts()
      if (kind === 'error') await loadErrorLogs()
      if (kind === 'audit') await loadAuditLogs()
    } catch (e) {
      setMessage(t('logPurgeFailed', { message: errorMessage(e, locale) }))
      throw e
    } finally {
      setBusy(false)
    }
  }

  function selectMenu(next: MasterMenu) {
    setMenu(next)
    if (next === 'audit' && auditLogs === null) void loadAuditLogs()
    if (next === 'errors' && errorLogs === null) void loadErrorLogs()
    if ((next === 'audit' || next === 'errors') && logCounts === null) {
      void reloadLogCounts()
    }
  }

  const filteredProperties = allProperties.filter(({ operatorEmail, property }) => {
    const keyword = propertySearch.trim().toLowerCase()
    if (!keyword) return true
    return [property.name, operatorEmail, property.publicSlug]
      .join(' ')
      .toLowerCase()
      .includes(keyword)
  })
  const filteredRequests = allRequests.filter(({ propertyName, operatorEmail, request }) => {
    if (requestFilter && request.status !== requestFilter) return false
    const keyword = requestSearch.trim().toLowerCase()
    if (!keyword) return true
    return [request.body, propertyName, operatorEmail]
      .join(' ')
      .toLowerCase()
      .includes(keyword)
  })

  return (
    <section className="mt-6 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 className="text-2xl font-extrabold tracking-tight text-neutral-950">{t('mstTitle')}</h2>
      <p className="mt-2 text-[15px] leading-relaxed text-neutral-600">{t('mstIntro')}</p>
      <Toast message={message} onClose={() => setMessage('')} />
      <NewAlertToast
        alert={masterAlert}
        menuLabel={(section) => t(MENU_LABEL_KEYS[section])}
        onOpen={selectMenu}
        onDismiss={dismissMasterAlert}
      />
      {backgroundFailed && (
        <p role="status" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 break-words">
          {t('backgroundLoadFailed')}
        </p>
      )}
      {loadError && (
        <p role="alert" className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-[15px] font-semibold text-red-950">
          {loadError}
          <button type="button" onClick={() => void reloadLists()} className="min-h-11 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-sm font-bold text-red-900">
            {t('retry')}
          </button>
        </p>
      )}
      <div className="mt-4 flex justify-end">
        <button
          type="button"
          disabled={busy}
          onClick={() => { void reloadOperators(); void reloadLists(); void reloadLogCounts() }}
          className="min-h-11 rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-bold text-neutral-900 hover:bg-neutral-50 disabled:opacity-50"
        >
          {t('dashRefresh')}
        </button>
      </div>
      <div className="mt-5">
      <MasterShell
        menu={menu}
        onMenu={selectMenu}
        title={t('mstTitle')}
        newCounts={masterNewCounts}
        counts={{
          operators: operators.length,
          properties: allProperties.length,
          requests: summary.openRequests,
          errors: logCounts?.errorTotal ?? errorLogs?.length ?? 0,
        }}
      >
      <ListTruncatedNotice count={allProperties.length} limit={LIST_LIMIT} />
      <ListTruncatedNotice count={allRequests.length} limit={LIST_LIMIT} />
      {menu === 'summary' && (
        <div className="space-y-6">
          <div>
            <h3 className="text-2xl font-extrabold tracking-tight text-neutral-950">{t('dashSummaryTitle')}</h3>
            <p className="mt-1 text-[15px] text-neutral-600">{t('dashSummaryHint')}</p>
          </div>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
            <StatCard label={t('dashOperators')} value={operators.length} hint={t('dashOperatorsHint')} onClick={() => selectMenu('operators')} />
            <StatCard label={t('dashProperties')} value={allProperties.length} hint={t('dashPropertiesHint')} onClick={() => selectMenu('properties')} />
            <StatCard label={t('dashPaid')} value={summary.distribution.ACTIVE} hint={t('dashPaidHint')} onClick={() => selectMenu('subscriptions')} />
            <StatCard label={t('dashOpenRequests')} value={summary.openRequests} hint={t('dashOpenRequestsHint')} tone={summary.openRequests > 0 ? 'danger' : 'neutral'} onClick={() => selectMenu('requests')} />
            <StatCard label={t('mstSuspended')} value={summary.suspendedCount} hint={t('dashSuspendedHint')} tone={summary.suspendedCount > 0 ? 'danger' : 'neutral'} onClick={() => selectMenu('operators')} />
          </div>
          <SectionCard title={t('dashAttention')}>
            {summary.openRequests + summary.expiring.length + summary.distribution.EXPIRED + summary.suspendedCount === 0 ? (
              <p className="text-[15px] font-semibold text-neutral-600">{t('dashAttentionNone')}</p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {summary.openRequests > 0 && (
                  <li><button type="button" onClick={() => selectMenu('requests')} className="min-h-11 rounded-full border border-red-300 bg-red-50 px-4 py-2 text-sm font-extrabold text-red-900 hover:bg-red-100">{t('dashAttentionOpen', { count: summary.openRequests })}</button></li>
                )}
                {summary.expiring.length > 0 && (
                  <li><button type="button" onClick={() => selectMenu('subscriptions')} className="min-h-11 rounded-full border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-extrabold text-amber-900 hover:bg-amber-100">{t('dashAttentionExpiring', { count: summary.expiring.length })}</button></li>
                )}
                {summary.distribution.EXPIRED > 0 && (
                  <li><button type="button" onClick={() => selectMenu('subscriptions')} className="min-h-11 rounded-full border border-red-300 bg-red-50 px-4 py-2 text-sm font-extrabold text-red-900 hover:bg-red-100">{t('dashAttentionExpired', { count: summary.distribution.EXPIRED })}</button></li>
                )}
                {summary.suspendedCount > 0 && (
                  <li><button type="button" onClick={() => selectMenu('operators')} className="min-h-11 rounded-full border border-red-300 bg-red-50 px-4 py-2 text-sm font-extrabold text-red-900 hover:bg-red-100">{t('dashAttentionSuspended', { count: summary.suspendedCount })}</button></li>
                )}
              </ul>
            )}
          </SectionCard>
          <div className="grid gap-6 xl:grid-cols-2">
            <SectionCard
              title={t('dashRecentRequests')}
              action={<button type="button" onClick={() => selectMenu('requests')} className="min-h-11 text-sm font-extrabold text-blue-900 underline underline-offset-4">{t('dashViewAll')}</button>}
            >
              {allRequests.length === 0 ? (
                <p className="text-[15px] font-semibold text-neutral-600">{t('dashNoRequestsAll')}</p>
              ) : (
                <ul className="divide-y divide-neutral-200">
                  {allRequests.slice(0, 5).map(({ propertyName, request }) => (
                    <li key={request.id} className="py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="min-w-0">
                          <span className="block truncate text-[15px] font-extrabold text-neutral-950">{request.body}</span>
                          <span className="mt-0.5 block text-sm font-semibold text-neutral-600">{propertyName} · {formatDateTime(request.createdAt, locale)}</span>
                        </span>
                        <Badge tone={requestTone(request.status)}>{messageText(locale, `mstStatus${request.status}`)}</Badge>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
            <div className="space-y-6">
              <SectionCard
                title={t('dashRecentOperators')}
                action={<button type="button" onClick={() => selectMenu('operators')} className="min-h-11 text-sm font-extrabold text-blue-900 underline underline-offset-4">{t('dashViewAll')}</button>}
              >
                <ul className="divide-y divide-neutral-200">
                  {recentOperators(operators).map((operator) => (
                    <li key={operator.id} className="py-3">
                      <button type="button" onClick={() => void openOperator(operator.id)} className="flex w-full flex-wrap items-center justify-between gap-2 text-left">
                        <span className="min-w-0">
                          <span className="block truncate text-[15px] font-extrabold text-neutral-950">{operator.email || operator.displayName || operator.id}</span>
                          <span className="mt-0.5 block text-sm font-semibold text-neutral-600">{formatDate(operator.createdAt, locale)}</span>
                        </span>
                        <Badge tone={subscriptionTone(operator.subscriptionStatus)}>{messageText(locale, `mstSubscription${operator.subscriptionStatus}`)}</Badge>
                      </button>
                    </li>
                  ))}
                </ul>
              </SectionCard>
              <SectionCard
                title={t('dashSubscriptionDist')}
                action={<button type="button" onClick={() => selectMenu('subscriptions')} className="min-h-11 text-sm font-extrabold text-blue-900 underline underline-offset-4">{t('dashViewAll')}</button>}
              >
                <ul className="space-y-3">
                  {(['TRIAL', 'ACTIVE', 'EXPIRED'] as SubscriptionStatus[]).map((status) => (
                    <li key={status} className="flex items-center gap-3">
                      <Badge tone={subscriptionTone(status)}>{messageText(locale, `mstSubscription${status}`)}</Badge>
                      <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-neutral-100">
                        <span className="block h-full rounded-full bg-neutral-800" style={{ width: `${operators.length ? (summary.distribution[status] / operators.length) * 100 : 0}%` }} />
                      </span>
                      <span className="w-8 text-right text-[15px] font-extrabold tabular-nums">{summary.distribution[status]}</span>
                    </li>
                  ))}
                </ul>
              </SectionCard>
            </div>
          </div>
        </div>
      )}

      {menu === 'operators' && (
        <div>

      <div className="mt-6 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('mstSearchPlaceholder')}
          aria-label={t('mstSearchPlaceholder')}
          className="min-h-11 w-full min-w-0 rounded-lg border border-neutral-300 bg-white px-3.5 py-2.5 text-[15px]"
        />
        <select
          value={statusFilter}
          aria-label={t('mstSubscriptionAll')}
          onChange={(e) => setStatusFilter(e.target.value as '' | SubscriptionStatus)}
          className="min-h-11 rounded-lg border border-neutral-300 bg-white px-3 py-2.5 text-[15px] font-semibold"
        >
          <option value="">{t('mstSubscriptionAll')}</option>
          <option value="TRIAL">{t('mstSubscriptionTRIAL')}</option>
          <option value="ACTIVE">{t('mstSubscriptionACTIVE')}</option>
          <option value="EXPIRED">{t('mstSubscriptionEXPIRED')}</option>
        </select>
        <button
          onClick={() => void reloadOperators()}
          disabled={busy}
          className="min-h-11 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        >
          {t('mstSearch')}
        </button>
      </div>
      <label className="mt-4 block text-sm">
        <span className="font-bold text-neutral-800">{t('mstSuspensionReason')}</span>
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={t('mstSuspensionReasonPlaceholder')}
          className="mt-1.5 min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-3.5 py-2.5 text-[15px]"
        />
      </label>

      <div className="mt-6"><AdminAccountsPanel reason={reason} /></div>
      <div className="mt-6">
        <h3 className="flex flex-wrap items-center gap-2 text-lg font-extrabold tracking-tight text-neutral-950">
          {t('dashOperatorsTitle')}
          <Badge tone="info">{operators.length}</Badge>
        </h3>
        <div className="mt-3">
          <TableHead
            columns={[
              t('dashColOperator'),
              t('dashColSubscription'),
              t('dashColProperties'),
              t('dashColJoined'),
              t('dashColOpenRequests'),
              t('dashColStatus'),
            ]}
          />
          {operators.length === 0 && !busy && (
            <p className="rounded-xl border border-dashed border-neutral-300 px-4 py-8 text-center text-[15px] font-semibold text-neutral-600">
              {t('mstNoOperators')}
            </p>
          )}
          <ul className="divide-y divide-neutral-200">
            {operators.map((operator) => {
              const selected = detail?.operator.id === operator.id
              return (
                <li
                  key={operator.id}
                  className={`rounded-xl px-3 py-3 sm:rounded-none sm:px-4 ${
                    selected ? 'bg-blue-50 ring-1 ring-blue-300 ring-inset sm:ring-0' : 'hover:bg-neutral-50'
                  }`}
                >
                  <div className={`grid items-center gap-x-3 gap-y-2 ${OPERATOR_GRID}`}>
                    <div className="min-w-0">
                      <button
                        onClick={() => void openOperator(operator.id)}
                        aria-current={selected || undefined}
                        className="min-h-11 text-left text-[15px] font-extrabold break-all text-blue-900 underline decoration-blue-300 decoration-2 underline-offset-4 hover:decoration-blue-700"
                      >
                        {operator.email || operator.displayName || operator.id}
                      </button>
                      <p className="text-sm font-semibold text-neutral-600">
                        {operator.role === 'master' ? t('mstMaster') : t('mstOperator')}
                      </p>
                    </div>
                    <p>
                      <CellLabel>{t('dashColSubscription')}</CellLabel>
                      <Badge tone={subscriptionTone(operator.subscriptionStatus)}>
                        {messageText(locale, `mstSubscription${operator.subscriptionStatus}`)}
                      </Badge>
                    </p>
                    <p className="text-[15px] font-bold text-neutral-900 tabular-nums">
                      <CellLabel>{t('dashColProperties')}</CellLabel>
                      {operator.propertyCount}
                      <span className="font-semibold text-neutral-500"> / {operator.propertyLimit}</span>
                    </p>
                    <p className="text-[15px] font-semibold text-neutral-700">
                      <CellLabel>{t('dashColJoined')}</CellLabel>
                      {formatDate(operator.createdAt, locale)}
                    </p>
                    <p>
                      <CellLabel>{t('dashColOpenRequests')}</CellLabel>
                      {(() => {
                        const open = allProperties
                          .filter((item) => item.operatorEmail === operator.email)
                          .reduce((sum, item) => sum + item.property.unprocessedRequests, 0)
                        return open > 0 ? (
                          <Badge tone="danger">{open}</Badge>
                        ) : (
                          <span className="text-[15px] font-bold text-neutral-500 tabular-nums">0</span>
                        )
                      })()}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {operator.suspendedAt ? (
                        <Badge tone="danger">{t('mstSuspended')}</Badge>
                      ) : (
                        <Badge tone="success">{t('dashNormal')}</Badge>
                      )}
                      {operator.role !== 'master' && (
                        <button
                          onClick={() => void toggleSuspension(operator)}
                          disabled={busy}
                          className="min-h-11 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-sm font-bold text-red-800 hover:bg-red-50 disabled:opacity-50"
                        >
                          {operator.suspendedAt ? t('mstUnsuspend') : t('mstSuspendOperator')}
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      </div>

      {detail && (
        <OperatorDetail
          detail={detail}
          reason={reason}
          onReasonChange={setReason}
          busy={busy}
          setBusy={setBusy}
          onMessage={setMessage}
          onOpenProperty={(id) => void openProperty(id)}
          onReload={() => void openOperator(detail.operator.id)}
        />
      )}
        </div>
      )}

      {menu === 'properties' && (
        <div className="space-y-6">
          <SectionCard title={<span className="flex flex-wrap items-center gap-2">{t('dashPropertiesTitle')}<Badge tone="info">{filteredProperties.length}</Badge></span>}>
            <input
              value={propertySearch}
              onChange={(e) => setPropertySearch(e.target.value)}
              placeholder={t('dashPropertySearchPlaceholder')}
              aria-label={t('dashPropertySearchPlaceholder')}
              className="mb-4 min-h-11 w-full min-w-0 rounded-lg border border-neutral-300 bg-white px-3.5 py-2.5 text-[15px]"
            />
            {filteredProperties.length === 0 ? (
              <p className="rounded-xl border border-dashed border-neutral-300 px-4 py-8 text-center text-[15px] font-semibold text-neutral-600">{t('dashNoPropertiesAll')}</p>
            ) : (
              <ul className="grid gap-3 md:grid-cols-2">
                {filteredProperties.map(({ operatorEmail, property }) => (
                  <li key={property.id} className={`rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm ${propertyDetail?.property.id === property.id ? 'border-blue-400 bg-blue-50' : 'border-neutral-200 bg-white hover:bg-neutral-50'}`}>
                    <button type="button" onClick={() => void openProperty(property.id)} className="min-h-11 text-left text-base font-extrabold break-words text-blue-900 underline decoration-blue-300 decoration-2 underline-offset-4 hover:decoration-blue-700">
                      {property.name}
                    </button>
                    {operatorEmail && <p className="mt-1 text-sm font-semibold break-all text-neutral-600">{operatorEmail}</p>}
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <Badge tone="neutral">{messageText(locale, `mstPropertyTypes${property.type}`) ?? property.type}</Badge>
                      <Badge tone={property.published ? 'success' : 'warning'}>{property.published ? t('mstPublished') : t('mstUnpublished')}</Badge>
                      <Badge tone={property.isActive ? 'info' : 'neutral'}>{property.isActive ? t('mstActive') : t('mstInactive')}</Badge>
                      {property.unprocessedRequests > 0 && <Badge tone="danger">{t('mstUnprocessed', { count: property.unprocessedRequests })}</Badge>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      )}

      {menu === 'properties' && propertyDetail && (
        <PropertyDetail
          detail={propertyDetail}
          reason={reason}
          onReasonChange={setReason}
          busy={busy}
          setBusy={setBusy}
          onMessage={setMessage}
          onReload={() => void openProperty(propertyDetail.property.id)}
        />
      )}

      {menu === 'requests' && (
        <SectionCard title={<span className="flex flex-wrap items-center gap-2">{t('dashRequestsTitle')}<Badge tone="info">{totalRequestCount}</Badge></span>}>
          <div className="flex flex-wrap gap-2">
          <input
            value={requestSearch}
            onChange={(e) => setRequestSearch(e.target.value)}
            placeholder={t('dashRequestSearchPlaceholder')}
            aria-label={t('dashRequestSearchPlaceholder')}
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-neutral-300 bg-white px-3.5 py-2.5 text-[15px]"
          />
          <select
            value={requestFilter}
            onChange={(e) => setRequestFilter(e.target.value)}
            aria-label={t('dashRequestStatusAll')}
            className="min-h-11 rounded-lg border border-neutral-300 bg-white px-3 py-2.5 text-[15px] font-semibold"
          >
            <option value="">{t('dashRequestStatusAll')}</option>
            <option value="received">{messageText(locale, 'mstStatusReceived')}</option>
            <option value="in_progress">{messageText(locale, 'mstStatusIn_progress')}</option>
            <option value="completed">{messageText(locale, 'mstStatusCompleted')}</option>
          </select>
          </div>
          {filteredRequests.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-neutral-300 px-4 py-8 text-center text-[15px] font-semibold text-neutral-600">
              {allRequests.length === 0 ? t('dashNoRequestsAll') : t('dashNoFilteredRequests')}
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-neutral-200">
              {filteredRequests
                .map(({ propertyName, operatorEmail, request }) => (
                  <li key={request.id} className="py-3">
                    <button type="button" onClick={() => void openProperty(request.propertyId)} className="flex w-full flex-wrap items-center justify-between gap-2 text-left">
                      <span className="min-w-0">
                        <span className="block text-[15px] font-extrabold break-words text-neutral-950">{request.body}</span>
                        <span className="mt-0.5 block text-sm font-semibold text-neutral-600">
                          {propertyName} · {operatorEmail} · {messageText(locale, `mstRequestTypes${request.type}`) ?? request.type} · {formatDateTime(request.createdAt, locale)}
                        </span>
                      </span>
                      <Badge tone={requestTone(request.status)}>{messageText(locale, `mstStatus${request.status}`)}</Badge>
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </SectionCard>
      )}

      {menu === 'community' && <MasterCommunity />}

      {menu === 'subscriptions' && (
        <div className="space-y-6">
          <h3 className="text-2xl font-extrabold tracking-tight text-neutral-950">{t('dashSubscriptionsTitle')}</h3>
          {(['ACTIVE', 'TRIAL', 'EXPIRED'] as SubscriptionStatus[]).map((status) => {
            const group = groupBySubscription(operators)[status]
            return (
              <SectionCard
                key={status}
                title={<span className="flex flex-wrap items-center gap-2"><Badge tone={subscriptionTone(status)}>{messageText(locale, `mstSubscription${status}`)}</Badge><Badge tone="info">{group.length}</Badge></span>}
              >
                {group.length === 0 ? (
                  <p className="text-[15px] font-semibold text-neutral-600">{t('mstNoOperators')}</p>
                ) : (
                  <ul className="divide-y divide-neutral-200">
                    {group.map((operator) => (
                      <li key={operator.id} className="py-3">
                        <button type="button" onClick={() => void openOperator(operator.id)} className="flex w-full flex-wrap items-center justify-between gap-2 text-left">
                          <span className="min-w-0">
                            <span className="block truncate text-[15px] font-extrabold text-neutral-950">{operator.email || operator.displayName || operator.id}</span>
                            <span className="mt-0.5 block text-sm font-semibold text-neutral-600">{t('dashProperties')} {operator.propertyCount} / {operator.propertyLimit}</span>
                          </span>
                          {operator.subscriptionExpiresAt && (
                            <span className="text-sm font-bold text-neutral-700">{t('dashExpiresAt')} {formatDate(operator.subscriptionExpiresAt, locale)}</span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </SectionCard>
            )
          })}
        </div>
      )}

      {menu === 'errors' && (
        <div className="space-y-6">
          <LogPurgePanel kind="error" counts={logCounts} busy={busy} onPurge={purgeLogs} />
          <LogPurgePanel kind="notification" counts={logCounts} busy={busy} onPurge={purgeLogs} />
          <MigrationStatusPanel reason={reason} />
        </div>
      )}
      {menu === 'errors' && errorLogs && (
        <div className="mt-6 rounded-xl bg-red-50 p-4">
          <h3 className="text-lg font-extrabold text-red-950">{t('mstErrorLogsTitle', { count: errorLogs.length })}</h3>
          <ul className="mt-3 divide-y divide-red-100 rounded-xl border border-red-200 bg-white">
            {errorLogs.length === 0 && (
              <li className="text-sm text-neutral-600">{t('mstNoRecords')}</li>
            )}
            {errorLogs.map((log) => (
              <li key={log.id} className="px-4 py-3 text-sm">
                <span className="font-extrabold text-neutral-950">{log.eventType}</span>{' '}
                <span className="font-semibold text-neutral-500">
                  {formatDateTime(log.createdAt, locale)}
                </span>
                <span className="mt-1 block font-semibold break-words text-neutral-900">{log.message}</span>
                <span className="mt-1 block text-[13px] break-all text-neutral-500">
                  {log.path}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {menu === 'audit' && (
        <LogPurgePanel kind="audit" counts={logCounts} busy={busy} onPurge={purgeLogs} />
      )}
      {menu === 'audit' && auditLogs && (
        <div className="mt-6 rounded-xl bg-neutral-50 p-4">
          <h3 className="text-lg font-extrabold text-neutral-950">{t('mstAuditLogsTitle', { count: auditLogs.length })}</h3>
          <ul className="mt-3 divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white">
            {auditLogs.length === 0 && (
              <li className="text-sm text-neutral-600">{t('mstNoRecords')}</li>
            )}
            {auditLogs.map((log) => (
              <li key={log.id} className="px-4 py-3 text-sm">
                <span className="font-semibold">
                  {messageText(locale, `mstAuditActions${log.action}`) ?? log.action}
                </span>{' '}
                <span className="font-semibold text-neutral-500">
                  {formatDateTime(log.createdAt, locale)}
                </span>
                {log.reason && (
                  <span className="mt-1 block break-words">
                    {t('mstReasonLine', { reason: log.reason })}
                  </span>
                )}
                <span className="mt-1 block text-[13px] break-all text-neutral-500">
                  {t('mstTargetLine', { targetType: log.targetType, targetId: log.targetId })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      </MasterShell>
      </div>
    </section>
  )
}

function OperatorDetail({
  detail,
  reason,
  onReasonChange,
  busy,
  setBusy,
  onMessage,
  onOpenProperty,
  onReload,
}: {
  detail: MasterOperatorDetail
  reason: string
  onReasonChange: (value: string) => void
  busy: boolean
  setBusy: (value: boolean) => void
  onMessage: (message: string) => void
  onOpenProperty: (propertyId: string) => void
  onReload: () => void
}) {
  const { locale, t } = useI18n()
  const [status, setStatus] = useState<SubscriptionStatus>(
    detail.subscription?.status ?? 'TRIAL',
  )
  const [propertyLimit, setPropertyLimit] = useState(
    detail.subscription?.propertyLimit ?? 1,
  )
  const [expiresAt, setExpiresAt] = useState(
    detail.subscription?.expiresAt?.slice(0, 10) ?? '',
  )

  async function saveSubscription() {
    const reasonError = localizedReasonError(reason, locale)
    if (reasonError) {
      onMessage(reasonError)
      return
    }
    const error = localizedSubscriptionError({ status, propertyLimit }, locale)
    if (error) {
      onMessage(error)
      return
    }
    setBusy(true)
    try {
      await masterUpdateSubscription({
        operatorId: detail.operator.id,
        status,
        propertyLimit,
        expiresAt: expiresAt ? new Date(`${expiresAt}T23:59:59`).toISOString() : null,
        reason: reason.trim(),
      })
      onMessage(t('mstSubscriptionSaved'))
      onReload()
    } catch (e) {
      onMessage(t('mstSubscriptionSaveFailed', { message: errorMessage(e, locale) }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-8 rounded-2xl border border-neutral-200 bg-neutral-50/60 p-4 sm:p-5">
      <h3 className="text-lg font-extrabold tracking-tight break-all text-neutral-950">
        {detail.operator.email || detail.operator.displayName || detail.operator.id}
      </h3>
      <dl className="mt-3 rounded-xl border border-neutral-200 bg-white px-4 py-1">
        <FieldRow label={t('dashRole')}>
          {detail.operator.role === 'master' ? t('mstMaster') : t('mstOperator')}
        </FieldRow>
        <FieldRow label={t('dashColJoined')}>{formatDate(detail.operator.createdAt, locale)}</FieldRow>
        {detail.settings && (
          <FieldRow label={t('dashNotificationEmail')}>
            {detail.settings.emailNotificationsEnabled
              ? detail.settings.notificationEmail || t('mstEmailNotSet')
              : t('mstNotificationsOff')}
          </FieldRow>
        )}
      </dl>

      <div className="mt-5 rounded-xl border border-neutral-200 bg-white p-4">
        <h4 className="font-extrabold text-neutral-950">{t('mstSubscriptionManual')}</h4>
        <p className="mt-1 text-sm leading-relaxed text-neutral-600">{t('mstSubscriptionHint')}</p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <select
            value={status}
            aria-label={t('mstSubscriptionManual')}
            onChange={(e) => setStatus(e.target.value as SubscriptionStatus)}
            className="min-h-11 rounded-lg border border-neutral-300 bg-white px-3 py-2.5 text-[15px] font-semibold"
          >
            <option value="TRIAL">{t('mstSubscriptionTRIAL')}</option>
            <option value="ACTIVE">{t('mstSubscriptionACTIVE')}</option>
            <option value="EXPIRED">{t('mstSubscriptionEXPIRED')}</option>
          </select>
          <label className="flex items-center gap-2 text-sm font-bold text-neutral-800">
            {t('mstPropertyLimit')}
            <input
              type="number"
              min={0}
              value={propertyLimit}
              onChange={(e) => setPropertyLimit(Number(e.target.value))}
              className="min-h-11 w-24 rounded-lg border border-neutral-300 px-3 py-2.5 text-[15px]"
            />
          </label>
          <label className="flex items-center gap-2 text-sm font-bold text-neutral-800">
            {t('mstExpiresAt')}
            <input
              type="date"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="min-h-11 rounded-lg border border-neutral-300 px-3 py-2.5 text-[15px]"
            />
          </label>
        </div>
        <ReasonInput reason={reason} onReasonChange={onReasonChange} />
        <button
          onClick={() => void saveSubscription()}
          disabled={busy}
          className="mt-3 min-h-11 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        >
          {t('mstSaveSubscription')}
        </button>
      </div>

      <h4 className="mt-6 flex flex-wrap items-center gap-2 font-extrabold text-neutral-950">
        {t('dashProperties')}
        <Badge tone="info">{detail.properties.length}</Badge>
      </h4>
      <ul className="mt-3 space-y-3">
        {detail.properties.length === 0 && (
          <li className="text-sm text-neutral-600">{t('mstNoProperties')}</li>
        )}
        {detail.properties.map((property) => (
          <li key={property.id}>
            <button
              onClick={() => onOpenProperty(property.id)}
              className="w-full rounded-xl border border-neutral-200 bg-white p-4 text-left hover:bg-neutral-50"
            >
              <span className="block text-base font-extrabold break-words text-blue-900 underline decoration-blue-300 decoration-2 underline-offset-4">
                {property.name}
              </span>
              <span className="mt-2 flex flex-wrap gap-1.5">
                <Badge tone="neutral">
                  {messageText(locale, `mstPropertyTypes${property.type}`) ?? property.type}
                </Badge>
                <Badge tone={property.published ? 'success' : 'warning'}>
                  {property.published ? t('mstPublished') : t('mstUnpublished')}
                </Badge>
                <Badge tone={property.isActive ? 'info' : 'neutral'}>
                  {property.isActive ? t('mstActive') : t('mstInactive')}
                </Badge>
                {property.unprocessedRequests > 0 && (
                  <Badge tone="danger">
                    {t('mstUnprocessed', { count: property.unprocessedRequests })}
                  </Badge>
                )}
              </span>
              <span className="mt-2 block text-sm font-semibold break-all text-neutral-600">
                /g/{property.publicSlug}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function ReasonInput({
  reason,
  onReasonChange,
}: {
  reason: string
  onReasonChange: (value: string) => void
}) {
  const { t } = useI18n()
  return (
    <input
      value={reason}
      onChange={(e) => onReasonChange(e.target.value)}
      placeholder={t('mstReasonPlaceholder')}
      aria-label={t('mstReasonPlaceholder')}
      maxLength={500}
      className="mt-3 min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-3.5 py-2.5 text-[15px]"
    />
  )
}

function PropertyDetail({
  detail,
  reason,
  onReasonChange,
  busy,
  setBusy,
  onMessage,
  onReload,
}: {
  detail: MasterPropertyDetail
  reason: string
  onReasonChange: (value: string) => void
  busy: boolean
  setBusy: (value: boolean) => void
  onMessage: (message: string) => void
  onReload: () => void
}) {
  const { locale, t } = useI18n()
  const property = detail.property
  const [name, setName] = useState(property.name)
  const [type, setType] = useState<PropertyType>(property.type)
  const [contactGuide, setContactGuide] = useState(property.contactGuide)
  const [basics, setBasics] = useState<PropertyBasics>(() =>
    normalizePropertyBasics(property.basics),
  )
  const [published, setPublished] = useState(property.published)
  const [isActive, setIsActive] = useState(property.isActive)
  const [editingContentId, setEditingContentId] = useState<string | null>(null)
  const [contentTitle, setContentTitle] = useState('')
  const [contentBody, setContentBody] = useState('')
  const [contentVisibility, setContentVisibility] = useState<'public' | 'private'>(
    'private',
  )

  async function saveProperty() {
    const reasonError = localizedReasonError(reason, locale)
    if (reasonError) {
      onMessage(reasonError)
      return
    }
    const basicsError = validatePropertyBasics(basics, locale)
    if (basicsError) {
      onMessage(basicsError)
      return
    }
    setBusy(true)
    try {
      await masterUpdateProperty({
        propertyId: property.id,
        name,
        type,
        contactGuide,
        coverImageUrl: property.coverImageUrl,
        published,
        isActive,
        basics,
        reason: reason.trim(),
      })
      onMessage(t('mstPropertySaved'))
      onReload()
    } catch (e) {
      onMessage(t('mstPropertySaveFailed', { message: errorMessage(e, locale) }))
    } finally {
      setBusy(false)
    }
  }

  async function saveContent() {
    if (!editingContentId) return
    const reasonError = localizedReasonError(reason, locale)
    if (reasonError) {
      onMessage(reasonError)
      return
    }
    setBusy(true)
    try {
      await masterUpdateContent({
        contentId: editingContentId,
        title: contentTitle,
        body: contentBody,
        visibility: contentVisibility,
        reason: reason.trim(),
      })
      onMessage(t('mstContentSaved'))
      setEditingContentId(null)
      onReload()
    } catch (e) {
      onMessage(t('mstContentSaveFailed', { message: errorMessage(e, locale) }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-8 rounded-2xl border border-neutral-200 bg-neutral-50/60 p-4 sm:p-5">
      <h3 className="text-lg font-extrabold tracking-tight break-words text-neutral-950">
        {t('mstPropertyMasterView', { name: property.name })}
      </h3>
      <p className="mt-1 text-sm font-semibold break-all text-neutral-600">/g/{property.publicSlug}</p>

      <div className="mt-5 space-y-3 rounded-xl border border-neutral-200 bg-white p-4">
        <h4 className="font-extrabold text-neutral-950">{t('mstEditPropertyTitle')}</h4>
        <input
          value={name}
          aria-label={t('mstPropertyNamePlaceholder')}
          onChange={(e) => setName(e.target.value)}
          className="min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-3.5 py-2.5 text-[15px]"
          placeholder={t('mstPropertyNamePlaceholder')}
        />
        <div className="flex flex-wrap gap-2">
          <select
            value={type}
            aria-label={t('propertyType')}
            onChange={(e) => setType(e.target.value as PropertyType)}
            className="min-h-11 rounded-lg border border-neutral-300 bg-white px-3 py-2.5 text-[15px] font-semibold"
          >
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {messageText(locale, `mstPropertyTypes${t}`)}
              </option>
            ))}
          </select>
          <label className="flex min-h-11 items-center gap-2 text-[15px] font-bold text-neutral-800">
            <input
              type="checkbox"
              checked={published}
              onChange={(e) => setPublished(e.target.checked)}
            />
            {t('mstPublish')}
          </label>
          <label className="flex min-h-11 items-center gap-2 text-[15px] font-bold text-neutral-800">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            {t('mstActive')}
          </label>
        </div>
        <input
          value={contactGuide}
          aria-label={t('mstContactGuidePlaceholder')}
          onChange={(e) => setContactGuide(e.target.value)}
          className="min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-3.5 py-2.5 text-[15px]"
          placeholder={t('mstContactGuidePlaceholder')}
        />
        <PropertyBasicsFields value={basics} onChange={setBasics} disabled={busy} />
        <ReasonInput reason={reason} onReasonChange={onReasonChange} />
        <button
          onClick={() => void saveProperty()}
          disabled={busy}
          className="min-h-11 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        >
          {t('mstSavePropertyEdit')}
        </button>
      </div>

      <h4 className="mt-6 font-extrabold text-neutral-950">
        {t('mstContentsTitle', { count: detail.contents.length })}
      </h4>
      <ul className="mt-3 divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white">
        {detail.contents.map((item) => (
          <li key={item.id} className="px-4 py-3">
            <span className="block text-[15px] font-extrabold break-words text-neutral-950">
              {item.title}
              <span className="ml-2 text-sm font-semibold text-neutral-500">
                {messageText(locale, `mstCategories${item.category}`) ?? item.category}
              </span>
            </span>
            <span className="mt-2 flex flex-wrap gap-1.5">
              <Badge tone={item.visibility === 'public' ? 'success' : 'neutral'}>
                {item.visibility === 'public' ? t('mstPublicSetting') : t('mstHidden')}
              </Badge>
              <Badge tone={item.reviewedAt ? 'info' : 'warning'}>
                {item.reviewedAt ? t('mstReviewed') : t('mstNotReviewed')}
              </Badge>
            </span>
            <p className="mt-2 line-clamp-2 text-sm leading-relaxed break-words text-neutral-700">
              {item.body}
            </p>
            {editingContentId === item.id ? (
              <div className="mt-2 space-y-2">
                <input
                  value={contentTitle}
                  aria-label={t('guideTitlePlaceholder')}
                  onChange={(e) => setContentTitle(e.target.value)}
                  className="min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-3.5 py-2.5 text-[15px]"
                />
                <textarea
                  value={contentBody}
                  aria-label={t('guideBodyPlaceholder')}
                  onChange={(e) => setContentBody(e.target.value)}
                  rows={3}
                  className="min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-3.5 py-2.5 text-[15px]"
                />
                <select
                  aria-label={t('mstPublicSetting')}
                  value={contentVisibility}
                  onChange={(e) =>
                    setContentVisibility(e.target.value as 'public' | 'private')
                  }
                  className="min-h-11 rounded-lg border border-neutral-300 bg-white px-3 py-2.5 text-[15px] font-semibold"
                >
                  <option value="private">{t('mstHidden')}</option>
                  <option value="public">{t('mstPublicSetting')}</option>
                </select>
                <ReasonInput reason={reason} onReasonChange={onReasonChange} />
                <div className="flex gap-2">
                  <button
                    onClick={() => void saveContent()}
                    disabled={busy}
                    className="min-h-11 rounded-lg bg-neutral-900 px-3 py-1.5 text-sm font-bold text-white disabled:opacity-50"
                  >
                    {t('mstSaveContentEdit')}
                  </button>
                  <button
                    onClick={() => setEditingContentId(null)}
                    className="min-h-11 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-bold text-neutral-800"
                  >
                    {t('mstCancel')}
                  </button>
                </div>
              </div>
            ) : (
              <button
                onClick={() => {
                  setEditingContentId(item.id)
                  setContentTitle(item.title)
                  setContentBody(item.body)
                  setContentVisibility(item.visibility)
                }}
                className="mt-3 min-h-11 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-bold text-neutral-800 hover:bg-neutral-50"
              >
                {t('mstEdit')}
              </button>
            )}
          </li>
        ))}
      </ul>

      <h4 className="mt-6 font-extrabold text-neutral-950">
        {t('mstRecentRequestsTitle', { count: detail.requests.length })}
      </h4>
      <ul className="mt-3 divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white">
        {detail.requests.length === 0 && (
          <li className="text-sm text-neutral-600">{t('mstNoRequests')}</li>
        )}
        {detail.requests.map((request) => (
          <li key={request.id} className="px-4 py-3 text-sm">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[15px] font-extrabold text-neutral-950">
                {messageText(locale, `mstRequestTypes${request.type}`) ?? request.type}
              </span>
              <Badge tone={requestTone(request.status)}>
                {messageText(locale, `mstStatus${request.status}`)}
              </Badge>
            </span>
            <span className="mt-1 block text-[13px] font-semibold text-neutral-500">
              {formatDateTime(request.createdAt, locale)}
            </span>
            <span className="mt-1 block leading-relaxed break-words text-neutral-800">{request.body}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
