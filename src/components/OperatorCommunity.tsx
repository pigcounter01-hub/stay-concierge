import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from 'react'
import { useI18n } from '../lib/i18n'
import type { MessageKey } from '../lib/i18nCore'
import { formatDateTime } from '../lib/format'
import { friendlyErrorMessage } from '../lib/friendlyError'
import { clearDraft, loadDraft, saveDraft } from '../lib/edgeCases'
import { validateGuidePhotoFile } from '../lib/guidePhoto'
import type { Property } from '../lib/properties'
import { Badge, SectionCard } from './dashboardUi'
import Toast from './Toast'
import ListTruncatedNotice from './ListNotice'
import {
  COMMUNITY_LIST_LIMIT,
  DEADLINE_OPTIONS,
  DELIVERY_METHODS,
  HELP_CATEGORIES,
  HELP_PHOTO_MAX,
  MARKET_CATEGORIES,
  MARKET_CONDITIONS,
  MARKET_KINDS,
  MARKET_PHOTO_MAX,
  REPORT_REASONS,
  canAcceptInquiry,
  communityEligibility,
  canApplyHelp,
  canCancelHelp,
  canCancelMarket,
  canCompleteMarket,
  canConfirmCompletion,
  canEditHelp,
  canEditMarket,
  canInquireMarket,
  canReportCompletion,
  canReview,
  canSelectApplication,
  deadlineForOption,
  effectiveHelpStatus,
  photoLimitExceeded,
  sortHelpPosts,
  sortMarketPosts,
  validateApplication,
  validateCancelReason,
  validateHelpPost,
  validateInquiry,
  validateMarketPost,
  validateReport,
  validateReview,
  type CommunityAuthor,
  type CommunityContact,
  type CommunityMyStatus,
  type CommunityPhoto,
  type CommunityReview,
  type DeadlineOption,
  type DeliveryMethod,
  type HelpDetail,
  type HelpPost,
  type MarketDetail,
  type MarketPost,
  type ReportReason,
} from '../lib/community'
import {
  acceptInquiry,
  applyHelp,
  blockOperator,
  cancelHelpPost,
  cancelMarketPost,
  completeMarket,
  confirmCompletion,
  createHelpPost,
  createMarketPost,
  deleteCommunityPhoto,
  fetchBlockedOperators,
  fetchCommunityMyStatus,
  fetchHelpDetail,
  fetchHelpPosts,
  fetchMarketDetail,
  fetchMarketPosts,
  inquireMarket,
  reportCommunityPost,
  reportNoshow,
  reportCompletion,
  reviewCommunity,
  selectApplication,
  unblockOperator,
  updateHelpPost,
  updateMarketPost,
  uploadCommunityPhoto,
  withdrawApplication,
  withdrawInquiry,
  type BlockedOperator,
} from '../lib/communityApi'
import { SAMPLE_HELP_POSTS, SAMPLE_MARKET_POSTS } from '../lib/communitySample'
import {
  HELP_CATEGORY_KEYS,
  HELP_STATUS_KEYS,
  MARKET_CATEGORY_KEYS,
  MARKET_CONDITION_KEYS,
  MARKET_KIND_KEYS,
  MARKET_STATUS_KEYS,
} from '../lib/communityLabels'

/**
 * 운영자 커뮤니티: 긴급 도움 / 물품 거래 두 탭.
 * 주소·연락처는 상세 RPC가 당사자에게만 내려주며, 목록에는 없다.
 * 사례금·가격은 직접 송금(1단계)이라 화면에서 계속 안내한다.
 */

const DEADLINE_KEYS: Record<DeadlineOption, MessageKey> = {
  '30m': 'cmuDeadline30m',
  '1h': 'cmuDeadline1h',
  '3h': 'cmuDeadline3h',
  today: 'cmuDeadlineToday',
}
const REPORT_REASON_KEYS: Record<string, MessageKey> = {
  spam: 'cmuReportSpam',
  fraud: 'cmuReportFraud',
  prohibited_item: 'cmuReportProhibited',
  abuse: 'cmuReportAbuse',
  privacy: 'cmuReportPrivacy',
  other: 'cmuReportOther',
}

const inputClass =
  'min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-[15px] text-neutral-950'
const primaryBtn =
  'min-h-11 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-extrabold text-white disabled:opacity-50'
const ghostBtn =
  'min-h-11 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm font-bold text-neutral-800 disabled:opacity-50'
const dangerBtn =
  'min-h-11 rounded-lg border border-red-300 bg-white px-3 py-2 text-sm font-bold text-red-800 disabled:opacity-50'

function statusTone(status: string): 'neutral' | 'info' | 'success' | 'warning' | 'danger' {
  if (status === 'open') return 'warning'
  if (status === 'matched' || status === 'reserved') return 'info'
  if (status === 'completed') return 'success'
  if (status === 'expired' || status === 'cancelled') return 'danger'
  return 'neutral'
}

function AuthorTrust({ author }: { author: CommunityAuthor }) {
  const { t } = useI18n()
  return (
    <span className="text-sm font-semibold text-neutral-600">
      {author.displayName || '—'} ·{' '}
      {author.ratingAverage === null
        ? t('cmuRatingNone')
        : t('cmuRatingLine', {
            avg: author.ratingAverage.toFixed(1),
            count: author.ratingCount,
          })}{' '}
      · {t('cmuCompletedCount', { count: author.completedCount })}
    </span>
  )
}

function PhotoGrid({
  photos,
  onDelete,
  busy,
}: {
  photos: CommunityPhoto[]
  onDelete?: (photo: CommunityPhoto) => void
  busy?: boolean
}) {
  const { t } = useI18n()
  const visible = photos.filter((photo) => photo.signedUrl)
  if (visible.length === 0) return null
  return (
    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
      {visible.map((photo) => (
        <li key={photo.id} className="relative">
          <img
            src={photo.signedUrl}
            alt={t('cmuPhotoAlt')}
            className="aspect-square w-full rounded-lg border border-neutral-200 object-cover"
            loading="lazy"
          />
          {photo.kind === 'completion' && (
            <span className="absolute bottom-1 left-1 rounded bg-neutral-900/80 px-1.5 py-0.5 text-[11px] font-bold text-white">
              {t('cmuReportCompletion')}
            </span>
          )}
          {onDelete && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onDelete(photo)}
              aria-label={t('cmuPhotoRemove')}
              className="absolute top-1 right-1 flex h-8 w-8 items-center justify-center rounded-full bg-neutral-900/80 text-white disabled:opacity-50"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

function ContactCard({
  title,
  contact,
}: {
  title: string
  contact: CommunityContact | null
}) {
  const { t } = useI18n()
  if (!contact) return null
  return (
    <div className="rounded-xl border border-neutral-900 bg-neutral-50 p-4">
      <h3 className="text-[15px] font-extrabold text-neutral-950">
        {t('cmuContactTitle')} · {title}
      </h3>
      <dl className="mt-2 space-y-1 text-[15px] text-neutral-800">
        {contact.name && (
          <div className="flex gap-2">
            <dt className="w-16 shrink-0 font-bold text-neutral-500">{t('cmuContactName')}</dt>
            <dd className="min-w-0 break-words">{contact.name}</dd>
          </div>
        )}
        <div className="flex gap-2">
          <dt className="w-16 shrink-0 font-bold text-neutral-500">{t('cmuContactPhone')}</dt>
          <dd className="min-w-0 break-all">
            <a href={`tel:${contact.phone.replace(/[^+\d]/g, '')}`} className="font-bold underline underline-offset-2">
              {contact.phone}
            </a>
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="w-16 shrink-0 font-bold text-neutral-500">{t('cmuContactAddress')}</dt>
          <dd className="min-w-0 break-words">{contact.address}</dd>
        </div>
      </dl>
      <p className="mt-2 text-[13px] font-semibold text-neutral-500">
        {t('cmuContactExpiresNotice')}
      </p>
    </div>
  )
}

function ReviewList({ reviews }: { reviews: CommunityReview[] }) {
  const { t, locale } = useI18n()
  return (
    <div>
      <h3 className="text-[15px] font-extrabold text-neutral-950">{t('cmuReviewsTitle')}</h3>
      {reviews.length === 0 ? (
        <p className="mt-1 text-sm font-semibold text-neutral-500">{t('cmuNoReviews')}</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {reviews.map((review) => (
            <li key={review.id} className="rounded-lg bg-neutral-50 px-3 py-2">
              <p aria-label={t('cmuStarAria', { rating: review.rating })} className="text-sm font-extrabold text-neutral-950">
                {'★'.repeat(review.rating)}
                <span className="text-neutral-300">{'★'.repeat(5 - review.rating)}</span>
                <span className="ml-2 font-semibold text-neutral-500">
                  {formatDateTime(review.createdAt, locale)}
                </span>
              </p>
              {review.comment && (
                <p className="mt-0.5 text-[15px] break-words text-neutral-800">{review.comment}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

type View =
  | { kind: 'list' }
  | { kind: 'helpDetail'; id: string }
  | { kind: 'marketDetail'; id: string }
  | { kind: 'helpForm'; editId: string | null }
  | { kind: 'marketForm'; editId: string | null }

export default function OperatorCommunity({
  properties,
  demo,
  userId,
  onRegisterProperty,
}: {
  properties: Property[]
  demo: boolean
  userId: string
  onRegisterProperty: () => void
}) {
  const { t, locale } = useI18n()
  const [tab, setTab] = useState<'help' | 'market'>('help')
  const [filter, setFilter] = useState<'all' | 'mine' | 'joined'>('all')
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [view, setView] = useState<View>({ kind: 'list' })
  const [status, setStatus] = useState<CommunityMyStatus | null>(null)
  const [helpPosts, setHelpPosts] = useState<HelpPost[]>(demo ? SAMPLE_HELP_POSTS : [])
  const [marketPosts, setMarketPosts] = useState<MarketPost[]>(
    demo ? SAMPLE_MARKET_POSTS : [],
  )
  const [helpDetail, setHelpDetail] = useState<HelpDetail | null>(null)
  const [marketDetail, setMarketDetail] = useState<MarketDetail | null>(null)
  const [blocked, setBlocked] = useState<BlockedOperator[]>([])
  const [loading, setLoading] = useState(!demo)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const detailRequestRef = useRef(0)

  // 자격은 발행이 아니라 등록+기본정보 완료 기준이다(서버와 동일).
  const eligibleProperties = useMemo(
    () =>
      properties.filter(
        (p) => communityEligibility([p]).eligible,
      ),
    [properties],
  )
  const eligibility = useMemo(
    () => communityEligibility(properties),
    [properties],
  )
  const myRegion =
    status?.defaultRegion ||
    eligibleProperties[0]?.basics?.addressArea ||
    properties[0]?.basics?.addressArea ||
    ''

  const reloadLists = useCallback(async () => {
    if (demo) return
    const [myStatus, help, market, blocks] = await Promise.all([
      fetchCommunityMyStatus(),
      fetchHelpPosts().catch(() => [] as HelpPost[]),
      fetchMarketPosts().catch(() => [] as MarketPost[]),
      fetchBlockedOperators().catch(() => [] as BlockedOperator[]),
    ])
    setStatus(myStatus)
    setHelpPosts(help)
    setMarketPosts(market)
    setBlocked(blocks)
  }, [demo])

  const reloadDetail = useCallback(
    async (target: View) => {
      if (demo) return
      const requestId = ++detailRequestRef.current
      if (target.kind === 'helpDetail') {
        const detail = await fetchHelpDetail(target.id)
        if (detailRequestRef.current === requestId) setHelpDetail(detail)
      } else if (target.kind === 'marketDetail') {
        const detail = await fetchMarketDetail(target.id)
        if (detailRequestRef.current === requestId) setMarketDetail(detail)
      }
    },
    [demo],
  )

  useEffect(() => {
    if (demo) return
    let cancelled = false
    setLoading(true)
    reloadLists()
      .catch((e: unknown) => {
        if (!cancelled) {
          setLoadError(
            t('cmuLoadFailed', { message: friendlyErrorMessage(e, locale) }),
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // 처음 열 때 한 번만 불러온다. 이후는 새로고침 버튼·액션 후 갱신.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo])

  async function run(
    action: () => Promise<string>,
    after?: () => Promise<void>,
    onError?: (message: string) => void,
  ): Promise<boolean> {
    if (busy) return false
    setBusy(true)
    try {
      const done = await action()
      setMessage(done)
      await reloadLists().catch(() => undefined)
      if (after) await after()
      else if (view.kind === 'helpDetail' || view.kind === 'marketDetail') {
        await reloadDetail(view).catch(() => undefined)
      }
      return true
    } catch (e) {
      const failure = t('cmuActionFailed', {
        message: friendlyErrorMessage(e, locale),
      })
      setMessage(failure)
      // 폼 안에서도 이유가 보이게 한다(토스트는 화면 위쪽이라 놓치기 쉽다).
      onError?.(failure)
      return false
    } finally {
      setBusy(false)
    }
  }

  function openDetail(next: View) {
    setView(next)
    setHelpDetail(null)
    setMarketDetail(null)
    if (!demo) {
      reloadDetail(next).catch((e: unknown) => {
        setMessage(
          t('cmuLoadFailed', { message: friendlyErrorMessage(e, locale) }),
        )
        setView({ kind: 'list' })
      })
    }
  }

  const keyword = search.trim().toLowerCase()
  const visibleHelp = useMemo(() => {
    const filtered = helpPosts.filter((post) => {
      if (filter === 'mine' && !post.isMine) return false
      if (
        filter === 'joined' &&
        !post.myApplicationStatus &&
        post.matchedHelperId !== userId
      ) {
        return false
      }
      if (categoryFilter && post.category !== categoryFilter) return false
      if (
        keyword &&
        !`${post.region} ${post.description}`.toLowerCase().includes(keyword)
      ) {
        return false
      }
      return true
    })
    return sortHelpPosts(filtered, myRegion)
  }, [helpPosts, filter, categoryFilter, keyword, myRegion, userId])

  const visibleMarket = useMemo(() => {
    const filtered = marketPosts.filter((post) => {
      if (filter === 'mine' && !post.isMine) return false
      if (filter === 'joined' && !post.myInquiryStatus && post.buyerId !== userId) {
        return false
      }
      if (categoryFilter && post.category !== categoryFilter) return false
      if (
        keyword &&
        !`${post.region} ${post.title} ${post.description}`
          .toLowerCase()
          .includes(keyword)
      ) {
        return false
      }
      return true
    })
    return sortMarketPosts(filtered, myRegion)
  }, [marketPosts, filter, categoryFilter, keyword, myRegion, userId])

  if (!demo && status?.suspended) {
    return (
      <SectionCard title={t('cmuSuspendedTitle')}>
        <p className="text-[15px] leading-relaxed text-neutral-700">
          {t('cmuSuspendedBody')}
        </p>
      </SectionCard>
    )
  }

  if (!demo && status && !status.verified) {
    const missingLabels: Record<string, MessageKey> = {
      operatorName: 'cmuMissingOperatorName',
      addressArea: 'cmuMissingAddressArea',
      operatorPhone: 'cmuMissingOperatorPhone',
    }
    const body =
      eligibility.reason === 'noProperty'
        ? t('cmuNoPropertyBody')
        : eligibility.reason === 'inactiveOnly'
          ? t('cmuInactiveOnlyBody')
          : t('cmuBasicsIncompleteBody', {
              missing: eligibility.missing
                .map((key) => t(missingLabels[key]))
                .join(', '),
            })
    return (
      <SectionCard title={t('cmuVerifiedOnlyTitle')}>
        <p className="text-[15px] leading-relaxed text-neutral-700">{body}</p>
        <button type="button" onClick={onRegisterProperty} className={`${primaryBtn} mt-4`}>
          {t('cmuGoRegisterProperty')}
        </button>
      </SectionCard>
    )
  }

  return (
    <div className="space-y-4">
      <Toast message={message} onClose={() => setMessage('')} />
      <div>
        <p className="text-[15px] leading-relaxed text-neutral-600">{t('cmuIntro')}</p>
        {status && (
          <p className="mt-1 text-sm font-bold text-neutral-700">
            {t('cmuMyTrust')}:{' '}
            {status.ratingAverage === null
              ? t('cmuRatingNone')
              : t('cmuRatingLine', {
                  avg: status.ratingAverage.toFixed(1),
                  count: status.ratingCount,
                })}{' '}
            · {t('cmuCompletedCount', { count: status.completedCount })}
          </p>
        )}
      </div>

      <div
        role="note"
        className="space-y-1 rounded-xl border border-neutral-300 bg-neutral-50 px-4 py-3 text-sm leading-relaxed font-semibold text-neutral-800"
      >
        <p>{t('cmuDirectPayNotice')}</p>
        <p>{t('cmuPrivacyNotice')}</p>
        <p>{t('cmuProhibitedNotice')}</p>
        {demo && <p>{t('cmuDemoNotice')}</p>}
      </div>

      {view.kind === 'list' && (
        <>
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label={t('opMenuCommunity')}>
            {(
              [
                ['help', 'cmuTabHelp'],
                ['market', 'cmuTabMarket'],
              ] as const
            ).map(([value, key]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={tab === value}
                onClick={() => {
                  setTab(value)
                  setCategoryFilter('')
                }}
                className={`min-h-11 rounded-full px-4 py-2 text-[15px] font-extrabold ${
                  tab === value
                    ? 'bg-neutral-900 text-white'
                    : 'border border-neutral-300 bg-white text-neutral-700'
                }`}
              >
                {t(key)}
              </button>
            ))}
            <span className="flex-1" />
            {!demo && (
              <button
                type="button"
                disabled={busy || loading}
                onClick={() => {
                  setLoading(true)
                  reloadLists()
                    .catch((e: unknown) =>
                      setLoadError(
                        t('cmuLoadFailed', {
                          message: friendlyErrorMessage(e, locale),
                        }),
                      ),
                    )
                    .finally(() => setLoading(false))
                }}
                className={ghostBtn}
              >
                {t('cmuRefresh')}
              </button>
            )}
            <button
              type="button"
              disabled={demo}
              onClick={() =>
                setView(
                  tab === 'help'
                    ? { kind: 'helpForm', editId: null }
                    : { kind: 'marketForm', editId: null },
                )
              }
              className={primaryBtn}
            >
              {tab === 'help' ? t('cmuNewHelp') : t('cmuNewMarket')}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['all', 'cmuFilterAll'],
                ['mine', 'cmuFilterMine'],
                ['joined', 'cmuFilterJoined'],
              ] as const
            ).map(([value, key]) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
                className={`min-h-11 rounded-full px-3 py-1.5 text-sm font-bold ${
                  filter === value
                    ? 'bg-neutral-800 text-white'
                    : 'border border-neutral-300 bg-white text-neutral-700'
                }`}
              >
                {t(key)}
              </button>
            ))}
            <select
              aria-label={t('cmuFieldCategory')}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="min-h-11 rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm font-bold"
            >
              <option value="">{t('allCategories')}</option>
              {(tab === 'help' ? HELP_CATEGORIES : MARKET_CATEGORIES).map((cat) => (
                <option key={cat} value={cat}>
                  {t(
                    tab === 'help'
                      ? HELP_CATEGORY_KEYS[cat]
                      : MARKET_CATEGORY_KEYS[cat],
                  )}
                </option>
              ))}
            </select>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('cmuSearchPlaceholder')}
              aria-label={t('cmuSearchPlaceholder')}
              className="min-h-11 min-w-0 flex-1 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm sm:max-w-56"
            />
          </div>

          {loadError && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold break-words text-red-800">
              {loadError}
            </p>
          )}
          {loading ? (
            <div aria-busy="true" className="space-y-3">
              <div className="h-24 animate-pulse rounded-xl bg-neutral-100" />
              <div className="h-24 animate-pulse rounded-xl bg-neutral-100" />
              <p className="text-sm text-neutral-700">{t('loading')}</p>
            </div>
          ) : tab === 'help' ? (
            <>
              {visibleHelp.length === 0 ? (
                <p className="rounded-xl border border-dashed border-neutral-300 px-4 py-10 text-center text-[15px] font-semibold text-neutral-600">
                  {filter === 'all' && !keyword && !categoryFilter
                    ? t('cmuEmptyHelp')
                    : t('cmuEmptyFiltered')}
                </p>
              ) : (
                <ul className="space-y-3">
                  {visibleHelp.map((post) => (
                    <HelpCard
                      key={post.id}
                      post={post}
                      onOpen={() => openDetail({ kind: 'helpDetail', id: post.id })}
                    />
                  ))}
                </ul>
              )}
              <ListTruncatedNotice count={helpPosts.length} limit={COMMUNITY_LIST_LIMIT} />
            </>
          ) : (
            <>
              {visibleMarket.length === 0 ? (
                <p className="rounded-xl border border-dashed border-neutral-300 px-4 py-10 text-center text-[15px] font-semibold text-neutral-600">
                  {filter === 'all' && !keyword && !categoryFilter
                    ? t('cmuEmptyMarket')
                    : t('cmuEmptyFiltered')}
                </p>
              ) : (
                <ul className="space-y-3">
                  {visibleMarket.map((post) => (
                    <MarketCard
                      key={post.id}
                      post={post}
                      onOpen={() => openDetail({ kind: 'marketDetail', id: post.id })}
                    />
                  ))}
                </ul>
              )}
              <ListTruncatedNotice count={marketPosts.length} limit={COMMUNITY_LIST_LIMIT} />
            </>
          )}

          {!demo && blocked.length > 0 && (
            <SectionCard title={t('cmuBlockedTitle')}>
              <ul className="divide-y divide-neutral-100">
                {blocked.map((operator) => (
                  <li key={operator.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0 truncate text-[15px] font-semibold">
                      {operator.displayName || '—'}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await unblockOperator(operator.id)
                          return t('cmuUnblockDone')
                        })
                      }
                      className={ghostBtn}
                    >
                      {t('cmuUnblock')}
                    </button>
                  </li>
                ))}
              </ul>
            </SectionCard>
          )}
        </>
      )}

      {view.kind === 'helpDetail' &&
        (demo ? (
          <SampleDetailNotice onBack={() => setView({ kind: 'list' })} />
        ) : helpDetail ? (
          <HelpDetailView
            detail={helpDetail}
            userId={userId}
            busy={busy}
            run={run}
            defaultPhone={status?.defaultPhone ?? ''}
            onBack={() => setView({ kind: 'list' })}
            onEdit={() => setView({ kind: 'helpForm', editId: helpDetail.post.id })}
          />
        ) : (
          <DetailLoading onBack={() => setView({ kind: 'list' })} />
        ))}

      {view.kind === 'marketDetail' &&
        (demo ? (
          <SampleDetailNotice onBack={() => setView({ kind: 'list' })} />
        ) : marketDetail ? (
          <MarketDetailView
            detail={marketDetail}
            userId={userId}
            busy={busy}
            run={run}
            defaultPhone={status?.defaultPhone ?? ''}
            onBack={() => setView({ kind: 'list' })}
            onEdit={() => setView({ kind: 'marketForm', editId: marketDetail.post.id })}
          />
        ) : (
          <DetailLoading onBack={() => setView({ kind: 'list' })} />
        ))}

      {view.kind === 'helpForm' && (
        <HelpForm
          properties={eligibleProperties}
          status={status}
          editDetail={view.editId ? helpDetail : null}
          busy={busy}
          run={run}
          onBack={() =>
            setView(
              view.editId
                ? { kind: 'helpDetail', id: view.editId }
                : { kind: 'list' },
            )
          }
          onDone={(postId) => openDetail({ kind: 'helpDetail', id: postId })}
        />
      )}

      {view.kind === 'marketForm' && (
        <MarketForm
          properties={eligibleProperties}
          status={status}
          editDetail={view.editId ? marketDetail : null}
          busy={busy}
          run={run}
          onBack={() =>
            setView(
              view.editId
                ? { kind: 'marketDetail', id: view.editId }
                : { kind: 'list' },
            )
          }
          onDone={(postId) => openDetail({ kind: 'marketDetail', id: postId })}
        />
      )}
    </div>
  )
}

function DetailLoading({ onBack }: { onBack: () => void }) {
  const { t } = useI18n()
  return (
    <div aria-busy="true" className="space-y-3">
      <button type="button" onClick={onBack} className={ghostBtn}>
        ← {t('cmuBackToList')}
      </button>
      <div className="h-32 animate-pulse rounded-xl bg-neutral-100" />
      <p className="text-sm text-neutral-700">{t('loading')}</p>
    </div>
  )
}

function SampleDetailNotice({ onBack }: { onBack: () => void }) {
  const { t } = useI18n()
  return (
    <div className="space-y-3">
      <button type="button" onClick={onBack} className={ghostBtn}>
        ← {t('cmuBackToList')}
      </button>
      <p className="rounded-xl border border-dashed border-neutral-300 px-4 py-8 text-center text-[15px] font-semibold text-neutral-600">
        {t('cmuDemoNotice')}
      </p>
    </div>
  )
}

function HelpCard({ post, onOpen }: { post: HelpPost; onOpen: () => void }) {
  const { t, locale } = useI18n()
  const status = effectiveHelpStatus(post)
  return (
    <li className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
      <button type="button" onClick={onOpen} className="block w-full text-left">
        <span className="flex flex-wrap items-center gap-1.5">
          <Badge tone={statusTone(status)}>{t(HELP_STATUS_KEYS[status])}</Badge>
          <Badge>{t(HELP_CATEGORY_KEYS[post.category])}</Badge>
          {post.isMine && <Badge tone="info">{t('cmuMineBadge')}</Badge>}
          {post.hidden && <Badge tone="danger">{t('cmuHiddenBadge')}</Badge>}
          <span className="ml-auto text-[15px] font-extrabold whitespace-nowrap text-neutral-950 tabular-nums">
            {t('cmuRewardLine', { amount: post.rewardKrw.toLocaleString(locale) })}
          </span>
        </span>
        <span className="mt-2 block text-[15px] leading-relaxed font-semibold break-words text-neutral-900">
          {post.description}
        </span>
        <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-sm font-semibold text-neutral-600">
          <span>{post.region}</span>
          <span>{t('cmuDeadlineAt', { time: formatDateTime(post.deadlineAt, locale) })}</span>
          <span>{t('cmuApplicationCount', { count: post.applicationCount })}</span>
        </span>
        <span className="mt-1 block">
          <AuthorTrust author={post.author} />
        </span>
      </button>
    </li>
  )
}

function MarketCard({ post, onOpen }: { post: MarketPost; onOpen: () => void }) {
  const { t, locale } = useI18n()
  return (
    <li className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
      <button type="button" onClick={onOpen} className="block w-full text-left">
        <span className="flex flex-wrap items-center gap-1.5">
          <Badge tone={statusTone(post.status)}>{t(MARKET_STATUS_KEYS[post.status])}</Badge>
          <Badge>{t(MARKET_KIND_KEYS[post.kind])}</Badge>
          <Badge>{t(MARKET_CATEGORY_KEYS[post.category])}</Badge>
          <Badge>{t(MARKET_CONDITION_KEYS[post.condition])}</Badge>
          {post.isMine && <Badge tone="info">{t('cmuMineBadge')}</Badge>}
          {post.hidden && <Badge tone="danger">{t('cmuHiddenBadge')}</Badge>}
          <span className="ml-auto text-[15px] font-extrabold whitespace-nowrap text-neutral-950 tabular-nums">
            {post.kind === 'sale' && post.priceKrw !== null
              ? t('cmuPriceLine', { amount: post.priceKrw.toLocaleString(locale) })
              : t(MARKET_KIND_KEYS[post.kind])}
          </span>
        </span>
        <span className="mt-2 block text-base font-extrabold break-words text-neutral-950">
          {post.title}
        </span>
        {post.kind === 'exchange' && post.exchangeWant && (
          <span className="mt-0.5 block text-sm font-semibold break-words text-neutral-700">
            {t('cmuExchangeWantLine', { want: post.exchangeWant })}
          </span>
        )}
        <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-sm font-semibold text-neutral-600">
          <span>{post.region}</span>
          <span>{t('cmuInquiryCount', { count: post.inquiryCount })}</span>
          <span>{formatDateTime(post.createdAt, locale)}</span>
        </span>
        <span className="mt-1 block">
          <AuthorTrust author={post.author} />
        </span>
      </button>
    </li>
  )
}

type RunFn = (
  action: () => Promise<string>,
  after?: () => Promise<void>,
  onError?: (message: string) => void,
) => Promise<boolean>

function Field({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-extrabold text-neutral-800">{label}</span>
      {children}
    </label>
  )
}

function CancelForm({
  busy,
  onSubmit,
}: {
  busy: boolean
  onSubmit: (reason: string) => void
}) {
  const { t, locale } = useI18n()
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  return (
    <form
      className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3"
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        const validation = validateCancelReason(reason, locale)
        if (validation) {
          setError(validation)
          return
        }
        onSubmit(reason.trim())
      }}
    >
      <Field label={t('cmuCancelReasonLabel')}>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={t('cmuCancelReasonPlaceholder')}
          rows={2}
          className={inputClass}
        />
      </Field>
      {error && (
        <p role="alert" className="text-sm font-semibold text-red-800">{error}</p>
      )}
      <button type="submit" disabled={busy} className={dangerBtn}>
        {t('cmuConfirmCancel')}
      </button>
    </form>
  )
}

function ReportForm({
  busy,
  onSubmit,
}: {
  busy: boolean
  onSubmit: (reason: ReportReason, detail: string) => void
}) {
  const { t, locale } = useI18n()
  const [reason, setReason] = useState<ReportReason>('spam')
  const [detail, setDetail] = useState('')
  const [error, setError] = useState('')
  return (
    <form
      className="space-y-2 rounded-xl border border-neutral-300 bg-neutral-50 p-3"
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        const validation = validateReport({ reason, detail }, locale)
        if (validation) {
          setError(validation)
          return
        }
        onSubmit(reason, detail.trim())
      }}
    >
      <Field label={t('cmuReportReasonLabel')}>
        <select
          value={reason}
          onChange={(e) => setReason(e.target.value as ReportReason)}
          className={inputClass}
        >
          {REPORT_REASONS.map((value) => (
            <option key={value} value={value}>
              {t(REPORT_REASON_KEYS[value])}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t('cmuReportDetailLabel')}>
        <textarea
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
          rows={2}
          className={inputClass}
        />
      </Field>
      {error && (
        <p role="alert" className="text-sm font-semibold text-red-800">{error}</p>
      )}
      <button type="submit" disabled={busy} className={primaryBtn}>
        {t('cmuReportSubmit')}
      </button>
    </form>
  )
}

function ReviewForm({
  busy,
  onSubmit,
}: {
  busy: boolean
  onSubmit: (rating: number, comment: string) => void
}) {
  const { t, locale } = useI18n()
  const [rating, setRating] = useState(5)
  const [comment, setComment] = useState('')
  const [error, setError] = useState('')
  return (
    <form
      className="space-y-2 rounded-xl border border-neutral-300 bg-neutral-50 p-3"
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        const validation = validateReview({ rating, comment }, locale)
        if (validation) {
          setError(validation)
          return
        }
        onSubmit(rating, comment.trim())
      }}
    >
      <fieldset>
        <legend className="mb-1 text-sm font-extrabold text-neutral-800">
          {t('cmuRatingLabel')}
        </legend>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              aria-label={t('cmuStarAria', { rating: value })}
              aria-pressed={rating === value}
              onClick={() => setRating(value)}
              className={`flex h-11 w-11 items-center justify-center rounded-lg border text-xl ${
                value <= rating
                  ? 'border-neutral-900 bg-neutral-900 text-white'
                  : 'border-neutral-300 bg-white text-neutral-400'
              }`}
            >
              ★
            </button>
          ))}
        </div>
      </fieldset>
      <Field label={t('cmuReviewCommentLabel')}>
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          rows={2}
          className={inputClass}
        />
      </Field>
      {error && (
        <p role="alert" className="text-sm font-semibold text-red-800">{error}</p>
      )}
      <button type="submit" disabled={busy} className={primaryBtn}>
        {t('cmuReviewSubmit')}
      </button>
    </form>
  )
}

function PhotoPicker({
  files,
  existingCount,
  max,
  onChange,
  label,
}: {
  files: File[]
  existingCount: number
  max: number
  onChange: (files: File[]) => void
  label?: string
}) {
  const { t, locale } = useI18n()
  const [error, setError] = useState('')
  function handleSelect(event: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (selected.length === 0) return
    if (photoLimitExceeded(existingCount + files.length, selected.length, max)) {
      setError(t('cmuErrPhotoLimit', { max }))
      return
    }
    for (const file of selected) {
      const validation = validateGuidePhotoFile(file, 'original', locale)
      if (validation) {
        setError(validation)
        return
      }
    }
    setError('')
    onChange([...files, ...selected])
  }
  return (
    <div>
      <span className="mb-1 block text-sm font-extrabold text-neutral-800">
        {label ?? t('cmuFieldPhoto')}
      </span>
      <p className="mb-2 text-[13px] font-semibold text-neutral-500">
        {t('cmuPhotoHint', { max })}
      </p>
      <label className={`${ghostBtn} inline-flex cursor-pointer items-center`}>
        {t('cmuPhotoAdd')}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          onChange={handleSelect}
          className="sr-only"
        />
      </label>
      {files.length > 0 && (
        <ul className="mt-2 space-y-1">
          {files.map((file, index) => (
            <li
              key={`${file.name}-${index}`}
              className="flex items-center justify-between gap-2 rounded-lg bg-neutral-50 px-3 py-1.5 text-sm font-semibold"
            >
              <span className="min-w-0 truncate">{file.name}</span>
              <button
                type="button"
                aria-label={t('cmuPhotoRemove')}
                onClick={() => onChange(files.filter((_, i) => i !== index))}
                className="min-h-11 shrink-0 px-2 font-bold text-red-800"
              >
                {t('delete')}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="mt-1 text-sm font-semibold text-red-800">{error}</p>
      )}
    </div>
  )
}

async function uploadPhotos(
  targetType: 'help' | 'market',
  postId: string,
  kind: 'post' | 'completion',
  files: File[],
): Promise<string[]> {
  const failures: string[] = []
  for (const file of files) {
    try {
      await uploadCommunityPhoto({ targetType, postId, kind, file })
    } catch (e) {
      failures.push(e instanceof Error ? e.message : String(e))
    }
  }
  return failures
}

function HelpDetailView({
  detail,
  userId,
  busy,
  run,
  defaultPhone,
  onBack,
  onEdit,
}: {
  detail: HelpDetail
  userId: string
  busy: boolean
  run: RunFn
  defaultPhone: string
  onBack: () => void
  onEdit: () => void
}) {
  const { t, locale } = useI18n()
  const { post } = detail
  const status = effectiveHelpStatus(post)
  const [showApply, setShowApply] = useState(false)
  const [showCancel, setShowCancel] = useState(false)
  const [showReport, setShowReport] = useState(false)
  const [eta, setEta] = useState('30')
  const [applyMessage, setApplyMessage] = useState('')
  const [applyPhone, setApplyPhone] = useState(defaultPhone)
  const [completionNote, setCompletionNote] = useState('')
  const [completionFiles, setCompletionFiles] = useState<File[]>([])
  const [formError, setFormError] = useState('')
  const myApplication = detail.applications.find(
    (app) => app.applicant.id === userId && app.status !== 'withdrawn',
  )
  const isParticipant = post.isMine || post.matchedHelperId === userId

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className={ghostBtn}>
        ← {t('cmuBackToList')}
      </button>
      <SectionCard
        title={t(HELP_CATEGORY_KEYS[post.category])}
        description={`${post.region} · ${t('cmuDeadlineAt', {
          time: formatDateTime(post.deadlineAt, locale),
        })}`}
        action={<Badge tone={statusTone(status)}>{t(HELP_STATUS_KEYS[status])}</Badge>}
      >
        <div className="space-y-3">
          <p className="text-lg font-extrabold text-neutral-950 tabular-nums">
            {t('cmuRewardLine', { amount: post.rewardKrw.toLocaleString(locale) })}
          </p>
          <p className="text-[15px] leading-relaxed break-words whitespace-pre-wrap text-neutral-900">
            {post.description}
          </p>
          <AuthorTrust author={post.author} />
          {post.hidden && <Badge tone="danger">{t('cmuHiddenBadge')}</Badge>}
          <PhotoGrid
            photos={detail.photos}
            busy={busy}
            onDelete={
              post.isMine && post.status === 'open'
                ? (photo) =>
                    void run(async () => {
                      await deleteCommunityPhoto(photo.id)
                      return t('cmuPhotoDeleted')
                    })
                : undefined
            }
          />
          {post.status === 'cancelled' && post.cancelReason && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold break-words text-red-900">
              {t('cmuCancelReasonLabel')}: {post.cancelReason}
            </p>
          )}
          {post.completionNote && (
            <p className="rounded-lg bg-neutral-50 px-3 py-2 text-[15px] break-words text-neutral-800">
              {t('cmuCompletionNoteLabel')}: {post.completionNote}
            </p>
          )}
          <ContactCard title={t('cmuRequesterContact')} contact={detail.requesterContact} />
          <ContactCard title={t('cmuHelperContact')} contact={detail.helperContact} />
          {!detail.requesterContact && !detail.helperContact && (
            <p className="text-sm font-semibold text-neutral-500">{t('cmuContactHidden')}</p>
          )}

          <div className="flex flex-wrap gap-2">
            {canApplyHelp(post) && !showApply && (
              <button type="button" onClick={() => setShowApply(true)} className={primaryBtn}>
                {t('cmuApply')}
              </button>
            )}
            {myApplication?.status === 'pending' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await withdrawApplication(myApplication.id)
                    return t('cmuWithdrawn')
                  })
                }
                className={ghostBtn}
              >
                {t('cmuWithdraw')}
              </button>
            )}
            {canConfirmCompletion(post) && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await confirmCompletion(post.id)
                    return t('cmuCompletionConfirmedDone')
                  })
                }
                className={primaryBtn}
              >
                {t('cmuConfirmCompletion')}
              </button>
            )}
            {canEditHelp(post) && (
              <button type="button" onClick={onEdit} className={ghostBtn}>
                {t('cmuEditPost')}
              </button>
            )}
            {post.status === 'matched' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (!window.confirm(t('edgeNoshowConfirm'))) return
                  void run(async () => {
                    await reportNoshow({ context: 'help', postId: post.id })
                    return t('edgeNoshowDone')
                  })
                }}
                className={ghostBtn}
              >
                {t('edgeNoshowButton')}
              </button>
            )}
            {canCancelHelp(post, userId) && !showCancel && (
              <button type="button" onClick={() => setShowCancel(true)} className={dangerBtn}>
                {t('cmuCancelPost')}
              </button>
            )}
            {!post.isMine && (
              <>
                <button
                  type="button"
                  onClick={() => setShowReport((prev) => !prev)}
                  className={ghostBtn}
                >
                  {t('cmuReport')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (!window.confirm(t('cmuConfirmBlock'))) return
                    void run(
                      async () => {
                        await blockOperator(post.author.id)
                        return t('cmuBlockDone')
                      },
                      async () => onBack(),
                    )
                  }}
                  className={ghostBtn}
                >
                  {t('cmuBlock')}
                </button>
              </>
            )}
          </div>

          {post.isMine && post.completionReportedAt && post.status === 'matched' && (
            <p role="note" className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
              {t('cmuCompletionReported')}
            </p>
          )}

          {showApply && canApplyHelp(post) && (
            <form
              className="space-y-2 rounded-xl border border-neutral-300 bg-neutral-50 p-3"
              onSubmit={(e: FormEvent) => {
                e.preventDefault()
                const etaMinutes = Number(eta)
                const validation = validateApplication(
                  { etaMinutes, message: applyMessage },
                  locale,
                )
                if (validation) {
                  setFormError(validation)
                  return
                }
                void run(async () => {
                  await applyHelp({
                    postId: post.id,
                    etaMinutes,
                    message: applyMessage,
                    contactPhone: applyPhone,
                  })
                  setShowApply(false)
                  return t('cmuApplied')
                })
              }}
            >
              <Field label={t('cmuEtaLabel')}>
                <input
                  type="number"
                  min={5}
                  max={1440}
                  value={eta}
                  onChange={(e) => setEta(e.target.value)}
                  className={inputClass}
                />
              </Field>
              <Field label={t('cmuMessageLabel')}>
                <textarea
                  value={applyMessage}
                  onChange={(e) => setApplyMessage(e.target.value)}
                  placeholder={t('cmuMessagePlaceholder')}
                  rows={2}
                  className={inputClass}
                />
              </Field>
              <Field label={t('cmuFieldContactPhone')}>
                <input
                  value={applyPhone}
                  onChange={(e) => setApplyPhone(e.target.value)}
                  placeholder={t('cmuPhonePlaceholder')}
                  className={inputClass}
                />
              </Field>
              {formError && (
                <p role="alert" className="text-sm font-semibold text-red-800">{formError}</p>
              )}
              <button type="submit" disabled={busy} className={primaryBtn}>
                {t('cmuApplySubmit')}
              </button>
            </form>
          )}

          {canReportCompletion(post, userId) && (
            <form
              className="space-y-2 rounded-xl border border-neutral-300 bg-neutral-50 p-3"
              onSubmit={(e: FormEvent) => {
                e.preventDefault()
                void run(async () => {
                  await reportCompletion({ postId: post.id, note: completionNote })
                  const failures = await uploadPhotos(
                    'help',
                    post.id,
                    'completion',
                    completionFiles,
                  )
                  setCompletionFiles([])
                  return failures.length > 0
                    ? t('cmuActionFailed', { message: failures[0] })
                    : t('cmuCompletionReportedDone')
                })
              }}
            >
              <Field label={t('cmuCompletionNoteLabel')}>
                <textarea
                  value={completionNote}
                  onChange={(e) => setCompletionNote(e.target.value)}
                  placeholder={t('cmuCompletionNotePlaceholder')}
                  rows={2}
                  className={inputClass}
                />
              </Field>
              <PhotoPicker
                files={completionFiles}
                existingCount={0}
                max={HELP_PHOTO_MAX}
                onChange={setCompletionFiles}
                label={t('cmuAddCompletionPhoto')}
              />
              <button type="submit" disabled={busy} className={primaryBtn}>
                {t('cmuReportCompletion')}
              </button>
            </form>
          )}

          {showCancel && (
            <CancelForm
              busy={busy}
              onSubmit={(reason) =>
                void run(async () => {
                  await cancelHelpPost({ postId: post.id, reason })
                  setShowCancel(false)
                  return t('cmuPostCancelled')
                })
              }
            />
          )}
          {showReport && (
            <ReportForm
              busy={busy}
              onSubmit={(reason, detailText) =>
                void run(async () => {
                  await reportCommunityPost({
                    targetType: 'help',
                    targetId: post.id,
                    reason,
                    detail: detailText,
                  })
                  setShowReport(false)
                  return t('cmuReportDone')
                })
              }
            />
          )}
        </div>
      </SectionCard>

      <SectionCard
        title={t('cmuApplicationsTitle', { count: detail.applications.length })}
      >
        {detail.applications.length === 0 ? (
          <p className="text-sm font-semibold text-neutral-500">{t('cmuNoApplications')}</p>
        ) : (
          <ul className="space-y-3">
            {detail.applications.map((app) => (
              <li key={app.id} className="rounded-xl border border-neutral-200 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <AuthorTrust author={app.applicant} />
                  <Badge tone={app.status === 'selected' ? 'success' : 'neutral'}>
                    {t(
                      app.status === 'pending'
                        ? 'cmuAppPending'
                        : app.status === 'selected'
                          ? 'cmuAppSelected'
                          : app.status === 'rejected'
                            ? 'cmuAppRejected'
                            : 'cmuAppWithdrawn',
                    )}
                  </Badge>
                </div>
                <p className="mt-1 text-[15px] font-semibold text-neutral-800">
                  {t('cmuEtaLine', { minutes: app.etaMinutes })}
                </p>
                {app.message && (
                  <p className="mt-0.5 text-[15px] break-words text-neutral-700">{app.message}</p>
                )}
                {canSelectApplication(post, app) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (!window.confirm(t('cmuConfirmSelect'))) return
                      void run(async () => {
                        await selectApplication(app.id)
                        return t('cmuMatched')
                      })
                    }}
                    className={`${primaryBtn} mt-2`}
                  >
                    {t('cmuSelectHelper')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <SectionCard title={t('cmuReviewsTitle')}>
        <div className="space-y-3">
          <ReviewList reviews={detail.reviews} />
          {canReview(post.status === 'completed', isParticipant, detail.reviews, userId) && (
            <ReviewForm
              busy={busy}
              onSubmit={(rating, comment) =>
                void run(async () => {
                  await reviewCommunity({
                    context: 'help',
                    postId: post.id,
                    rating,
                    comment,
                  })
                  return t('cmuReviewDone')
                })
              }
            />
          )}
        </div>
      </SectionCard>
    </div>
  )
}

function MarketDetailView({
  detail,
  userId,
  busy,
  run,
  defaultPhone,
  onBack,
  onEdit,
}: {
  detail: MarketDetail
  userId: string
  busy: boolean
  run: RunFn
  defaultPhone: string
  onBack: () => void
  onEdit: () => void
}) {
  const { t, locale } = useI18n()
  const { post } = detail
  const [showInquire, setShowInquire] = useState(false)
  const [showCancel, setShowCancel] = useState(false)
  const [showReport, setShowReport] = useState(false)
  const [inquiryMessage, setInquiryMessage] = useState('')
  const [offerText, setOfferText] = useState('')
  const [inquiryPhone, setInquiryPhone] = useState(defaultPhone)
  const [deliveryByInquiry, setDeliveryByInquiry] = useState<Record<string, DeliveryMethod>>({})
  const [formError, setFormError] = useState('')
  const myInquiry = detail.inquiries.find(
    (inq) => inq.inquirer.id === userId && inq.status !== 'withdrawn',
  )
  const isParticipant = post.isMine || post.buyerId === userId

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className={ghostBtn}>
        ← {t('cmuBackToList')}
      </button>
      <SectionCard
        title={post.title}
        description={`${post.region} · ${t(MARKET_CATEGORY_KEYS[post.category])} · ${t(MARKET_CONDITION_KEYS[post.condition])}`}
        action={
          <Badge tone={statusTone(post.status)}>{t(MARKET_STATUS_KEYS[post.status])}</Badge>
        }
      >
        <div className="space-y-3">
          <p className="text-lg font-extrabold text-neutral-950 tabular-nums">
            {post.kind === 'sale' && post.priceKrw !== null
              ? t('cmuPriceLine', { amount: post.priceKrw.toLocaleString(locale) })
              : t(MARKET_KIND_KEYS[post.kind])}
          </p>
          {post.kind === 'exchange' && post.exchangeWant && (
            <p className="text-[15px] font-semibold break-words text-neutral-800">
              {t('cmuExchangeWantLine', { want: post.exchangeWant })}
            </p>
          )}
          {post.description && (
            <p className="text-[15px] leading-relaxed break-words whitespace-pre-wrap text-neutral-900">
              {post.description}
            </p>
          )}
          {post.deliveryMethod && (
            <p className="text-sm font-bold text-neutral-700">
              {t('cmuDeliveryLabel')}:{' '}
              {t(post.deliveryMethod === 'direct' ? 'cmuDeliveryDirect' : 'cmuDeliveryParcel')}
            </p>
          )}
          <AuthorTrust author={post.author} />
          {post.hidden && <Badge tone="danger">{t('cmuHiddenBadge')}</Badge>}
          <PhotoGrid
            photos={detail.photos}
            busy={busy}
            onDelete={
              post.isMine && post.status === 'open'
                ? (photo) =>
                    void run(async () => {
                      await deleteCommunityPhoto(photo.id)
                      return t('cmuPhotoDeleted')
                    })
                : undefined
            }
          />
          {post.status === 'cancelled' && post.cancelReason && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold break-words text-red-900">
              {t('cmuCancelReasonLabel')}: {post.cancelReason}
            </p>
          )}
          <ContactCard title={t('cmuSellerContact')} contact={detail.sellerContact} />
          <ContactCard title={t('cmuBuyerContact')} contact={detail.buyerContact} />
          {!detail.sellerContact && !detail.buyerContact && (
            <p className="text-sm font-semibold text-neutral-500">{t('cmuContactHidden')}</p>
          )}

          <div className="flex flex-wrap gap-2">
            {canInquireMarket(post) && !showInquire && (
              <button type="button" onClick={() => setShowInquire(true)} className={primaryBtn}>
                {t('cmuInquire')}
              </button>
            )}
            {myInquiry?.status === 'pending' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await withdrawInquiry(myInquiry.id)
                    return t('cmuWithdrawn')
                  })
                }
                className={ghostBtn}
              >
                {t('cmuWithdrawInquiry')}
              </button>
            )}
            {canCompleteMarket(post, userId) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (!window.confirm(t('cmuConfirmComplete'))) return
                  void run(async () => {
                    await completeMarket(post.id)
                    return t('cmuTradeCompleted')
                  })
                }}
                className={primaryBtn}
              >
                {t('cmuCompleteTrade')}
              </button>
            )}
            {canEditMarket(post) && (
              <button type="button" onClick={onEdit} className={ghostBtn}>
                {t('cmuEditPost')}
              </button>
            )}
            {post.status === 'reserved' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (!window.confirm(t('edgeNoshowConfirm'))) return
                  void run(async () => {
                    await reportNoshow({ context: 'market', postId: post.id })
                    return t('edgeNoshowDone')
                  })
                }}
                className={ghostBtn}
              >
                {t('edgeNoshowButton')}
              </button>
            )}
            {canCancelMarket(post, userId) && !showCancel && (
              <button type="button" onClick={() => setShowCancel(true)} className={dangerBtn}>
                {t('cmuCancelTrade')}
              </button>
            )}
            {!post.isMine && (
              <>
                <button
                  type="button"
                  onClick={() => setShowReport((prev) => !prev)}
                  className={ghostBtn}
                >
                  {t('cmuReport')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (!window.confirm(t('cmuConfirmBlock'))) return
                    void run(
                      async () => {
                        await blockOperator(post.author.id)
                        return t('cmuBlockDone')
                      },
                      async () => onBack(),
                    )
                  }}
                  className={ghostBtn}
                >
                  {t('cmuBlock')}
                </button>
              </>
            )}
          </div>

          {showInquire && canInquireMarket(post) && (
            <form
              className="space-y-2 rounded-xl border border-neutral-300 bg-neutral-50 p-3"
              onSubmit={(e: FormEvent) => {
                e.preventDefault()
                const validation = validateInquiry(
                  { message: inquiryMessage, offerText },
                  locale,
                )
                if (validation) {
                  setFormError(validation)
                  return
                }
                void run(async () => {
                  await inquireMarket({
                    postId: post.id,
                    message: inquiryMessage,
                    offerText,
                    contactPhone: inquiryPhone,
                  })
                  setShowInquire(false)
                  return t('cmuInquirySent')
                })
              }}
            >
              <Field label={t('cmuMessageLabel')}>
                <textarea
                  value={inquiryMessage}
                  onChange={(e) => setInquiryMessage(e.target.value)}
                  placeholder={t('cmuInquiryMessagePlaceholder')}
                  rows={2}
                  className={inputClass}
                />
              </Field>
              <Field label={t('cmuOfferLabel')}>
                <input
                  value={offerText}
                  onChange={(e) => setOfferText(e.target.value)}
                  placeholder={t('cmuOfferPlaceholder')}
                  className={inputClass}
                />
              </Field>
              <Field label={t('cmuFieldContactPhone')}>
                <input
                  value={inquiryPhone}
                  onChange={(e) => setInquiryPhone(e.target.value)}
                  placeholder={t('cmuPhonePlaceholder')}
                  className={inputClass}
                />
              </Field>
              {formError && (
                <p role="alert" className="text-sm font-semibold text-red-800">{formError}</p>
              )}
              <button type="submit" disabled={busy} className={primaryBtn}>
                {t('cmuInquirySubmit')}
              </button>
            </form>
          )}

          {showCancel && (
            <CancelForm
              busy={busy}
              onSubmit={(reason) =>
                void run(async () => {
                  const result = await cancelMarketPost({ postId: post.id, reason })
                  setShowCancel(false)
                  return result === 'reopened'
                    ? t('cmuTradeReopened')
                    : t('cmuPostCancelled')
                })
              }
            />
          )}
          {showReport && (
            <ReportForm
              busy={busy}
              onSubmit={(reason, detailText) =>
                void run(async () => {
                  await reportCommunityPost({
                    targetType: 'market',
                    targetId: post.id,
                    reason,
                    detail: detailText,
                  })
                  setShowReport(false)
                  return t('cmuReportDone')
                })
              }
            />
          )}
        </div>
      </SectionCard>

      <SectionCard title={t('cmuInquiriesTitle', { count: detail.inquiries.length })}>
        {detail.inquiries.length === 0 ? (
          <p className="text-sm font-semibold text-neutral-500">{t('cmuNoInquiries')}</p>
        ) : (
          <ul className="space-y-3">
            {detail.inquiries.map((inq) => (
              <li key={inq.id} className="rounded-xl border border-neutral-200 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <AuthorTrust author={inq.inquirer} />
                  <Badge tone={inq.status === 'accepted' ? 'success' : 'neutral'}>
                    {t(
                      inq.status === 'pending'
                        ? 'cmuInqPending'
                        : inq.status === 'accepted'
                          ? 'cmuInqAccepted'
                          : inq.status === 'rejected'
                            ? 'cmuInqRejected'
                            : 'cmuInqWithdrawn',
                    )}
                  </Badge>
                </div>
                <p className="mt-1 text-[15px] break-words text-neutral-800">{inq.message}</p>
                {inq.offerText && (
                  <p className="mt-0.5 text-[15px] font-semibold break-words text-neutral-700">
                    {t('cmuOfferLabel')}: {inq.offerText}
                  </p>
                )}
                {canAcceptInquiry(post, inq) && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-2 text-sm font-bold">
                      {t('cmuDeliveryLabel')}
                      <select
                        value={deliveryByInquiry[inq.id] ?? 'direct'}
                        onChange={(e) =>
                          setDeliveryByInquiry((prev) => ({
                            ...prev,
                            [inq.id]: e.target.value as DeliveryMethod,
                          }))
                        }
                        className="min-h-11 rounded-lg border border-neutral-300 bg-white px-2 py-1.5"
                      >
                        {DELIVERY_METHODS.map((method) => (
                          <option key={method} value={method}>
                            {t(method === 'direct' ? 'cmuDeliveryDirect' : 'cmuDeliveryParcel')}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (!window.confirm(t('cmuConfirmAccept'))) return
                        void run(async () => {
                          await acceptInquiry({
                            inquiryId: inq.id,
                            deliveryMethod: deliveryByInquiry[inq.id] ?? 'direct',
                          })
                          return t('cmuTradeReserved')
                        })
                      }}
                      className={primaryBtn}
                    >
                      {t('cmuAcceptInquiry')}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <SectionCard title={t('cmuReviewsTitle')}>
        <div className="space-y-3">
          <ReviewList reviews={detail.reviews} />
          {canReview(post.status === 'completed', isParticipant, detail.reviews, userId) && (
            <ReviewForm
              busy={busy}
              onSubmit={(rating, comment) =>
                void run(async () => {
                  await reviewCommunity({
                    context: 'market',
                    postId: post.id,
                    rating,
                    comment,
                  })
                  return t('cmuReviewDone')
                })
              }
            />
          )}
        </div>
      </SectionCard>
    </div>
  )
}

function PropertySelect({
  properties,
  value,
  onChange,
}: {
  properties: Property[]
  value: string
  onChange: (id: string) => void
}) {
  const { t } = useI18n()
  return (
    <Field label={t('cmuFieldProperty')}>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={inputClass}
      >
        {properties.map((property) => (
          <option key={property.id} value={property.id}>
            {property.name}
            {property.basics?.addressArea ? ` · ${property.basics.addressArea}` : ''}
          </option>
        ))}
      </select>
    </Field>
  )
}

function HelpForm({
  properties,
  status,
  editDetail,
  busy,
  run,
  onBack,
  onDone,
}: {
  properties: Property[]
  status: CommunityMyStatus | null
  editDetail: HelpDetail | null
  busy: boolean
  run: RunFn
  onBack: () => void
  onDone: (postId: string) => void
}) {
  const { t, locale } = useI18n()
  const editing = editDetail?.post ?? null
  // 새 글 초안 복원. 상세 주소·연락처는 민감 정보라 초안에 저장하지 않는다.
  const [helpDraft] = useState(() =>
    editing
      ? null
      : loadDraft<{
          propertyId: string
          category: string
          region: string
          description: string
          reward: string
          deadlineOption: DeadlineOption
        }>('community-help'),
  )
  const [propertyId, setPropertyId] = useState(
    editing?.propertyId ?? helpDraft?.propertyId ?? properties[0]?.id ?? '',
  )
  const [category, setCategory] = useState<string>(
    editing?.category ?? helpDraft?.category ?? 'doorlock',
  )
  const [region, setRegion] = useState(
    editing?.region ??
      helpDraft?.region ??
      status?.defaultRegion ??
      properties[0]?.basics?.addressArea ??
      '',
  )
  const [description, setDescription] = useState(
    editing?.description ?? helpDraft?.description ?? '',
  )
  const [reward, setReward] = useState(
    String(editing?.rewardKrw ?? helpDraft?.reward ?? 50000),
  )
  const [deadlineOption, setDeadlineOption] = useState<DeadlineOption | 'keep'>(
    editing ? 'keep' : (helpDraft?.deadlineOption ?? '1h'),
  )
  const [exactAddress, setExactAddress] = useState(
    editDetail?.requesterContact?.address ?? status?.defaultAddress ?? '',
  )
  const [contactPhone, setContactPhone] = useState(
    editDetail?.requesterContact?.phone ?? status?.defaultPhone ?? '',
  )
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    if (editing) return
    if (!description.trim()) {
      clearDraft('community-help')
      return
    }
    saveDraft('community-help', {
      propertyId,
      category,
      region,
      description,
      reward,
      deadlineOption: deadlineOption === 'keep' ? '1h' : deadlineOption,
    })
  }, [editing, propertyId, category, region, description, reward, deadlineOption])

  function handlePropertyChange(id: string) {
    setPropertyId(id)
    const property = properties.find((p) => p.id === id)
    if (property?.basics?.addressArea) setRegion(property.basics.addressArea)
    if (property?.basics) {
      const address = [property.basics.addressDetail, property.basics.unitInfo]
        .filter(Boolean)
        .join(' ')
      if (address) setExactAddress(address)
      if (property.basics.operatorPhone) setContactPhone(property.basics.operatorPhone)
    }
  }

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className={ghostBtn}>
        ← {t('cmuBackToList')}
      </button>
      {helpDraft?.description && (
        <p role="status" className="rounded-lg bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-900">
          {t('edgeDraftRestored')}
        </p>
      )}
      <SectionCard title={editing ? t('cmuEditPost') : t('cmuNewHelp')}>
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            const deadlineAt =
              deadlineOption === 'keep' && editing
                ? editing.deadlineAt
                : deadlineForOption(deadlineOption as DeadlineOption)
            const input = {
              propertyId,
              category,
              region,
              description,
              rewardKrw: Number(reward),
              deadlineAt,
              exactAddress,
              contactPhone,
            }
            // 수정에서 마감을 그대로 두는 경우 지난 마감은 서버가 막지 않지만
            // 화면 검증은 새 글 기준으로만 적용한다.
            if (!(editing && deadlineOption === 'keep')) {
              const validation = validateHelpPost(input, locale)
              if (validation) {
                setError(validation)
                return
              }
            } else if (!propertyId) {
              setError(t('cmuVerifiedOnlyBody'))
              return
            }
            setError('')
            void run(
              async () => {
                let postId = editing?.id ?? ''
                if (editing) {
                  await updateHelpPost(editing.id, input)
                } else {
                  postId = await createHelpPost(input)
                }
                const failures = await uploadPhotos('help', postId, 'post', files)
                setFiles([])
                if (failures.length > 0) {
                  return t('cmuActionFailed', { message: failures[0] })
                }
                return editing ? t('cmuPostUpdated') : t('cmuHelpCreated')
              },
              async () => {
                if (editing) onDone(editing.id)
              },
              setError,
            ).then((ok) => {
              // 새 글은 목록 갱신 뒤 상세를 열 수 있게 목록으로 돌아간다.
              if (ok && !editing) {
                clearDraft('community-help')
                onBack()
              }
            })
          }}
        >
          <PropertySelect
            properties={properties}
            value={propertyId}
            onChange={handlePropertyChange}
          />
          <Field label={t('cmuFieldCategory')}>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={inputClass}
            >
              {HELP_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {t(HELP_CATEGORY_KEYS[cat])}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('cmuFieldRegion')}>
            <input
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              placeholder={t('cmuRegionPlaceholder')}
              className={inputClass}
            />
          </Field>
          <Field label={t('cmuFieldDescription')}>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('cmuDescriptionPlaceholderHelp')}
              rows={4}
              className={inputClass}
            />
          </Field>
          <Field label={t('cmuFieldReward')}>
            <input
              type="number"
              min={10000}
              max={300000}
              step={1000}
              value={reward}
              onChange={(e) => setReward(e.target.value)}
              className={inputClass}
            />
          </Field>
          <fieldset>
            <legend className="mb-1 text-sm font-extrabold text-neutral-800">
              {t('cmuFieldDeadline')}
            </legend>
            <div className="flex flex-wrap gap-2">
              {editing && (
                <button
                  type="button"
                  aria-pressed={deadlineOption === 'keep'}
                  onClick={() => setDeadlineOption('keep')}
                  className={`min-h-11 rounded-full px-3 py-1.5 text-sm font-bold ${
                    deadlineOption === 'keep'
                      ? 'bg-neutral-900 text-white'
                      : 'border border-neutral-300 bg-white text-neutral-700'
                  }`}
                >
                  {t('cmuDeadlineAt', {
                    time: formatDateTime(editing.deadlineAt, locale),
                  })}
                </button>
              )}
              {DEADLINE_OPTIONS.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={deadlineOption === option}
                  onClick={() => setDeadlineOption(option)}
                  className={`min-h-11 rounded-full px-3 py-1.5 text-sm font-bold ${
                    deadlineOption === option
                      ? 'bg-neutral-900 text-white'
                      : 'border border-neutral-300 bg-white text-neutral-700'
                  }`}
                >
                  {t(DEADLINE_KEYS[option])}
                </button>
              ))}
            </div>
          </fieldset>
          <Field label={t('cmuFieldExactAddress')}>
            <input
              value={exactAddress}
              onChange={(e) => setExactAddress(e.target.value)}
              placeholder={t('cmuAddressPlaceholder')}
              className={inputClass}
            />
          </Field>
          <Field label={t('cmuFieldContactPhone')}>
            <input
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              placeholder={t('cmuPhonePlaceholder')}
              className={inputClass}
            />
          </Field>
          {editDetail && editDetail.photos.length > 0 && (
            <PhotoGrid photos={editDetail.photos} />
          )}
          <PhotoPicker
            files={files}
            existingCount={editDetail?.photos.filter((p) => p.kind === 'post').length ?? 0}
            max={HELP_PHOTO_MAX}
            onChange={setFiles}
          />
          {error && (
            <p
              role="alert"
              ref={(el) => el?.scrollIntoView({ block: 'nearest' })}
              className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-bold break-words text-red-900"
            >
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || properties.length === 0} className={primaryBtn}>
              {editing ? t('cmuSaveEdit') : t('cmuSubmitPost')}
            </button>
            <button type="button" onClick={onBack} className={ghostBtn}>
              {t('cancel')}
            </button>
          </div>
        </form>
      </SectionCard>
    </div>
  )
}

function MarketForm({
  properties,
  status,
  editDetail,
  busy,
  run,
  onBack,
  onDone,
}: {
  properties: Property[]
  status: CommunityMyStatus | null
  editDetail: MarketDetail | null
  busy: boolean
  run: RunFn
  onBack: () => void
  onDone: (postId: string) => void
}) {
  const { t, locale } = useI18n()
  const editing = editDetail?.post ?? null
  // 새 글 초안 복원. 상세 주소·연락처는 민감 정보라 초안에 저장하지 않는다.
  const [marketDraft] = useState(() =>
    editing
      ? null
      : loadDraft<{
          propertyId: string
          kind: string
          category: string
          condition: string
          title: string
          description: string
          price: string
          exchangeWant: string
          region: string
        }>('community-market'),
  )
  const [propertyId, setPropertyId] = useState(
    editing?.propertyId ?? marketDraft?.propertyId ?? properties[0]?.id ?? '',
  )
  const [kind, setKind] = useState<string>(editing?.kind ?? marketDraft?.kind ?? 'sale')
  const [category, setCategory] = useState<string>(
    editing?.category ?? marketDraft?.category ?? 'bedding',
  )
  const [condition, setCondition] = useState<string>(
    editing?.condition ?? marketDraft?.condition ?? 'like_new',
  )
  const [title, setTitle] = useState(editing?.title ?? marketDraft?.title ?? '')
  const [description, setDescription] = useState(
    editing?.description ?? marketDraft?.description ?? '',
  )
  const [price, setPrice] = useState(
    editing?.priceKrw !== null && editing?.priceKrw !== undefined
      ? String(editing.priceKrw)
      : (marketDraft?.price ?? ''),
  )
  const [exchangeWant, setExchangeWant] = useState(
    editing?.exchangeWant ?? marketDraft?.exchangeWant ?? '',
  )
  const [region, setRegion] = useState(
    editing?.region ??
      marketDraft?.region ??
      status?.defaultRegion ??
      properties[0]?.basics?.addressArea ??
      '',
  )
  const [exactAddress, setExactAddress] = useState(
    editDetail?.sellerContact?.address ?? status?.defaultAddress ?? '',
  )
  const [contactPhone, setContactPhone] = useState(
    editDetail?.sellerContact?.phone ?? status?.defaultPhone ?? '',
  )
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    if (editing) return
    if (!title.trim() && !description.trim()) {
      clearDraft('community-market')
      return
    }
    saveDraft('community-market', {
      propertyId,
      kind,
      category,
      condition,
      title,
      description,
      price,
      exchangeWant,
      region,
    })
  }, [
    editing,
    propertyId,
    kind,
    category,
    condition,
    title,
    description,
    price,
    exchangeWant,
    region,
  ])

  function handlePropertyChange(id: string) {
    setPropertyId(id)
    const property = properties.find((p) => p.id === id)
    if (property?.basics?.addressArea) setRegion(property.basics.addressArea)
    if (property?.basics) {
      const address = [property.basics.addressDetail, property.basics.unitInfo]
        .filter(Boolean)
        .join(' ')
      if (address) setExactAddress(address)
      if (property.basics.operatorPhone) setContactPhone(property.basics.operatorPhone)
    }
  }

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className={ghostBtn}>
        ← {t('cmuBackToList')}
      </button>
      {(marketDraft?.title || marketDraft?.description) && (
        <p role="status" className="rounded-lg bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-900">
          {t('edgeDraftRestored')}
        </p>
      )}
      <SectionCard title={editing ? t('cmuEditPost') : t('cmuNewMarket')}>
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            const input = {
              propertyId,
              kind,
              category,
              condition,
              title,
              description,
              priceKrw: price.trim() === '' ? null : Number(price),
              exchangeWant,
              region,
              exactAddress,
              contactPhone,
            }
            const validation = validateMarketPost(input, locale)
            if (validation) {
              setError(validation)
              return
            }
            if (!propertyId) {
              setError(t('cmuVerifiedOnlyBody'))
              return
            }
            setError('')
            void run(
              async () => {
                let postId = editing?.id ?? ''
                if (editing) {
                  await updateMarketPost(editing.id, input)
                } else {
                  postId = await createMarketPost(input)
                }
                const failures = await uploadPhotos('market', postId, 'post', files)
                setFiles([])
                if (failures.length > 0) {
                  return t('cmuActionFailed', { message: failures[0] })
                }
                return editing ? t('cmuPostUpdated') : t('cmuMarketCreated')
              },
              async () => {
                if (editing) onDone(editing.id)
              },
              setError,
            ).then((ok) => {
              if (ok && !editing) {
                clearDraft('community-market')
                onBack()
              }
            })
          }}
        >
          <PropertySelect
            properties={properties}
            value={propertyId}
            onChange={handlePropertyChange}
          />
          <Field label={t('cmuFieldKind')}>
            <select value={kind} onChange={(e) => setKind(e.target.value)} className={inputClass}>
              {MARKET_KINDS.map((value) => (
                <option key={value} value={value}>
                  {t(MARKET_KIND_KEYS[value])}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('cmuFieldTitle')}>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('cmuTitlePlaceholder')}
              className={inputClass}
            />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={t('cmuFieldCategory')}>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className={inputClass}
              >
                {MARKET_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {t(MARKET_CATEGORY_KEYS[cat])}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t('cmuFieldCondition')}>
              <select
                value={condition}
                onChange={(e) => setCondition(e.target.value)}
                className={inputClass}
              >
                {MARKET_CONDITIONS.map((value) => (
                  <option key={value} value={value}>
                    {t(MARKET_CONDITION_KEYS[value])}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {kind === 'sale' && (
            <Field label={t('cmuFieldPrice')}>
              <input
                type="number"
                min={100}
                step={100}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className={inputClass}
              />
            </Field>
          )}
          {kind === 'exchange' && (
            <Field label={t('cmuFieldExchangeWant')}>
              <input
                value={exchangeWant}
                onChange={(e) => setExchangeWant(e.target.value)}
                placeholder={t('cmuExchangeWantPlaceholder')}
                className={inputClass}
              />
            </Field>
          )}
          <Field label={t('cmuFieldRegion')}>
            <input
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              placeholder={t('cmuRegionPlaceholder')}
              className={inputClass}
            />
          </Field>
          <Field label={t('cmuFieldDescription')}>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('cmuDescriptionPlaceholderMarket')}
              rows={3}
              className={inputClass}
            />
          </Field>
          <Field label={t('cmuFieldExactAddress')}>
            <input
              value={exactAddress}
              onChange={(e) => setExactAddress(e.target.value)}
              placeholder={t('cmuAddressPlaceholder')}
              className={inputClass}
            />
          </Field>
          <Field label={t('cmuFieldContactPhone')}>
            <input
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              placeholder={t('cmuPhonePlaceholder')}
              className={inputClass}
            />
          </Field>
          {editDetail && editDetail.photos.length > 0 && (
            <PhotoGrid photos={editDetail.photos} />
          )}
          <PhotoPicker
            files={files}
            existingCount={editDetail?.photos.length ?? 0}
            max={MARKET_PHOTO_MAX}
            onChange={setFiles}
          />
          {error && (
            <p
              role="alert"
              ref={(el) => el?.scrollIntoView({ block: 'nearest' })}
              className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-bold break-words text-red-900"
            >
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || properties.length === 0} className={primaryBtn}>
              {editing ? t('cmuSaveEdit') : t('cmuSubmitPost')}
            </button>
            <button type="button" onClick={onBack} className={ghostBtn}>
              {t('cancel')}
            </button>
          </div>
        </form>
      </SectionCard>
    </div>
  )
}
