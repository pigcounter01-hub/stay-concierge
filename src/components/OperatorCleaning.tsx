import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { friendlyErrorMessage } from '../lib/friendlyError'
import { useI18n } from '../lib/i18n'
import type { MessageKey } from '../lib/i18nCore'
import { formatDateTime } from '../lib/format'
import type { Property } from '../lib/properties'
import {
  CLEANING_STATUSES,
  CLEANING_STATUS_LABEL_KEYS,
  canRevokeCleaningLink,
  checkedCount,
  cleaningCounts,
  cleaningLinkState,
  cleaningTaskUrl,
  cleaningTone,
  defaultCleaningItems,
  isOperatorEditable,
  linkExpiryForChoice,
  parseChecklistText,
  sortCleaningJobs,
  validateChecklistItems,
  validateCleaningJobInput,
  validateRejectReason,
  type CleaningEvent,
  type CleaningJob,
  type CleaningPhoto,
  type CleaningStatus,
  type LinkExpiryChoice,
} from '../lib/cleaning'
import {
  createCleaningJob,
  fetchCleaningEvents,
  fetchCleaningJobs,
  fetchCleaningPhotos,
  fetchCleaningTemplate,
  issueCleaningLink,
  reviewCleaningJob,
  revokeCleaningLink,
  saveCleaningTemplate,
  updateCleaningJob,
} from '../lib/cleaningApi'
import { fetchNotificationLogs, retryNotification } from '../lib/api'
import {
  canRetryNotification,
  dedupeNotifications,
  notificationErrorLabel,
  type NotificationLog,
} from '../lib/notifications'
import { Badge, FieldRow, SectionCard } from './dashboardUi'
import Toast from './Toast'
import ListTruncatedNotice from './ListNotice'
import { CLEANING_LIST_LIMIT } from '../lib/listLimit'

const EVENT_LABEL_KEYS: Record<CleaningEvent['eventType'], MessageKey> = {
  created: 'clnEventCreated',
  updated: 'clnEventUpdated',
  link_issued: 'clnEventLinkIssued',
  link_revoked: 'clnEventLinkRevoked',
  started: 'clnEventStarted',
  submitted: 'clnEventSubmitted',
  confirmed: 'clnEventConfirmed',
  rejected: 'clnEventRejected',
  resumed: 'clnEventResumed',
}

const INPUT_CLASS =
  'min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2.5 text-[15px] text-neutral-950'
const LABEL_CLASS = 'block text-sm font-bold text-neutral-700'

/** ISO 시각을 datetime-local 입력값(기기 시간대)으로 바꾼다. */
function toLocalInputValue(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function defaultScheduledLocal(): string {
  const date = new Date()
  date.setDate(date.getDate() + 1)
  date.setHours(11, 0, 0, 0)
  return toLocalInputValue(date.toISOString())
}

/**
 * 운영자 청소 화면: 일정 등록·템플릿·게시판·상세(링크 발급/폐기, 사진·체크
 * 결과 확인, 확인/반려, 이력). 담당자 연락처는 이 화면에서만 보인다.
 */
export default function OperatorCleaning({
  properties,
  demo,
}: {
  properties: Property[]
  demo: boolean
}) {
  const { locale, t } = useI18n()
  const [jobs, setJobs] = useState<CleaningJob[]>([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState<CleaningStatus | 'all'>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [photos, setPhotos] = useState<CleaningPhoto[]>([])
  const [notifications, setNotifications] = useState<NotificationLog[]>([])
  const [events, setEvents] = useState<CleaningEvent[]>([])
  const [issuedUrl, setIssuedUrl] = useState('')
  const [expiryChoice, setExpiryChoice] = useState<LinkExpiryChoice>('default')
  const [rejectReason, setRejectReason] = useState('')

  // 등록 폼
  const [propertyId, setPropertyId] = useState(properties[0]?.id ?? '')
  const [scheduledLocal, setScheduledLocal] = useState(defaultScheduledLocal)
  const [assigneeName, setAssigneeName] = useState('')
  const [assigneeContact, setAssigneeContact] = useState('')
  const [instructions, setInstructions] = useState('')
  const [checklistText, setChecklistText] = useState(() =>
    defaultCleaningItems(locale).join('\n'),
  )
  const [shareAddress, setShareAddress] = useState(false)
  const [shareAccess, setShareAccess] = useState(false)
  const [templateText, setTemplateText] = useState(() =>
    defaultCleaningItems(locale).join('\n'),
  )

  // 상세 수정 폼
  const [editScheduledLocal, setEditScheduledLocal] = useState('')
  const [editAssigneeName, setEditAssigneeName] = useState('')
  const [editAssigneeContact, setEditAssigneeContact] = useState('')
  const [editInstructions, setEditInstructions] = useState('')
  const [editShareAddress, setEditShareAddress] = useState(false)
  const [editShareAccess, setEditShareAccess] = useState(false)

  const propertyIds = useMemo(() => properties.map((p) => p.id), [properties])
  const propertyName = useCallback(
    (id: string) => properties.find((p) => p.id === id)?.name ?? '',
    [properties],
  )
  const counts = useMemo(() => cleaningCounts(jobs), [jobs])
  const visibleJobs = useMemo(
    () =>
      sortCleaningJobs(
        filter === 'all' ? jobs : jobs.filter((job) => job.status === filter),
      ),
    [jobs, filter],
  )
  const selected = jobs.find((job) => job.id === selectedId) ?? null
  const selectedNotification = selected
    ? notifications.find((n) => n.cleaningJobId === selected.id)
    : undefined

  async function handleRetryNotification(notificationId: string) {
    if (busy) return
    setBusy(true)
    try {
      await retryNotification(notificationId)
      setNotifications((prev) =>
        prev.map((n) =>
          n.id === notificationId
            ? { ...n, status: 'pending' as const, errorMessage: null }
            : n,
        ),
      )
      setMessage(t('oprRetryQueued'))
    } catch (e) {
      setMessage(
        t('oprRetryFailed', { message: friendlyErrorMessage(e, locale) }),
      )
    } finally {
      setBusy(false)
    }
  }

  const reload = useCallback(async () => {
    if (demo || propertyIds.length === 0) {
      setJobs([])
      return
    }
    setLoading(true)
    setLoadError('')
    try {
      const rows = await fetchCleaningJobs(propertyIds)
      setJobs(rows)
      try {
        setNotifications(
          dedupeNotifications(
            await fetchNotificationLogs([], [], rows.map((job) => job.id)),
          ),
        )
      } catch {
        // 청소 알림 마이그레이션(20261219000000) 적용 전이면 표시만 빠진다.
        setNotifications([])
      }
    } catch (e) {
      setLoadError(t('clnLoadFailed', { message: friendlyErrorMessage(e, locale) }))
    } finally {
      setLoading(false)
    }
  }, [demo, propertyIds, t, locale])

  useEffect(() => {
    void reload()
  }, [reload])

  // 숙소를 바꾸면 그 숙소 템플릿(없으면 기본 항목)으로 체크리스트를 채운다.
  useEffect(() => {
    if (!propertyId) return
    let cancelled = false
    const fallback = defaultCleaningItems(locale).join('\n')
    if (demo) {
      setTemplateText(fallback)
      setChecklistText(fallback)
      return
    }
    fetchCleaningTemplate(propertyId)
      .then((template) => {
        if (cancelled) return
        const text = template?.items.length ? template.items.join('\n') : fallback
        setTemplateText(text)
        setChecklistText(text)
      })
      .catch(() => {
        if (!cancelled) {
          setTemplateText(fallback)
          setChecklistText(fallback)
        }
      })
    return () => {
      cancelled = true
    }
    // locale 변경만으로 입력 중인 체크리스트를 덮지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId, demo])

  const openDetail = useCallback(
    async (job: CleaningJob) => {
      setSelectedId(job.id)
      setIssuedUrl('')
      setRejectReason('')
      setPhotos([])
      setEvents([])
      setEditScheduledLocal(toLocalInputValue(job.scheduledAt))
      setEditAssigneeName(job.assigneeName)
      setEditAssigneeContact(job.assigneeContact)
      setEditInstructions(job.instructions)
      setEditShareAddress(job.shareAddress)
      setEditShareAccess(job.shareAccess)
      if (demo) return
      try {
        const [photoRows, eventRows] = await Promise.all([
          fetchCleaningPhotos(job.id),
          fetchCleaningEvents(job.id),
        ])
        setPhotos(photoRows)
        setEvents(eventRows)
      } catch (e) {
        setMessage(t('clnLoadFailed', { message: friendlyErrorMessage(e, locale) }))
      }
    },
    [demo, t, locale],
  )

  async function handleCreate(e: FormEvent) {
    e.preventDefault()
    if (busy || demo) return
    const checklistItems = parseChecklistText(checklistText)
    const scheduledAt = scheduledLocal
      ? new Date(scheduledLocal).toISOString()
      : ''
    const validation = validateCleaningJobInput(
      {
        propertyId,
        scheduledAt,
        assigneeName,
        assigneeContact,
        instructions,
        checklistItems,
      },
      locale,
    )
    if (validation) {
      setMessage(validation)
      return
    }
    setBusy(true)
    setMessage('')
    try {
      const jobId = await createCleaningJob({
        propertyId,
        scheduledAt,
        assigneeName,
        assigneeContact,
        instructions,
        checklistItems,
        shareAddress,
        shareAccess,
      })
      setAssigneeName('')
      setAssigneeContact('')
      setInstructions('')
      setShareAddress(false)
      setShareAccess(false)
      await reload()
      setMessage(t('clnCreated'))
      // 방금 만든 일정을 바로 열어 링크 발급으로 이어지게 한다.
      const rows = await fetchCleaningJobs(propertyIds).catch(() => [])
      const created = rows.find((job) => job.id === jobId)
      if (created) {
        setJobs(rows)
        await openDetail(created)
      }
    } catch (err) {
      setMessage(
        t('clnCreateFailed', { message: friendlyErrorMessage(err, locale) }),
      )
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveTemplate() {
    if (busy || demo || !propertyId) return
    const items = parseChecklistText(templateText)
    const validation = validateChecklistItems(items, locale)
    if (validation) {
      setMessage(validation)
      return
    }
    setBusy(true)
    try {
      await saveCleaningTemplate({ propertyId, items })
      setChecklistText(items.join('\n'))
      setMessage(t('clnTemplateSaved'))
    } catch (err) {
      setMessage(
        t('clnTemplateSaveFailed', { message: friendlyErrorMessage(err, locale) }),
      )
    } finally {
      setBusy(false)
    }
  }

  async function handleIssueLink() {
    if (!selected || busy) return
    setBusy(true)
    setMessage('')
    try {
      const issued = await issueCleaningLink(
        selected.id,
        linkExpiryForChoice(expiryChoice),
      )
      setIssuedUrl(cleaningTaskUrl(window.location.origin, issued.token))
      await reload()
      setMessage(t('clnLinkIssued'))
    } catch (err) {
      setMessage(t('clnActionFailed', { message: friendlyErrorMessage(err, locale) }))
    } finally {
      setBusy(false)
    }
  }

  async function handleCopyLink() {
    if (!issuedUrl) return
    try {
      await navigator.clipboard.writeText(issuedUrl)
      setMessage(t('clnLinkCopied'))
    } catch {
      setMessage(t('clnLinkCopyFailed'))
    }
  }

  async function handleRevokeLink() {
    if (!selected || busy) return
    setBusy(true)
    try {
      await revokeCleaningLink(selected.id)
      setIssuedUrl('')
      await reload()
      setMessage(t('clnLinkRevoked'))
    } catch (err) {
      setMessage(t('clnActionFailed', { message: friendlyErrorMessage(err, locale) }))
    } finally {
      setBusy(false)
    }
  }

  async function handleReview(decision: 'confirmed' | 'rejected') {
    if (!selected || busy) return
    if (decision === 'rejected') {
      const validation = validateRejectReason(rejectReason, locale)
      if (validation) {
        setMessage(validation)
        return
      }
    }
    setBusy(true)
    try {
      await reviewCleaningJob({
        jobId: selected.id,
        decision,
        reason: decision === 'rejected' ? rejectReason : '',
      })
      setRejectReason('')
      await reload()
      const rows = await fetchCleaningJobs(propertyIds).catch(() => [])
      const updated = rows.find((job) => job.id === selected.id)
      if (updated) {
        setJobs(rows)
        await openDetail(updated)
      }
      setMessage(decision === 'confirmed' ? t('clnConfirmedDone') : t('clnRejectedDone'))
    } catch (err) {
      setMessage(t('clnReviewFailed', { message: friendlyErrorMessage(err, locale) }))
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault()
    if (!selected || busy) return
    const scheduledAt = editScheduledLocal
      ? new Date(editScheduledLocal).toISOString()
      : ''
    const validation = validateCleaningJobInput(
      {
        propertyId: selected.propertyId,
        scheduledAt,
        assigneeName: editAssigneeName,
        assigneeContact: editAssigneeContact,
        instructions: editInstructions,
        checklistItems: selected.checklist.map((item) => item.label),
      },
      locale,
    )
    if (validation) {
      setMessage(validation)
      return
    }
    setBusy(true)
    try {
      await updateCleaningJob(selected.id, {
        scheduledAt,
        assigneeName: editAssigneeName,
        assigneeContact: editAssigneeContact,
        instructions: editInstructions,
        shareAddress: editShareAddress,
        shareAccess: editShareAccess,
      })
      await reload()
      setMessage(t('clnEditSaved'))
    } catch (err) {
      setMessage(t('clnEditFailed', { message: friendlyErrorMessage(err, locale) }))
    } finally {
      setBusy(false)
    }
  }

  const linkState = selected ? cleaningLinkState(selected) : 'none'

  return (
    <div className="space-y-6">
      <Toast message={message} onClose={() => setMessage('')} />

      <SectionCard
        title={t('clnTitle')}
        description={t('clnIntro')}
        action={
          <button
            type="button"
            onClick={() => void reload()}
            className="min-h-11 shrink-0 rounded-lg border border-neutral-300 px-3 py-2 text-sm font-bold"
          >
            {t('clnRefresh')}
          </button>
        }
      >
        {demo && (
          <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">
            {t('clnDemoNotice')}
          </p>
        )}
        <ListTruncatedNotice count={jobs.length} limit={CLEANING_LIST_LIMIT} />
        {loadError && (
          <div className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-900">
            <p>{loadError}</p>
            <button
              type="button"
              onClick={() => void reload()}
              className="mt-2 min-h-11 rounded-lg border border-red-300 px-3 py-1.5 font-bold"
            >
              {t('retry')}
            </button>
          </div>
        )}
        {loading && (
          <div aria-busy="true">
            <div className="h-20 animate-pulse rounded-xl bg-neutral-100" />
            <p className="mt-2 text-sm text-neutral-700">{t('loading')}</p>
          </div>
        )}

        <form onSubmit={handleCreate} className="mt-2 grid gap-4 sm:grid-cols-2">
          <h3 className="text-base font-extrabold text-neutral-950 sm:col-span-2">
            {t('clnNewJob')}
          </h3>
          <label className={LABEL_CLASS}>
            {t('clnProperty')}
            <select
              value={propertyId}
              onChange={(e) => setPropertyId(e.target.value)}
              className={`${INPUT_CLASS} mt-1.5`}
              disabled={demo}
            >
              {properties.map((property) => (
                <option key={property.id} value={property.id}>
                  {property.name}
                </option>
              ))}
            </select>
          </label>
          <label className={LABEL_CLASS}>
            {t('clnScheduledAt')}
            <input
              type="datetime-local"
              value={scheduledLocal}
              onChange={(e) => setScheduledLocal(e.target.value)}
              className={`${INPUT_CLASS} mt-1.5`}
              disabled={demo}
              required
            />
          </label>
          <label className={LABEL_CLASS}>
            {t('clnAssigneeName')}
            <input
              value={assigneeName}
              onChange={(e) => setAssigneeName(e.target.value)}
              placeholder={t('clnAssigneeNamePlaceholder')}
              maxLength={100}
              className={`${INPUT_CLASS} mt-1.5`}
              disabled={demo}
            />
          </label>
          <label className={LABEL_CLASS}>
            {t('clnAssigneeContact')}
            <input
              value={assigneeContact}
              onChange={(e) => setAssigneeContact(e.target.value)}
              placeholder={t('clnAssigneeContactPlaceholder')}
              maxLength={100}
              className={`${INPUT_CLASS} mt-1.5`}
              disabled={demo}
            />
            <span className="mt-1 block text-[13px] font-semibold text-neutral-500">
              {t('clnContactHint')}
            </span>
          </label>
          <label className={`${LABEL_CLASS} sm:col-span-2`}>
            {t('clnInstructions')}
            <textarea
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder={t('clnInstructionsPlaceholder')}
              rows={2}
              maxLength={2000}
              className={`${INPUT_CLASS} mt-1.5`}
              disabled={demo}
            />
          </label>
          <label className={`${LABEL_CLASS} sm:col-span-2`}>
            {t('clnChecklist')}
            <textarea
              value={checklistText}
              onChange={(e) => setChecklistText(e.target.value)}
              rows={6}
              className={`${INPUT_CLASS} mt-1.5`}
              disabled={demo}
            />
            <span className="mt-1 block text-[13px] font-semibold text-neutral-500">
              {t('clnChecklistHint')}
            </span>
          </label>
          <label className="flex items-start gap-2.5 rounded-xl border border-neutral-200 px-3.5 py-3 text-sm">
            <input
              type="checkbox"
              checked={shareAddress}
              onChange={(e) => setShareAddress(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0"
              disabled={demo}
            />
            <span>
              <span className="font-bold text-neutral-950">{t('clnShareAddress')}</span>
              <span className="mt-0.5 block text-neutral-600">
                {t('clnShareAddressHint')}
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2.5 rounded-xl border border-neutral-200 px-3.5 py-3 text-sm">
            <input
              type="checkbox"
              checked={shareAccess}
              onChange={(e) => setShareAccess(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0"
              disabled={demo}
            />
            <span>
              <span className="font-bold text-neutral-950">{t('clnShareAccess')}</span>
              <span className="mt-0.5 block text-neutral-600">
                {t('clnShareAccessHint')}
              </span>
            </span>
          </label>
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={busy || demo || properties.length === 0}
              className="min-h-11 w-full rounded-lg bg-neutral-900 px-4 py-2.5 font-bold text-white disabled:opacity-50 sm:w-auto"
            >
              {busy ? t('clnCreating') : t('clnCreate')}
            </button>
          </div>
        </form>

        <details className="mt-6 rounded-xl border border-neutral-200 px-4 py-3">
          <summary className="min-h-11 cursor-pointer py-2 text-[15px] font-extrabold text-neutral-950">
            {t('clnTemplateTitle')}
          </summary>
          <p className="text-sm text-neutral-600">{t('clnTemplateHint')}</p>
          <label className={`${LABEL_CLASS} mt-3`}>
            {t('clnChecklist')}
            <textarea
              value={templateText}
              onChange={(e) => setTemplateText(e.target.value)}
              rows={6}
              className={`${INPUT_CLASS} mt-1.5`}
              disabled={demo}
            />
          </label>
          <button
            type="button"
            onClick={() => void handleSaveTemplate()}
            disabled={busy || demo || !propertyId}
            className="mt-3 min-h-11 rounded-lg border border-neutral-300 px-4 py-2 font-bold disabled:opacity-50"
          >
            {t('clnTemplateSave')}
          </button>
        </details>
      </SectionCard>

      <SectionCard title={t('clnBoardTitle')}>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('clnBoardTitle')}>
          <button
            type="button"
            onClick={() => setFilter('all')}
            aria-pressed={filter === 'all'}
            className={`min-h-11 rounded-full px-3.5 py-2 text-sm font-bold ${
              filter === 'all'
                ? 'bg-neutral-900 text-white'
                : 'bg-neutral-100 text-neutral-700'
            }`}
          >
            {t('clnFilterAll')} {jobs.length}
          </button>
          {CLEANING_STATUSES.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setFilter(status)}
              aria-pressed={filter === status}
              className={`min-h-11 rounded-full px-3.5 py-2 text-sm font-bold ${
                filter === status
                  ? 'bg-neutral-900 text-white'
                  : status === 'submitted' && counts[status] > 0
                    ? 'bg-amber-100 text-amber-950 ring-1 ring-amber-300'
                    : 'bg-neutral-100 text-neutral-700'
              }`}
            >
              {t(CLEANING_STATUS_LABEL_KEYS[status])} {counts[status]}
            </button>
          ))}
        </div>

        {!loading && visibleJobs.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-neutral-300 px-4 py-8 text-center">
            <p className="text-[15px] font-bold text-neutral-700">{t('clnEmpty')}</p>
            <p className="mt-1 text-sm text-neutral-500">{t('clnEmptyHint')}</p>
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-neutral-200">
            {visibleJobs.map((job) => (
              <li key={job.id}>
                <button
                  type="button"
                  onClick={() => void openDetail(job)}
                  aria-current={selectedId === job.id ? 'true' : undefined}
                  className={`flex w-full flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-3 text-left ${
                    selectedId === job.id ? 'bg-neutral-50 ring-1 ring-neutral-300' : ''
                  } ${job.status === 'submitted' ? 'bg-amber-50' : ''}`}
                >
                  <span className="min-w-0">
                    <span className="block text-[15px] font-extrabold break-words text-neutral-950">
                      {propertyName(job.propertyId)} ·{' '}
                      {formatDateTime(job.scheduledAt, locale)}
                    </span>
                    <span className="mt-0.5 block text-sm font-semibold text-neutral-600">
                      {job.assigneeName || t('clnAssigneeUnassigned')} ·{' '}
                      {t('clnCheckedCount', {
                        done: checkedCount(job.checklist),
                        total: job.checklist.length,
                      })}
                      {job.submittedAt
                        ? ` · ${t('clnSubmittedAt', {
                            time: formatDateTime(job.submittedAt, locale),
                          })}`
                        : ''}
                    </span>
                  </span>
                  <Badge tone={cleaningTone(job.status)}>
                    {t(CLEANING_STATUS_LABEL_KEYS[job.status])}
                  </Badge>
                </button>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      {selected && (
        <SectionCard
          title={`${t('clnDetailTitle')} · ${propertyName(selected.propertyId)}`}
          action={
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="min-h-11 shrink-0 rounded-lg border border-neutral-300 px-3 py-2 text-sm font-bold"
            >
              {t('clnCloseDetail')}
            </button>
          }
        >
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={cleaningTone(selected.status)}>
              {t(CLEANING_STATUS_LABEL_KEYS[selected.status])}
            </Badge>
            <span className="text-sm font-semibold text-neutral-600">
              {formatDateTime(selected.scheduledAt, locale)}
            </span>
          </div>

          <dl className="mt-3">
            <FieldRow label={t('clnAssigneeName')}>
              {selected.assigneeName || t('clnAssigneeUnassigned')}
            </FieldRow>
            <FieldRow label={t('clnAssigneeContact')}>
              {selected.assigneeContact || '—'}
            </FieldRow>
            <FieldRow label={t('clnShareAddress')}>
              {selected.shareAddress ? t('clnShareOn') : t('clnShareOff')}
            </FieldRow>
            <FieldRow label={t('clnShareAccess')}>
              {selected.shareAccess ? t('clnShareOn') : t('clnShareOff')}
            </FieldRow>
            {selected.instructions && (
              <FieldRow label={t('clnInstructions')}>{selected.instructions}</FieldRow>
            )}
            {selected.reviewReason && (
              <FieldRow label={t('clnRejectReason')}>{selected.reviewReason}</FieldRow>
            )}
            {selectedNotification && (
              <FieldRow label={t('clnEmailNotification')}>
                <span>
                  {t(
                    selectedNotification.status === 'sent'
                      ? 'oprNotificationStatusSent'
                      : selectedNotification.status === 'failed'
                        ? 'oprNotificationStatusFailed'
                        : selectedNotification.status === 'sending'
                          ? 'oprNotificationStatusSending'
                          : 'oprNotificationStatusPending',
                  )}
                  {selectedNotification.status === 'failed' &&
                  selectedNotification.errorMessage
                    ? ` · ${notificationErrorLabel(selectedNotification.errorMessage, locale)}`
                    : ''}
                </span>
                {canRetryNotification(selectedNotification) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleRetryNotification(selectedNotification.id)
                    }
                    className="ml-2 min-h-11 rounded-lg border border-neutral-300 px-3 py-2 text-sm font-bold disabled:opacity-50"
                  >
                    {t('oprResendNotification')}
                  </button>
                )}
              </FieldRow>
            )}
          </dl>

          <h3 className="mt-6 text-base font-extrabold text-neutral-950">
            {t('clnLinkTitle')}
          </h3>
          <p className="mt-1 text-sm text-neutral-600">{t('clnLinkHint')}</p>
          <p className="mt-2 text-sm font-bold text-neutral-800">
            {linkState === 'none' && t('clnLinkNone')}
            {linkState === 'active' &&
              selected.linkExpiresAt &&
              t('clnLinkActiveUntil', {
                time: formatDateTime(selected.linkExpiresAt, locale),
              })}
            {linkState === 'expired' && t('clnLinkExpired')}
            {linkState === 'revoked' && t('clnLinkRevokedState')}
          </p>
          {(selected.status !== 'confirmed' || canRevokeCleaningLink(selected)) && (
            <div className="mt-3 flex flex-wrap items-end gap-2">
              {selected.status !== 'confirmed' && (
                <>
              <label className={LABEL_CLASS}>
                {t('clnExpiryLabel')}
                <select
                  value={expiryChoice}
                  onChange={(e) => setExpiryChoice(e.target.value as LinkExpiryChoice)}
                  className={`${INPUT_CLASS} mt-1.5 w-auto`}
                >
                  <option value="default">{t('clnExpiryDefault')}</option>
                  <option value="1d">{t('clnExpiry1d')}</option>
                  <option value="3d">{t('clnExpiry3d')}</option>
                  <option value="7d">{t('clnExpiry7d')}</option>
                  <option value="14d">{t('clnExpiry14d')}</option>
                </select>
              </label>
              <button
                type="button"
                onClick={() => void handleIssueLink()}
                disabled={busy}
                className="min-h-11 rounded-lg bg-neutral-900 px-4 py-2.5 font-bold text-white disabled:opacity-50"
              >
                {linkState === 'none' ? t('clnLinkIssue') : t('clnLinkReissue')}
              </button>
                </>
              )}
              {canRevokeCleaningLink(selected) && (
                <button
                  type="button"
                  onClick={() => void handleRevokeLink()}
                  disabled={busy}
                  className="min-h-11 rounded-lg border border-red-300 px-4 py-2.5 font-bold text-red-800 disabled:opacity-50"
                >
                  {t('clnLinkRevoke')}
                </button>
              )}
            </div>
          )}
          {issuedUrl && (
            <div className="mt-3 flex flex-wrap gap-2">
              <input
                readOnly
                value={issuedUrl}
                aria-label={t('clnLinkTitle')}
                onFocus={(e) => e.target.select()}
                className={`${INPUT_CLASS} min-w-0 flex-1 text-sm break-all`}
              />
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="min-h-11 shrink-0 rounded-lg border border-neutral-300 px-4 py-2.5 font-bold"
              >
                {t('clnLinkCopy')}
              </button>
            </div>
          )}

          <h3 className="mt-6 text-base font-extrabold text-neutral-950">
            {t('clnChecklistResult')} ·{' '}
            {t('clnCheckedCount', {
              done: checkedCount(selected.checklist),
              total: selected.checklist.length,
            })}
          </h3>
          <ul className="mt-2 space-y-1.5">
            {selected.checklist.map((item, index) => (
              <li
                key={`${index}-${item.label}`}
                className="flex items-start gap-2 text-[15px]"
              >
                <span aria-hidden="true">{item.done ? '☑' : '☐'}</span>
                <span className={item.done ? 'text-neutral-900' : 'text-neutral-500'}>
                  {item.label}
                </span>
              </li>
            ))}
          </ul>

          <h3 className="mt-6 text-base font-extrabold text-neutral-950">
            {t('clnMemoFromCleaner')}
          </h3>
          <p className="mt-1 text-[15px] whitespace-pre-wrap text-neutral-800">
            {selected.cleanerMemo || t('clnNoMemo')}
          </p>

          <h3 className="mt-6 text-base font-extrabold text-neutral-950">
            {t('clnPhotosTitle')}
          </h3>
          {photos.length === 0 ? (
            <p className="mt-1 text-sm font-semibold text-neutral-500">
              {t('clnNoPhotos')}
            </p>
          ) : (
            (['before', 'after'] as const).map((kind) => {
              const kindPhotos = photos.filter((photo) => photo.kind === kind)
              if (kindPhotos.length === 0) return null
              return (
                <div key={kind} className="mt-3">
                  <p className="text-sm font-extrabold text-neutral-700">
                    {kind === 'before' ? t('clnPhotoBefore') : t('clnPhotoAfter')} (
                    {kindPhotos.length})
                  </p>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {kindPhotos.map((photo) =>
                      photo.signedUrl ? (
                        <a
                          key={photo.id}
                          href={photo.signedUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="block overflow-hidden rounded-xl border border-neutral-200"
                        >
                          <img
                            src={photo.signedUrl}
                            alt={photo.fileName}
                            loading="lazy"
                            className="aspect-square w-full object-cover"
                          />
                        </a>
                      ) : (
                        <span
                          key={photo.id}
                          className="flex aspect-square items-center justify-center rounded-xl border border-neutral-200 px-2 text-center text-sm text-neutral-500"
                        >
                          {photo.fileName}
                        </span>
                      ),
                    )}
                  </div>
                </div>
              )
            })
          )}

          {selected.status === 'submitted' && (
            <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 px-4 py-4">
              <h3 className="text-base font-extrabold text-neutral-950">
                {t('clnReviewTitle')}
              </h3>
              <label className={`${LABEL_CLASS} mt-3`}>
                {t('clnRejectReason')}
                <textarea
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder={t('clnRejectReasonPlaceholder')}
                  rows={2}
                  maxLength={1000}
                  className={`${INPUT_CLASS} mt-1.5`}
                />
              </label>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleReview('confirmed')}
                  disabled={busy}
                  className="min-h-11 rounded-lg bg-neutral-900 px-4 py-2.5 font-bold text-white disabled:opacity-50"
                >
                  {t('clnConfirm')}
                </button>
                <button
                  type="button"
                  onClick={() => void handleReview('rejected')}
                  disabled={busy}
                  className="min-h-11 rounded-lg border border-red-300 bg-white px-4 py-2.5 font-bold text-red-800 disabled:opacity-50"
                >
                  {t('clnReject')}
                </button>
              </div>
            </div>
          )}

          {isOperatorEditable(selected.status) && (
            <details className="mt-6 rounded-xl border border-neutral-200 px-4 py-3">
              <summary className="min-h-11 cursor-pointer py-2 text-[15px] font-extrabold text-neutral-950">
                {t('clnEditTitle')}
              </summary>
              <form onSubmit={handleSaveEdit} className="grid gap-4 sm:grid-cols-2">
                <label className={LABEL_CLASS}>
                  {t('clnScheduledAt')}
                  <input
                    type="datetime-local"
                    value={editScheduledLocal}
                    onChange={(e) => setEditScheduledLocal(e.target.value)}
                    className={`${INPUT_CLASS} mt-1.5`}
                    required
                  />
                </label>
                <label className={LABEL_CLASS}>
                  {t('clnAssigneeName')}
                  <input
                    value={editAssigneeName}
                    onChange={(e) => setEditAssigneeName(e.target.value)}
                    maxLength={100}
                    className={`${INPUT_CLASS} mt-1.5`}
                  />
                </label>
                <label className={LABEL_CLASS}>
                  {t('clnAssigneeContact')}
                  <input
                    value={editAssigneeContact}
                    onChange={(e) => setEditAssigneeContact(e.target.value)}
                    maxLength={100}
                    className={`${INPUT_CLASS} mt-1.5`}
                  />
                </label>
                <label className={LABEL_CLASS}>
                  {t('clnInstructions')}
                  <input
                    value={editInstructions}
                    onChange={(e) => setEditInstructions(e.target.value)}
                    maxLength={2000}
                    className={`${INPUT_CLASS} mt-1.5`}
                  />
                </label>
                <label className="flex items-center gap-2.5 text-sm font-bold">
                  <input
                    type="checkbox"
                    checked={editShareAddress}
                    onChange={(e) => setEditShareAddress(e.target.checked)}
                    className="h-5 w-5"
                  />
                  {t('clnShareAddress')}
                </label>
                <label className="flex items-center gap-2.5 text-sm font-bold">
                  <input
                    type="checkbox"
                    checked={editShareAccess}
                    onChange={(e) => setEditShareAccess(e.target.checked)}
                    className="h-5 w-5"
                  />
                  {t('clnShareAccess')}
                </label>
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="min-h-11 rounded-lg border border-neutral-300 px-4 py-2.5 font-bold disabled:opacity-50"
                  >
                    {t('clnSaveEdit')}
                  </button>
                </div>
              </form>
            </details>
          )}

          <h3 className="mt-6 text-base font-extrabold text-neutral-950">
            {t('clnHistoryTitle')}
          </h3>
          {events.length === 0 ? (
            <p className="mt-1 text-sm font-semibold text-neutral-500">
              {t('clnNoHistory')}
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-neutral-100">
              {events.map((event, index) => (
                <li key={index} className="py-2 text-sm">
                  <span className="font-bold text-neutral-950">
                    {t(EVENT_LABEL_KEYS[event.eventType])}
                  </span>
                  {event.message && (
                    <span className="text-neutral-700"> · {event.message}</span>
                  )}
                  <span className="mt-0.5 block text-[13px] text-neutral-500">
                    {formatDateTime(event.createdAt, locale)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      )}
    </div>
  )
}
