import { friendlyErrorMessage } from '../lib/friendlyError'
import { useCallback, useEffect, useState } from 'react'
import {
  masterGetOperator,
  masterGetProperty,
  masterListAuditLogs,
  masterListErrorLogs,
  masterListOperators,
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
export default function MasterPanel({
  role,
  aal,
  demo,
}: {
  role: Role | null
  aal: string | null
  demo: boolean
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

  useEffect(() => {
    void reloadOperators()
    // 검색 입력마다 다시 부르지 않고 처음 열릴 때만 자동 조회한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access])

  if (access === 'not_master') return null

  if (access === 'mfa_required') {
    return (
      <section className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4">
        <h2 className="font-bold">{t('mstTitle')}</h2>
        <p className="mt-1 text-sm text-amber-900">{t('mstMfaRequired')}</p>
        <a
          href="#mfa-settings"
          className="mt-3 inline-flex min-h-11 items-center rounded-lg border bg-white px-4 py-2 font-semibold"
        >
          {t('mstGoMfa')}
        </a>
      </section>
    )
  }

  async function openOperator(operatorId: string) {
    setBusy(true)
    setMessage('')
    setPropertyDetail(null)
    try {
      setDetail(await masterGetOperator(operatorId, reason.trim()))
    } catch (e) {
      setMessage(t('mstLoadOperatorFailed', { message: errorMessage(e, locale) }))
    } finally {
      setBusy(false)
    }
  }

  async function openProperty(propertyId: string) {
    setBusy(true)
    setMessage('')
    try {
      setPropertyDetail(await masterGetProperty(propertyId, reason.trim()))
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

  return (
    <section className="mt-6 rounded-xl border-2 border-neutral-900 p-4">
      <h2 className="font-bold">{t('mstTitle')}</h2>
      <p className="mt-1 text-sm text-neutral-600">{t('mstIntro')}</p>
      {message && <p className="mt-3 rounded-lg bg-neutral-100 p-3 text-sm">{message}</p>}

      <div className="mt-4 flex flex-wrap gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('mstSearchPlaceholder')}
          className="min-w-0 flex-1 rounded-lg border p-2.5 text-sm"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as '' | SubscriptionStatus)}
          className="rounded-lg border p-2.5 text-sm"
        >
          <option value="">{t('mstSubscriptionAll')}</option>
          <option value="TRIAL">{t('mstSubscriptionTRIAL')}</option>
          <option value="ACTIVE">{t('mstSubscriptionACTIVE')}</option>
          <option value="EXPIRED">{t('mstSubscriptionEXPIRED')}</option>
        </select>
        <button
          onClick={() => void reloadOperators()}
          disabled={busy}
          className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {t('mstSearch')}
        </button>
        <button
          onClick={() => void loadAuditLogs()}
          disabled={busy}
          className="rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50"
        >
          {t('mstAuditLog')}
        </button>
        <button
          onClick={() => void loadErrorLogs()}
          disabled={busy}
          className="rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50"
        >
          {t('mstErrorLog')}
        </button>
      </div>
      <label className="mt-3 block text-sm">
        <span className="font-semibold">{t('mstSuspensionReason')}</span>
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={t('mstSuspensionReasonPlaceholder')}
          className="mt-1 w-full rounded-lg border p-2.5 text-sm"
        />
      </label>

      <ul className="mt-4 space-y-2">
        {operators.length === 0 && !busy && (
          <li className="rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600">
            {t('mstNoOperators')}
          </li>
        )}
        {operators.map((operator) => (
          <li key={operator.id}>
            <button
              onClick={() => void openOperator(operator.id)}
              className="w-full rounded-xl border p-3 text-left"
            >
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-semibold break-all">
                  {operator.email || operator.displayName || operator.id}
                </span>
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">
                  {operator.role === 'master' ? t('mstMaster') : t('mstOperator')}
                </span>
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">
                  {t('mstPropertiesBadge', { subscription: messageText(locale, `mstSubscription${operator.subscriptionStatus}`), count: operator.propertyCount, limit: operator.propertyLimit })}
                </span>
                <span className="text-xs text-neutral-500">
                  {t('mstJoined', { date: formatDate(operator.createdAt, locale) })}
                </span>
                {operator.suspendedAt && (
                  <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">
                    {t('mstSuspended')}
                  </span>
                )}
              </span>
            </button>
            {operator.role !== 'master' && (
              <button
                onClick={() => void toggleSuspension(operator)}
                disabled={busy}
                className="mt-1 min-h-11 rounded-lg border px-3 py-1.5 text-sm font-semibold text-red-700 disabled:opacity-50"
              >
                {operator.suspendedAt ? t('mstUnsuspend') : t('mstSuspendOperator')}
              </button>
            )}
          </li>
        ))}
      </ul>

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

      {propertyDetail && (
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

      {errorLogs && (
        <div className="mt-6">
          <h3 className="font-bold">{t('mstErrorLogsTitle', { count: errorLogs.length })}</h3>
          <ul className="mt-2 space-y-2">
            {errorLogs.length === 0 && (
              <li className="text-sm text-neutral-600">{t('mstNoRecords')}</li>
            )}
            {errorLogs.map((log) => (
              <li key={log.id} className="rounded-lg bg-red-50 p-3 text-sm">
                <span className="font-semibold">{log.eventType}</span>{' '}
                <span className="text-neutral-500">
                  {formatDateTime(log.createdAt, locale)}
                </span>
                <span className="mt-1 block break-words">{log.message}</span>
                <span className="mt-1 block break-all text-xs text-neutral-500">
                  {log.path}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {auditLogs && (
        <div className="mt-6">
          <h3 className="font-bold">{t('mstAuditLogsTitle', { count: auditLogs.length })}</h3>
          <ul className="mt-2 space-y-2">
            {auditLogs.length === 0 && (
              <li className="text-sm text-neutral-600">{t('mstNoRecords')}</li>
            )}
            {auditLogs.map((log) => (
              <li key={log.id} className="rounded-lg bg-neutral-50 p-3 text-sm">
                <span className="font-semibold">
                  {messageText(locale, `mstAuditActions${log.action}`) ?? log.action}
                </span>{' '}
                <span className="text-neutral-500">
                  {formatDateTime(log.createdAt, locale)}
                </span>
                {log.reason && (
                  <span className="mt-1 block break-words">
                    {t('mstReasonLine', { reason: log.reason })}
                  </span>
                )}
                <span className="mt-1 block break-all text-xs text-neutral-500">
                  {t('mstTargetLine', { targetType: log.targetType, targetId: log.targetId })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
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
    <div className="mt-6 rounded-xl border p-4">
      <h3 className="font-bold break-all">
        {detail.operator.email || detail.operator.displayName || detail.operator.id}
      </h3>
      <p className="mt-1 text-sm text-neutral-600">
        {detail.operator.role === 'master' ? t('mstMaster') : t('mstOperator')} ·{' '}
        {t('mstJoined', { date: formatDate(detail.operator.createdAt, locale) })}
        {detail.settings &&
          ` · ${t('mstNotifications', { value: detail.settings.emailNotificationsEnabled
              ? detail.settings.notificationEmail || t('mstEmailNotSet')
              : t('mstNotificationsOff') })}`}
      </p>

      <div className="mt-4 rounded-xl bg-neutral-50 p-3">
        <h4 className="text-sm font-bold">{t('mstSubscriptionManual')}</h4>
        <p className="mt-1 text-xs text-neutral-600">{t('mstSubscriptionHint')}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as SubscriptionStatus)}
            className="rounded-lg border p-2.5 text-sm"
          >
            <option value="TRIAL">{t('mstSubscriptionTRIAL')}</option>
            <option value="ACTIVE">{t('mstSubscriptionACTIVE')}</option>
            <option value="EXPIRED">{t('mstSubscriptionEXPIRED')}</option>
          </select>
          <label className="flex items-center gap-1 text-sm">
            {t('mstPropertyLimit')}
            <input
              type="number"
              min={0}
              value={propertyLimit}
              onChange={(e) => setPropertyLimit(Number(e.target.value))}
              className="w-20 rounded-lg border p-2.5"
            />
          </label>
          <label className="flex items-center gap-1 text-sm">
            {t('mstExpiresAt')}
            <input
              type="date"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="rounded-lg border p-2.5"
            />
          </label>
        </div>
        <ReasonInput reason={reason} onReasonChange={onReasonChange} />
        <button
          onClick={() => void saveSubscription()}
          disabled={busy}
          className="mt-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {t('mstSaveSubscription')}
        </button>
      </div>

      <h4 className="mt-4 text-sm font-bold">
        {t('mstPropertiesTitle', { count: detail.properties.length })}
      </h4>
      <ul className="mt-2 space-y-2">
        {detail.properties.length === 0 && (
          <li className="text-sm text-neutral-600">{t('mstNoProperties')}</li>
        )}
        {detail.properties.map((property) => (
          <li key={property.id}>
            <button
              onClick={() => onOpenProperty(property.id)}
              className="w-full rounded-xl border p-3 text-left"
            >
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-semibold break-words">{property.name}</span>
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">
                  {messageText(locale, `mstPropertyTypes${property.type}`) ?? property.type} ·{' '}
                  {property.published ? t('mstPublished') : t('mstUnpublished')}
                  {property.isActive ? '' : ` · ${t('mstInactive')}`}
                </span>
                {property.unprocessedRequests > 0 && (
                  <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-800">
                    {t('mstUnprocessed', { count: property.unprocessedRequests })}
                  </span>
                )}
              </span>
              <span className="mt-1 block text-sm break-all text-neutral-600">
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
      maxLength={500}
      className="mt-2 w-full rounded-lg border p-2.5 text-sm"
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
    <div className="mt-6 rounded-xl border p-4">
      <h3 className="font-bold break-words">
        {t('mstPropertyMasterView', { name: property.name })}
      </h3>
      <p className="mt-1 text-sm break-all text-neutral-600">/g/{property.publicSlug}</p>

      <div className="mt-4 space-y-2 rounded-xl bg-neutral-50 p-3">
        <h4 className="text-sm font-bold">{t('mstEditPropertyTitle')}</h4>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded-lg border p-2.5 text-sm"
          placeholder={t('mstPropertyNamePlaceholder')}
        />
        <div className="flex flex-wrap gap-2">
          <select
            value={type}
            onChange={(e) => setType(e.target.value as PropertyType)}
            className="rounded-lg border p-2.5 text-sm"
          >
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {messageText(locale, `mstPropertyTypes${t}`)}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1 text-sm">
            <input
              type="checkbox"
              checked={published}
              onChange={(e) => setPublished(e.target.checked)}
            />
            {t('mstPublish')}
          </label>
          <label className="flex items-center gap-1 text-sm">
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
          onChange={(e) => setContactGuide(e.target.value)}
          className="w-full rounded-lg border p-2.5 text-sm"
          placeholder={t('mstContactGuidePlaceholder')}
        />
        <ReasonInput reason={reason} onReasonChange={onReasonChange} />
        <button
          onClick={() => void saveProperty()}
          disabled={busy}
          className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {t('mstSavePropertyEdit')}
        </button>
      </div>

      <h4 className="mt-4 text-sm font-bold">
        {t('mstContentsTitle', { count: detail.contents.length })}
      </h4>
      <ul className="mt-2 space-y-2">
        {detail.contents.map((item) => (
          <li key={item.id} className="rounded-xl border p-3">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-neutral-500">
                {messageText(locale, `mstCategories${item.category}`) ?? item.category}
              </span>
              <span className="font-semibold break-words">{item.title}</span>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">
                {item.visibility === 'public' ? t('mstPublicSetting') : t('mstHidden')} ·{' '}
                {item.reviewedAt ? t('mstReviewed') : t('mstNotReviewed')}
              </span>
            </span>
            <p className="mt-1 line-clamp-2 text-sm break-words text-neutral-600">
              {item.body}
            </p>
            {editingContentId === item.id ? (
              <div className="mt-2 space-y-2">
                <input
                  value={contentTitle}
                  onChange={(e) => setContentTitle(e.target.value)}
                  className="w-full rounded-lg border p-2.5 text-sm"
                />
                <textarea
                  value={contentBody}
                  onChange={(e) => setContentBody(e.target.value)}
                  rows={3}
                  className="w-full rounded-lg border p-2.5 text-sm"
                />
                <select
                  value={contentVisibility}
                  onChange={(e) =>
                    setContentVisibility(e.target.value as 'public' | 'private')
                  }
                  className="rounded-lg border p-2.5 text-sm"
                >
                  <option value="private">{t('mstHidden')}</option>
                  <option value="public">{t('mstPublicSetting')}</option>
                </select>
                <ReasonInput reason={reason} onReasonChange={onReasonChange} />
                <div className="flex gap-2">
                  <button
                    onClick={() => void saveContent()}
                    disabled={busy}
                    className="rounded-lg bg-neutral-900 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {t('mstSaveContentEdit')}
                  </button>
                  <button
                    onClick={() => setEditingContentId(null)}
                    className="rounded-lg border px-3 py-1.5 text-sm"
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
                className="mt-2 rounded-lg border px-3 py-1.5 text-sm"
              >
                {t('mstEdit')}
              </button>
            )}
          </li>
        ))}
      </ul>

      <h4 className="mt-4 text-sm font-bold">
        {t('mstRecentRequestsTitle', { count: detail.requests.length })}
      </h4>
      <ul className="mt-2 space-y-2">
        {detail.requests.length === 0 && (
          <li className="text-sm text-neutral-600">{t('mstNoRequests')}</li>
        )}
        {detail.requests.map((request) => (
          <li key={request.id} className="rounded-lg bg-neutral-50 p-3 text-sm">
            <span className="font-semibold">
              {messageText(locale, `mstStatus${request.status}`)} ·{' '}
              {messageText(locale, `mstRequestTypes${request.type}`) ?? request.type}
            </span>{' '}
            <span className="text-neutral-500">
              {formatDateTime(request.createdAt, locale)}
            </span>
            <span className="mt-1 block break-words">{request.body}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
