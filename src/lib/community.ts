import { getMessages, type Locale } from './i18nCore'

/**
 * 운영자 커뮤니티(긴급 도움·물품 거래) 순수 로직.
 * 상태 전이·검증 규칙은 서버 RPC(20261219040000)와 같은 기준을 쓴다.
 * 주소·연락처는 매칭/거래 확정 뒤 당사자에게만 RPC로 공개되며,
 * 이 모듈의 목록 타입에는 아예 포함하지 않는다.
 */

export const COMMUNITY_PHOTOS_BUCKET = 'community-photos'
export const COMMUNITY_LIST_LIMIT = 200
export const HELP_REWARD_MIN = 10000
export const HELP_REWARD_MAX = 300000
export const HELP_PHOTO_MAX = 5
export const MARKET_PHOTO_MAX = 5
/** 완료 뒤 연락처를 볼 수 있는 기간(일). 지나면 서버가 다시 가린다. */
export const CONTACT_VISIBLE_DAYS_AFTER_COMPLETE = 7

export const HELP_CATEGORIES = [
  'doorlock',
  'hvac',
  'plumbing',
  'electric',
  'cleaning_cover',
  'key_delivery',
  'guest_care',
  'other',
] as const
export type HelpCategory = (typeof HELP_CATEGORIES)[number]

export const MARKET_KINDS = ['sale', 'exchange', 'free'] as const
export type MarketKind = (typeof MARKET_KINDS)[number]

export const MARKET_CATEGORIES = [
  'bedding',
  'appliance',
  'furniture',
  'supplies',
  'cleaning_supplies',
  'interior',
  'other',
] as const
export type MarketCategory = (typeof MARKET_CATEGORIES)[number]

export const MARKET_CONDITIONS = ['new', 'like_new', 'used'] as const
export type MarketCondition = (typeof MARKET_CONDITIONS)[number]

export const DELIVERY_METHODS = ['direct', 'parcel'] as const
export type DeliveryMethod = (typeof DELIVERY_METHODS)[number]

export const REPORT_REASONS = [
  'spam',
  'fraud',
  'prohibited_item',
  'abuse',
  'privacy',
  'other',
] as const
export type ReportReason = (typeof REPORT_REASONS)[number]

export type HelpStatus = 'open' | 'matched' | 'completed' | 'cancelled'
export type EffectiveHelpStatus = HelpStatus | 'expired'
export type MarketStatus = 'open' | 'reserved' | 'completed' | 'cancelled'
export type ApplicationStatus = 'pending' | 'selected' | 'rejected' | 'withdrawn'
export type InquiryStatus = 'pending' | 'accepted' | 'rejected' | 'withdrawn'

export interface CommunityAuthor {
  id: string
  displayName: string
  ratingAverage: number | null
  ratingCount: number
  completedCount: number
}

export interface HelpPost {
  id: string
  author: CommunityAuthor
  isMine: boolean
  propertyId: string | null
  category: HelpCategory
  region: string
  description: string
  rewardKrw: number
  deadlineAt: string
  status: HelpStatus
  matchedHelperId: string | null
  matchedAt: string | null
  completionReportedAt: string | null
  completionNote: string
  completedAt: string | null
  cancelledAt: string | null
  cancelReason: string
  applicationCount: number
  myApplicationStatus: ApplicationStatus | null
  photoCount: number
  hidden: boolean
  createdAt: string
  updatedAt: string
}

export interface HelpApplication {
  id: string
  applicant: CommunityAuthor
  etaMinutes: number
  message: string
  status: ApplicationStatus
  createdAt: string
}

export interface MarketPost {
  id: string
  author: CommunityAuthor
  isMine: boolean
  propertyId: string | null
  kind: MarketKind
  category: MarketCategory
  condition: MarketCondition
  title: string
  description: string
  priceKrw: number | null
  exchangeWant: string
  region: string
  status: MarketStatus
  buyerId: string | null
  deliveryMethod: DeliveryMethod | null
  reservedAt: string | null
  completedAt: string | null
  cancelledAt: string | null
  cancelReason: string
  inquiryCount: number
  myInquiryStatus: InquiryStatus | null
  photoCount: number
  hidden: boolean
  createdAt: string
  updatedAt: string
}

export interface MarketInquiry {
  id: string
  inquirer: CommunityAuthor
  message: string
  offerText: string
  status: InquiryStatus
  createdAt: string
}

export interface CommunityReview {
  id: string
  reviewerId: string
  revieweeId: string
  rating: number
  comment: string
  createdAt: string
}

export interface CommunityPhoto {
  id: string
  kind: 'post' | 'completion'
  fileName: string
  signedUrl?: string
  createdAt: string
}

/** 매칭/거래 확정 뒤 당사자에게만 오는 연락 정보. 목록에는 없다. */
export interface CommunityContact {
  name: string
  phone: string
  address: string
}

export interface HelpDetail {
  post: HelpPost
  applications: HelpApplication[]
  reviews: CommunityReview[]
  photos: CommunityPhoto[]
  /** 요청자 연락처(매칭된 해결자·요청자 본인·관리자만) */
  requesterContact: CommunityContact | null
  /** 해결자 연락처(요청자·해결자 본인·관리자만) */
  helperContact: CommunityContact | null
}

export interface MarketDetail {
  post: MarketPost
  inquiries: MarketInquiry[]
  reviews: CommunityReview[]
  photos: CommunityPhoto[]
  sellerContact: CommunityContact | null
  buyerContact: CommunityContact | null
}

export type CommunityEligibilityReason =
  | 'eligible'
  | 'noProperty'
  | 'inactiveOnly'
  | 'basicsIncomplete'

export interface CommunityEligibility {
  eligible: boolean
  reason: CommunityEligibilityReason
  /** basicsIncomplete일 때 빠진 항목 키 목록 */
  missing: Array<'operatorName' | 'addressArea' | 'operatorPhone'>
}

/**
 * 커뮤니티 자격: 활성 숙소 1개 이상 + 기본정보(운영자 이름·주소 지역·핸드폰) 완료.
 * 발행 여부는 묻지 않는다(서버 community_is_verified와 같은 기준).
 */
export function communityEligibility(
  properties: Array<{
    isActive: boolean
    basics?: {
      operatorName?: string
      addressArea?: string
      operatorPhone?: string
    }
  }>,
): CommunityEligibility {
  if (properties.length === 0) {
    return { eligible: false, reason: 'noProperty', missing: [] }
  }
  const active = properties.filter((p) => p.isActive)
  if (active.length === 0) {
    return { eligible: false, reason: 'inactiveOnly', missing: [] }
  }
  let bestMissing: CommunityEligibility['missing'] | null = null
  for (const p of active) {
    const missing: CommunityEligibility['missing'] = []
    if (!p.basics?.operatorName?.trim()) missing.push('operatorName')
    if (!p.basics?.addressArea?.trim()) missing.push('addressArea')
    if (!p.basics?.operatorPhone?.trim()) missing.push('operatorPhone')
    if (missing.length === 0) {
      return { eligible: true, reason: 'eligible', missing: [] }
    }
    if (bestMissing === null || missing.length < bestMissing.length) {
      bestMissing = missing
    }
  }
  return {
    eligible: false,
    reason: 'basicsIncomplete',
    missing: bestMissing ?? [],
  }
}

export interface CommunityMyStatus {
  verified: boolean
  suspended: boolean
  publishedPropertyCount: number
  displayName: string
  defaultRegion: string
  defaultAddress: string
  defaultPhone: string
  ratingAverage: number | null
  ratingCount: number
  completedCount: number
}

// ---------------------------------------------------------------------------
// 상태 판정
// ---------------------------------------------------------------------------

/** 마감 지난 open 글은 expired로 본다(서버도 같은 판정으로 지원을 막는다). */
export function effectiveHelpStatus(
  post: Pick<HelpPost, 'status' | 'deadlineAt'>,
  now: Date = new Date(),
): EffectiveHelpStatus {
  if (post.status === 'open' && Date.parse(post.deadlineAt) <= now.getTime()) {
    return 'expired'
  }
  return post.status
}

export function isHelpDeadlinePassed(deadlineAt: string, now: Date = new Date()): boolean {
  return Date.parse(deadlineAt) <= now.getTime()
}

/** 지원 가능: 모집 중 + 마감 전 + 내 글 아님 + 중복 지원 아님. */
export function canApplyHelp(
  post: Pick<HelpPost, 'status' | 'deadlineAt' | 'isMine' | 'myApplicationStatus'>,
  now: Date = new Date(),
): boolean {
  return (
    effectiveHelpStatus(post, now) === 'open' &&
    !post.isMine &&
    post.myApplicationStatus !== 'pending' &&
    post.myApplicationStatus !== 'selected'
  )
}

/** 매칭(지원자 선택): 요청자가 모집 중·마감 전에만. */
export function canSelectApplication(
  post: Pick<HelpPost, 'status' | 'deadlineAt' | 'isMine'>,
  application: Pick<HelpApplication, 'status'>,
  now: Date = new Date(),
): boolean {
  return (
    post.isMine &&
    effectiveHelpStatus(post, now) === 'open' &&
    application.status === 'pending'
  )
}

/** 완료 보고: 매칭된 해결자만, 아직 보고 전일 때. */
export function canReportCompletion(
  post: Pick<HelpPost, 'status' | 'matchedHelperId' | 'completionReportedAt'>,
  userId: string,
): boolean {
  return (
    post.status === 'matched' &&
    post.matchedHelperId === userId &&
    !post.completionReportedAt
  )
}

/** 완료 확인: 요청자가 완료 보고를 받은 뒤에만. */
export function canConfirmCompletion(
  post: Pick<HelpPost, 'status' | 'isMine' | 'completionReportedAt'>,
): boolean {
  return post.status === 'matched' && post.isMine && Boolean(post.completionReportedAt)
}

/**
 * 긴급 도움 취소: 요청자는 완료 전까지, 매칭된 해결자는 매칭 뒤 완료 전까지.
 * 완료·이미 취소된 글은 취소할 수 없다.
 */
export function canCancelHelp(
  post: Pick<HelpPost, 'status' | 'isMine' | 'matchedHelperId'>,
  userId: string,
): boolean {
  if (post.status === 'completed' || post.status === 'cancelled') return false
  if (post.isMine) return true
  return post.status === 'matched' && post.matchedHelperId === userId
}

export function canEditHelp(
  post: Pick<HelpPost, 'status' | 'isMine'>,
): boolean {
  return post.isMine && post.status === 'open'
}

/** 문의 가능: 거래 중 + 내 글 아님 + 중복 문의 아님. */
export function canInquireMarket(
  post: Pick<MarketPost, 'status' | 'isMine' | 'myInquiryStatus'>,
): boolean {
  return (
    post.status === 'open' &&
    !post.isMine &&
    post.myInquiryStatus !== 'pending' &&
    post.myInquiryStatus !== 'accepted'
  )
}

export function canAcceptInquiry(
  post: Pick<MarketPost, 'status' | 'isMine'>,
  inquiry: Pick<MarketInquiry, 'status'>,
): boolean {
  return post.isMine && post.status === 'open' && inquiry.status === 'pending'
}

/** 거래 완료: 확정 뒤 판매자·구매자 모두 표시할 수 있다. */
export function canCompleteMarket(
  post: Pick<MarketPost, 'status' | 'isMine' | 'buyerId'>,
  userId: string,
): boolean {
  return post.status === 'reserved' && (post.isMine || post.buyerId === userId)
}

/**
 * 물품 취소: 판매자는 완료 전까지, 구매자는 확정 뒤에만.
 * 구매자 취소는 글을 다시 열고, 판매자 취소는 글을 닫는다(서버 규칙).
 */
export function canCancelMarket(
  post: Pick<MarketPost, 'status' | 'isMine' | 'buyerId'>,
  userId: string,
): boolean {
  if (post.status === 'completed' || post.status === 'cancelled') return false
  if (post.isMine) return true
  return post.status === 'reserved' && post.buyerId === userId
}

export function canEditMarket(post: Pick<MarketPost, 'status' | 'isMine'>): boolean {
  return post.isMine && post.status === 'open'
}

/** 후기: 완료된 거래의 당사자만, 한 번만. */
export function canReview(
  completed: boolean,
  isParticipant: boolean,
  reviews: Pick<CommunityReview, 'reviewerId'>[],
  userId: string,
): boolean {
  return (
    completed &&
    isParticipant &&
    !reviews.some((review) => review.reviewerId === userId)
  )
}

/**
 * 연락처 공개 기간 판정(화면 안내용, 최종 판정은 서버 RPC).
 * 매칭/확정 중이거나 완료 후 7일 이내일 때만 당사자에게 보인다.
 */
export function contactVisibleNow(
  status: string,
  completedAt: string | null,
  now: Date = new Date(),
): boolean {
  if (status === 'matched' || status === 'reserved') return true
  if (status !== 'completed' || !completedAt) return false
  const limit =
    Date.parse(completedAt) + CONTACT_VISIBLE_DAYS_AFTER_COMPLETE * 24 * 60 * 60 * 1000
  return now.getTime() <= limit
}

// ---------------------------------------------------------------------------
// 입력 검증 (서버와 같은 규칙, 문구는 중앙 사전)
// ---------------------------------------------------------------------------

function textLength(value: string): number {
  return value.trim().length
}

export interface HelpPostInput {
  category: string
  region: string
  description: string
  rewardKrw: number
  deadlineAt: string
  exactAddress: string
  contactPhone: string
}

export function validateHelpPost(
  input: HelpPostInput,
  locale: Locale = 'ko',
  now: Date = new Date(),
): string | null {
  const m = getMessages(locale)
  if (!HELP_CATEGORIES.includes(input.category as HelpCategory)) return m.cmuErrCategory
  if (textLength(input.region) < 1 || textLength(input.region) > 80) return m.cmuErrRegion
  if (textLength(input.description) < 5 || textLength(input.description) > 2000) {
    return m.cmuErrDescription
  }
  if (
    !Number.isInteger(input.rewardKrw) ||
    input.rewardKrw < HELP_REWARD_MIN ||
    input.rewardKrw > HELP_REWARD_MAX
  ) {
    return m.cmuErrReward
  }
  const deadline = Date.parse(input.deadlineAt)
  if (Number.isNaN(deadline) || deadline <= now.getTime()) return m.cmuErrDeadlinePast
  if (deadline > now.getTime() + 7 * 24 * 60 * 60 * 1000) return m.cmuErrDeadlineFar
  if (textLength(input.exactAddress) < 2 || textLength(input.exactAddress) > 300) {
    return m.cmuErrAddress
  }
  if (!isPlausiblePhone(input.contactPhone)) return m.cmuErrPhone
  return null
}

export interface MarketPostInput {
  kind: string
  category: string
  condition: string
  title: string
  description: string
  priceKrw: number | null
  exchangeWant: string
  region: string
  exactAddress: string
  contactPhone: string
}

export function validateMarketPost(
  input: MarketPostInput,
  locale: Locale = 'ko',
): string | null {
  const m = getMessages(locale)
  if (!MARKET_KINDS.includes(input.kind as MarketKind)) return m.cmuErrKind
  if (!MARKET_CATEGORIES.includes(input.category as MarketCategory)) return m.cmuErrCategory
  if (!MARKET_CONDITIONS.includes(input.condition as MarketCondition)) {
    return m.cmuErrCondition
  }
  if (textLength(input.title) < 2 || textLength(input.title) > 100) return m.cmuErrTitle
  if (textLength(input.description) > 2000) return m.cmuErrDescription
  if (input.kind === 'sale') {
    if (
      input.priceKrw === null ||
      !Number.isInteger(input.priceKrw) ||
      input.priceKrw < 100 ||
      input.priceKrw > 100000000
    ) {
      return m.cmuErrPrice
    }
  }
  if (input.kind === 'exchange' && textLength(input.exchangeWant) < 1) {
    return m.cmuErrExchangeWant
  }
  if (textLength(input.exchangeWant) > 200) return m.cmuErrExchangeWant
  if (textLength(input.region) < 1 || textLength(input.region) > 80) return m.cmuErrRegion
  if (textLength(input.exactAddress) < 2 || textLength(input.exactAddress) > 300) {
    return m.cmuErrAddress
  }
  if (!isPlausiblePhone(input.contactPhone)) return m.cmuErrPhone
  return null
}

/** 숫자 9~15자리(국가번호 포함)면 통과. 형식 강제는 하지 않는다. */
export function isPlausiblePhone(value: string): boolean {
  const digits = value.replace(/\D/g, '')
  return digits.length >= 9 && digits.length <= 15 && textLength(value) <= 30
}

export function validateApplication(
  input: { etaMinutes: number; message: string },
  locale: Locale = 'ko',
): string | null {
  const m = getMessages(locale)
  if (
    !Number.isInteger(input.etaMinutes) ||
    input.etaMinutes < 5 ||
    input.etaMinutes > 1440
  ) {
    return m.cmuErrEta
  }
  if (textLength(input.message) > 500) return m.cmuErrMessageLong
  return null
}

export function validateInquiry(
  input: { message: string; offerText: string },
  locale: Locale = 'ko',
): string | null {
  const m = getMessages(locale)
  if (textLength(input.message) < 1 || textLength(input.message) > 500) {
    return m.cmuErrInquiryMessage
  }
  if (textLength(input.offerText) > 200) return m.cmuErrExchangeWant
  return null
}

export function validateReview(
  input: { rating: number; comment: string },
  locale: Locale = 'ko',
): string | null {
  const m = getMessages(locale)
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
    return m.cmuErrRating
  }
  if (textLength(input.comment) > 500) return m.cmuErrMessageLong
  return null
}

export function validateCancelReason(reason: string, locale: Locale = 'ko'): string | null {
  const m = getMessages(locale)
  if (textLength(reason) < 2) return m.cmuErrCancelReason
  if (textLength(reason) > 500) return m.cmuErrMessageLong
  return null
}

export function validateReport(
  input: { reason: string; detail: string },
  locale: Locale = 'ko',
): string | null {
  const m = getMessages(locale)
  if (!REPORT_REASONS.includes(input.reason as ReportReason)) return m.cmuErrReportReason
  if (textLength(input.detail) > 1000) return m.cmuErrMessageLong
  return null
}

/** 사진 장수 상한. 이미 올린 장수 + 새로 고른 장수가 상한을 넘으면 오류 문구 키. */
export function photoLimitExceeded(
  existing: number,
  adding: number,
  max: number,
): boolean {
  return existing + adding > max
}

// ---------------------------------------------------------------------------
// 마감 선택지·정렬·표시 보조
// ---------------------------------------------------------------------------

export type DeadlineOption = '30m' | '1h' | '3h' | 'today'
export const DEADLINE_OPTIONS: DeadlineOption[] = ['30m', '1h', '3h', 'today']

/** 마감 시각 계산. 'today'는 한국 시간 오늘 23:59. */
export function deadlineForOption(option: DeadlineOption, now: Date = new Date()): string {
  if (option === '30m') return new Date(now.getTime() + 30 * 60 * 1000).toISOString()
  if (option === '1h') return new Date(now.getTime() + 60 * 60 * 1000).toISOString()
  if (option === '3h') return new Date(now.getTime() + 3 * 60 * 60 * 1000).toISOString()
  // KST(UTC+9) 기준 오늘 끝. 서버는 미래·7일 이내만 검증한다.
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000)
  const endKst = Date.UTC(
    kst.getUTCFullYear(),
    kst.getUTCMonth(),
    kst.getUTCDate(),
    23,
    59,
    0,
  )
  const end = new Date(endKst - 9 * 60 * 60 * 1000)
  // 자정 직전이면 이미 지났을 수 있어 최소 30분을 보장한다.
  return (end.getTime() > now.getTime()
    ? end
    : new Date(now.getTime() + 30 * 60 * 1000)
  ).toISOString()
}

/** 내 지역 글 우선, 그다음 마감 임박 순. 원본 배열은 바꾸지 않는다. */
export function sortHelpPosts<T extends Pick<HelpPost, 'region' | 'deadlineAt' | 'createdAt'>>(
  posts: T[],
  myRegion: string,
): T[] {
  const region = myRegion.trim()
  return [...posts].sort((a, b) => {
    const aMine = region && a.region.trim() === region ? 0 : 1
    const bMine = region && b.region.trim() === region ? 0 : 1
    if (aMine !== bMine) return aMine - bMine
    const byDeadline = Date.parse(a.deadlineAt) - Date.parse(b.deadlineAt)
    if (byDeadline !== 0) return byDeadline
    return Date.parse(b.createdAt) - Date.parse(a.createdAt)
  })
}

/** 내 지역 글 우선, 그다음 최신순. */
export function sortMarketPosts<T extends Pick<MarketPost, 'region' | 'createdAt'>>(
  posts: T[],
  myRegion: string,
): T[] {
  const region = myRegion.trim()
  return [...posts].sort((a, b) => {
    const aMine = region && a.region.trim() === region ? 0 : 1
    const bMine = region && b.region.trim() === region ? 0 : 1
    if (aMine !== bMine) return aMine - bMine
    return Date.parse(b.createdAt) - Date.parse(a.createdAt)
  })
}

/** 새 글 강조 대상: 내 글이 아닌 모집 중 글의 생성 시각. */
export function communityAlertItems(
  help: Pick<HelpPost, 'createdAt' | 'isMine' | 'status'>[],
  market: Pick<MarketPost, 'createdAt' | 'isMine' | 'status'>[],
): { createdAt: string }[] {
  return [
    ...help.filter((p) => !p.isMine && p.status === 'open'),
    ...market.filter((p) => !p.isMine && p.status === 'open'),
  ].map((p) => ({ createdAt: p.createdAt }))
}

/** 메뉴 배지 숫자: 다른 운영자의 모집 중 긴급 도움 수. */
export function openHelpBadgeCount(
  help: Pick<HelpPost, 'isMine' | 'status' | 'deadlineAt'>[],
  now: Date = new Date(),
): number {
  return help.filter(
    (p) => !p.isMine && effectiveHelpStatus(p, now) === 'open',
  ).length
}
