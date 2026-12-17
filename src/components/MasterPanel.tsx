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
  AUDIT_ACTION_LABELS,
  SUBSCRIPTION_LABELS,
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
import { STATUS_LABELS } from '../lib/requests'

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : '알 수 없는 오류가 발생했어요.'
}

const TYPES: PropertyType[] = ['원룸', '오피스텔', '투룸', '레지던스']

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
  const { locale } = useI18n()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [reason, setReason] = useState('')

  const reloadOperators = useCallback(async () => {
    if (access !== 'allowed') return
    setBusy(true)
    try {
      setOperators(await masterListOperators(search, statusFilter))
    } catch (e) {
      setMessage(`운영자 목록을 불러오지 못했어요: ${errorMessage(e)}`)
    } finally {
      setBusy(false)
    }
  }, [access, search, statusFilter])

  useEffect(() => {
    void reloadOperators()
    // 검색 입력마다 다시 부르지 않고 처음 열릴 때만 자동 조회한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access])

  if (access === 'not_master') return null

  if (access === 'mfa_required') {
    return (
      <section className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4">
        <h2 className="font-bold">마스터 관리</h2>
        <p className="mt-1 text-sm text-amber-900">
          마스터 계정이지만 MFA(2단계 인증)가 완료되지 않아 마스터 화면을 열 수
          없어요. 아래 인증 앱 등록에서 TOTP를 등록하고 다시 로그인해 주세요.
          서버도 MFA 미충족 세션의 마스터 조회를 차단합니다.
        </p>
        <a
          href="#mfa-settings"
          className="mt-3 inline-flex min-h-11 items-center rounded-lg border bg-white px-4 py-2 font-semibold"
        >
          인증 앱 등록으로 이동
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
      setMessage(`운영자 상세를 불러오지 못했어요: ${errorMessage(e)}`)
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
      setMessage(`숙소 상세를 불러오지 못했어요: ${errorMessage(e)}`)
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
      setMessage(`오류 로그를 불러오지 못했어요: ${errorMessage(e)}`)
    } finally {
      setBusy(false)
    }
  }

  async function toggleSuspension(operator: OperatorSummary) {
    const reasonError = validateReason(reason)
    if (reasonError) {
      setMessage(`정지·해제에는 사유가 필요해요. ${reasonError} 아래 상세의 사유 칸에 입력해 주세요.`)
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
      setMessage(
        operator.suspendedAt
          ? '운영자 정지를 해제했어요. 감사 로그에 기록됐습니다.'
          : '운영자를 정지했어요. 공개 안내와 접수가 중단되고 감사 로그에 기록됐습니다.',
      )
      await reloadOperators()
    } catch (e) {
      setMessage(`정지 상태를 바꾸지 못했어요: ${errorMessage(e)}`)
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
      setMessage(`감사 로그를 불러오지 못했어요: ${errorMessage(e)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-6 rounded-xl border-2 border-neutral-900 p-4">
      <h2 className="font-bold">마스터 관리</h2>
      <p className="mt-1 text-sm text-neutral-600">
        읽기 전용이 기본입니다. 운영자·숙소 열람과 모든 수정은 감사 로그에
        기록되고, 수정할 때는 사유가 필요합니다.
      </p>
      {message && <p className="mt-3 rounded-lg bg-neutral-100 p-3 text-sm">{message}</p>}

      <div className="mt-4 flex flex-wrap gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="운영자 이메일·이름·아이디 검색"
          className="min-w-0 flex-1 rounded-lg border p-2.5 text-sm"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as '' | SubscriptionStatus)}
          className="rounded-lg border p-2.5 text-sm"
        >
          <option value="">구독 전체</option>
          <option value="TRIAL">체험</option>
          <option value="ACTIVE">유료</option>
          <option value="EXPIRED">만료</option>
        </select>
        <button
          onClick={() => void reloadOperators()}
          disabled={busy}
          className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          검색
        </button>
        <button
          onClick={() => void loadAuditLogs()}
          disabled={busy}
          className="rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50"
        >
          감사 로그
        </button>
        <button
          onClick={() => void loadErrorLogs()}
          disabled={busy}
          className="rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50"
        >
          오류 로그
        </button>
      </div>
      <label className="mt-3 block text-sm">
        <span className="font-semibold">정지·해제 사유</span>
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="운영자 정지·해제 사유 (필수, 감사 로그에 기록)"
          className="mt-1 w-full rounded-lg border p-2.5 text-sm"
        />
      </label>

      <ul className="mt-4 space-y-2">
        {operators.length === 0 && !busy && (
          <li className="rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600">
            운영자가 없어요.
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
                  {operator.role === 'master' ? '마스터' : '운영자'}
                </span>
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">
                  {SUBSCRIPTION_LABELS[operator.subscriptionStatus]} · 숙소{' '}
                  {operator.propertyCount}/{operator.propertyLimit}
                </span>
                <span className="text-xs text-neutral-500">
                  가입 {formatDate(operator.createdAt, locale)}
                </span>
                {operator.suspendedAt && (
                  <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">
                    정지됨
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
                {operator.suspendedAt ? '정지 해제' : '운영자 정지'}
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
          <h3 className="font-bold">오류 로그 (최근 {errorLogs.length}건)</h3>
          <ul className="mt-2 space-y-2">
            {errorLogs.length === 0 && (
              <li className="text-sm text-neutral-600">아직 기록이 없어요.</li>
            )}
            {errorLogs.map((log) => (
              <li key={log.id} className="rounded-lg bg-red-50 p-3 text-sm">
                <span className="font-semibold">{log.eventType}</span>{' '}
                <span className="text-neutral-500">{formatDateTime(log.createdAt, locale)}</span>
                <span className="mt-1 block break-words">{log.message}</span>
                <span className="mt-1 block break-all text-xs text-neutral-500">{log.path}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {auditLogs && (
        <div className="mt-6">
          <h3 className="font-bold">감사 로그 (최근 {auditLogs.length}건)</h3>
          <ul className="mt-2 space-y-2">
            {auditLogs.length === 0 && (
              <li className="text-sm text-neutral-600">아직 기록이 없어요.</li>
            )}
            {auditLogs.map((log) => (
              <li key={log.id} className="rounded-lg bg-neutral-50 p-3 text-sm">
                <span className="font-semibold">
                  {AUDIT_ACTION_LABELS[log.action] ?? log.action}
                </span>{' '}
                <span className="text-neutral-500">
                  {formatDateTime(log.createdAt, locale)}
                </span>
                {log.reason && (
                  <span className="mt-1 block break-words">사유: {log.reason}</span>
                )}
                <span className="mt-1 block break-all text-xs text-neutral-500">
                  대상 {log.targetType} {log.targetId}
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
    const reasonError = validateReason(reason)
    if (reasonError) {
      onMessage(reasonError)
      return
    }
    const error = validateSubscription({ status, propertyLimit })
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
      onMessage('구독 상태를 변경했어요. 감사 로그에 기록됐습니다.')
      onReload()
    } catch (e) {
      onMessage(`구독을 바꾸지 못했어요: ${errorMessage(e)}`)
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
        {detail.operator.role === 'master' ? '마스터' : '운영자'} · 가입{' '}
        {formatDate(detail.operator.createdAt)}
        {detail.settings &&
          ` · 알림 ${detail.settings.emailNotificationsEnabled ? detail.settings.notificationEmail || '이메일 미설정' : '꺼짐'}`}
      </p>

      <div className="mt-4 rounded-xl bg-neutral-50 p-3">
        <h4 className="text-sm font-bold">구독 수동 관리</h4>
        <p className="mt-1 text-xs text-neutral-600">
          무료 안내서 1개, 유료는 숙소당 월 9,900원 가설. 자동 결제는 없습니다.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as SubscriptionStatus)}
            className="rounded-lg border p-2.5 text-sm"
          >
            <option value="TRIAL">체험</option>
            <option value="ACTIVE">유료</option>
            <option value="EXPIRED">만료</option>
          </select>
          <label className="flex items-center gap-1 text-sm">
            숙소 한도
            <input
              type="number"
              min={0}
              value={propertyLimit}
              onChange={(e) => setPropertyLimit(Number(e.target.value))}
              className="w-20 rounded-lg border p-2.5"
            />
          </label>
          <label className="flex items-center gap-1 text-sm">
            만료일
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
          구독 변경 저장
        </button>
      </div>

      <h4 className="mt-4 text-sm font-bold">숙소 {detail.properties.length}개</h4>
      <ul className="mt-2 space-y-2">
        {detail.properties.length === 0 && (
          <li className="text-sm text-neutral-600">등록한 숙소가 없어요.</li>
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
                  {property.type} · {property.published ? '발행됨' : '미발행'}
                  {property.isActive ? '' : ' · 비활성'}
                </span>
                {property.unprocessedRequests > 0 && (
                  <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-800">
                    미처리 요청 {property.unprocessedRequests}건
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
  return (
    <input
      value={reason}
      onChange={(e) => onReasonChange(e.target.value)}
      placeholder="수정 사유 (필수, 감사 로그에 기록)"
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
    const reasonError = validateReason(reason)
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
      onMessage('숙소를 수정했어요. 감사 로그에 기록됐습니다.')
      onReload()
    } catch (e) {
      onMessage(`숙소를 수정하지 못했어요: ${errorMessage(e)}`)
    } finally {
      setBusy(false)
    }
  }

  async function saveContent() {
    if (!editingContentId) return
    const reasonError = validateReason(reason)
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
      onMessage('안내를 수정했어요. 내용이 바뀌면 재검수가 필요합니다.')
      setEditingContentId(null)
      onReload()
    } catch (e) {
      onMessage(`안내를 수정하지 못했어요: ${errorMessage(e)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-6 rounded-xl border p-4">
      <h3 className="font-bold break-words">{property.name} (마스터 조회)</h3>
      <p className="mt-1 text-sm break-all text-neutral-600">/g/{property.publicSlug}</p>

      <div className="mt-4 space-y-2 rounded-xl bg-neutral-50 p-3">
        <h4 className="text-sm font-bold">숙소 수정 (사유 필수)</h4>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded-lg border p-2.5 text-sm"
          placeholder="숙소명"
        />
        <div className="flex flex-wrap gap-2">
          <select
            value={type}
            onChange={(e) => setType(e.target.value as PropertyType)}
            className="rounded-lg border p-2.5 text-sm"
          >
            {TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <label className="flex items-center gap-1 text-sm">
            <input
              type="checkbox"
              checked={published}
              onChange={(e) => setPublished(e.target.checked)}
            />
            발행
          </label>
          <label className="flex items-center gap-1 text-sm">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            활성
          </label>
        </div>
        <input
          value={contactGuide}
          onChange={(e) => setContactGuide(e.target.value)}
          className="w-full rounded-lg border p-2.5 text-sm"
          placeholder="연락 안내"
        />
        <ReasonInput reason={reason} onReasonChange={onReasonChange} />
        <button
          onClick={() => void saveProperty()}
          disabled={busy}
          className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          숙소 수정 저장
        </button>
      </div>

      <h4 className="mt-4 text-sm font-bold">안내 {detail.contents.length}개</h4>
      <ul className="mt-2 space-y-2">
        {detail.contents.map((item) => (
          <li key={item.id} className="rounded-xl border p-3">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-neutral-500">{item.category}</span>
              <span className="font-semibold break-words">{item.title}</span>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">
                {item.visibility === 'public' ? '공개 설정' : '숨김'} ·{' '}
                {item.reviewedAt ? '검수 완료' : '미검수'}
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
                  <option value="private">숨김</option>
                  <option value="public">공개 설정</option>
                </select>
                <ReasonInput reason={reason} onReasonChange={onReasonChange} />
                <div className="flex gap-2">
                  <button
                    onClick={() => void saveContent()}
                    disabled={busy}
                    className="rounded-lg bg-neutral-900 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    안내 수정 저장
                  </button>
                  <button
                    onClick={() => setEditingContentId(null)}
                    className="rounded-lg border px-3 py-1.5 text-sm"
                  >
                    취소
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
                수정
              </button>
            )}
          </li>
        ))}
      </ul>

      <h4 className="mt-4 text-sm font-bold">최근 요청 {detail.requests.length}건</h4>
      <ul className="mt-2 space-y-2">
        {detail.requests.length === 0 && (
          <li className="text-sm text-neutral-600">요청이 없어요.</li>
        )}
        {detail.requests.map((request) => (
          <li key={request.id} className="rounded-lg bg-neutral-50 p-3 text-sm">
            <span className="font-semibold">
              {STATUS_LABELS[request.status]} · {request.type}
            </span>{' '}
            <span className="text-neutral-500">
              {formatDateTime(request.createdAt)}
            </span>
            <span className="mt-1 block break-words">{request.body}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
