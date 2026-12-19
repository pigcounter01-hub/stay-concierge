import { supabase } from './supabase'
import { prepareGuidePhoto } from './guidePhoto'
import {
  COMMUNITY_LIST_LIMIT,
  COMMUNITY_PHOTOS_BUCKET,
  type CommunityAuthor,
  type CommunityContact,
  type CommunityMyStatus,
  type CommunityPhoto,
  type CommunityReview,
  type DeliveryMethod,
  type HelpApplication,
  type HelpDetail,
  type HelpPost,
  type MarketDetail,
  type MarketInquiry,
  type MarketPost,
  type ReportReason,
} from './community'

/**
 * 커뮤니티 API. 읽기도 쓰기도 전부 서버 RPC(security definer)를 거친다.
 * 주소·연락처 컬럼은 클라이언트에 grant하지 않으며,
 * 매칭/거래 확정 뒤 당사자에게만 상세 RPC 응답에 실린다.
 * 사진은 비공개 버킷 + 단기 서명 URL(10분)로만 본다.
 */

function client() {
  if (!supabase) throw new Error('Supabase가 연결되지 않았습니다.')
  return supabase
}

type Row = Record<string, unknown>

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}
function strOrNull(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null
}
function num(value: unknown): number {
  return typeof value === 'number' ? value : Number(value ?? 0) || 0
}
function numOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}
function bool(value: unknown): boolean {
  return value === true
}
function rows(value: unknown): Row[] {
  return Array.isArray(value) ? (value as Row[]) : []
}

function toAuthor(row: Row): CommunityAuthor {
  return {
    id: str(row.id),
    displayName: str(row.display_name),
    ratingAverage: numOrNull(row.rating_average),
    ratingCount: num(row.rating_count),
    completedCount: num(row.completed_count),
  }
}

function toHelpPost(row: Row): HelpPost {
  return {
    id: str(row.id),
    author: toAuthor((row.author as Row) ?? {}),
    isMine: bool(row.is_mine),
    propertyId: strOrNull(row.property_id),
    category: str(row.category) as HelpPost['category'],
    region: str(row.region),
    description: str(row.description),
    rewardKrw: num(row.reward_krw),
    deadlineAt: str(row.deadline_at),
    status: str(row.status) as HelpPost['status'],
    matchedHelperId: strOrNull(row.matched_helper_id),
    matchedAt: strOrNull(row.matched_at),
    completionReportedAt: strOrNull(row.completion_reported_at),
    completionNote: str(row.completion_note),
    completedAt: strOrNull(row.completed_at),
    cancelledAt: strOrNull(row.cancelled_at),
    cancelReason: str(row.cancel_reason),
    applicationCount: num(row.application_count),
    myApplicationStatus: strOrNull(
      row.my_application_status,
    ) as HelpPost['myApplicationStatus'],
    photoCount: num(row.photo_count),
    hidden: bool(row.hidden),
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
  }
}

function toMarketPost(row: Row): MarketPost {
  return {
    id: str(row.id),
    author: toAuthor((row.author as Row) ?? {}),
    isMine: bool(row.is_mine),
    propertyId: strOrNull(row.property_id),
    kind: str(row.kind) as MarketPost['kind'],
    category: str(row.category) as MarketPost['category'],
    condition: str(row.condition) as MarketPost['condition'],
    title: str(row.title),
    description: str(row.description),
    priceKrw: numOrNull(row.price_krw),
    exchangeWant: str(row.exchange_want),
    region: str(row.region),
    status: str(row.status) as MarketPost['status'],
    buyerId: strOrNull(row.buyer_id),
    deliveryMethod: strOrNull(row.delivery_method) as MarketPost['deliveryMethod'],
    reservedAt: strOrNull(row.reserved_at),
    completedAt: strOrNull(row.completed_at),
    cancelledAt: strOrNull(row.cancelled_at),
    cancelReason: str(row.cancel_reason),
    inquiryCount: num(row.inquiry_count),
    myInquiryStatus: strOrNull(row.my_inquiry_status) as MarketPost['myInquiryStatus'],
    photoCount: num(row.photo_count),
    hidden: bool(row.hidden),
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
  }
}

function toReview(row: Row): CommunityReview {
  return {
    id: str(row.id),
    reviewerId: str(row.reviewer_id),
    revieweeId: str(row.reviewee_id),
    rating: num(row.rating),
    comment: str(row.comment),
    createdAt: str(row.created_at),
  }
}

function toContact(value: unknown): CommunityContact | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Row
  return {
    name: str(row.name),
    phone: str(row.phone),
    address: str(row.address),
  }
}

/** 사진 메타데이터에 단기 서명 URL을 붙인다. 실패한 사진은 URL 없이 둔다. */
async function withSignedUrls(photoRows: Row[]): Promise<CommunityPhoto[]> {
  const db = client()
  const photos: CommunityPhoto[] = []
  for (const row of photoRows) {
    const path = str(row.storage_path)
    let signedUrl: string | undefined
    if (path) {
      const { data, error } = await db.storage
        .from(COMMUNITY_PHOTOS_BUCKET)
        .createSignedUrl(path, 600)
      if (!error && data?.signedUrl) signedUrl = data.signedUrl
    }
    photos.push({
      id: str(row.id),
      kind: str(row.kind) === 'completion' ? 'completion' : 'post',
      fileName: str(row.file_name),
      signedUrl,
      createdAt: str(row.created_at),
    })
  }
  return photos
}

async function rpc(name: string, args?: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await client().rpc(name, args)
  if (error) throw new Error(error.message)
  return data
}

export async function fetchCommunityMyStatus(): Promise<CommunityMyStatus> {
  const row = ((await rpc('community_my_status')) ?? {}) as Row
  return {
    verified: bool(row.verified),
    suspended: bool(row.suspended),
    publishedPropertyCount: num(row.published_property_count),
    displayName: str(row.display_name),
    defaultRegion: str(row.default_region),
    defaultAddress: str(row.default_address),
    defaultPhone: str(row.default_phone),
    ratingAverage: numOrNull(row.rating_average),
    ratingCount: num(row.rating_count),
    completedCount: num(row.completed_count),
  }
}

export async function fetchHelpPosts(
  limit: number = COMMUNITY_LIST_LIMIT,
): Promise<HelpPost[]> {
  const data = await rpc('community_list_help', { p_limit: limit })
  return rows(data).map(toHelpPost)
}

export async function fetchMarketPosts(
  limit: number = COMMUNITY_LIST_LIMIT,
): Promise<MarketPost[]> {
  const data = await rpc('community_list_market', { p_limit: limit })
  return rows(data).map(toMarketPost)
}

export async function fetchHelpDetail(postId: string): Promise<HelpDetail> {
  const row = ((await rpc('community_get_help', { p_post_id: postId })) ?? {}) as Row
  return {
    post: toHelpPost((row.post as Row) ?? {}),
    applications: rows(row.applications).map(
      (app): HelpApplication => ({
        id: str(app.id),
        applicant: toAuthor((app.applicant as Row) ?? {}),
        etaMinutes: num(app.eta_minutes),
        message: str(app.message),
        status: str(app.status) as HelpApplication['status'],
        createdAt: str(app.created_at),
      }),
    ),
    reviews: rows(row.reviews).map(toReview),
    photos: await withSignedUrls(rows(row.photos)),
    requesterContact: toContact(row.requester_contact),
    helperContact: toContact(row.helper_contact),
  }
}

export async function fetchMarketDetail(postId: string): Promise<MarketDetail> {
  const row = ((await rpc('community_get_market', { p_post_id: postId })) ?? {}) as Row
  return {
    post: toMarketPost((row.post as Row) ?? {}),
    inquiries: rows(row.inquiries).map(
      (inq): MarketInquiry => ({
        id: str(inq.id),
        inquirer: toAuthor((inq.inquirer as Row) ?? {}),
        message: str(inq.message),
        offerText: str(inq.offer_text),
        status: str(inq.status) as MarketInquiry['status'],
        createdAt: str(inq.created_at),
      }),
    ),
    reviews: rows(row.reviews).map(toReview),
    photos: await withSignedUrls(rows(row.photos)),
    sellerContact: toContact(row.seller_contact),
    buyerContact: toContact(row.buyer_contact),
  }
}

export interface HelpPostWrite {
  propertyId: string
  category: string
  region: string
  description: string
  rewardKrw: number
  deadlineAt: string
  exactAddress: string
  contactPhone: string
}

function helpArgs(input: HelpPostWrite): Record<string, unknown> {
  return {
    p_property_id: input.propertyId,
    p_category: input.category,
    p_region: input.region.trim(),
    p_description: input.description.trim(),
    p_reward_krw: input.rewardKrw,
    p_deadline_at: input.deadlineAt,
    p_exact_address: input.exactAddress.trim(),
    p_contact_phone: input.contactPhone.trim(),
  }
}

export async function createHelpPost(input: HelpPostWrite): Promise<string> {
  return str(await rpc('community_create_help', helpArgs(input)))
}

export async function updateHelpPost(
  postId: string,
  input: HelpPostWrite,
): Promise<void> {
  await rpc('community_update_help', { p_post_id: postId, ...helpArgs(input) })
}

export async function applyHelp(input: {
  postId: string
  etaMinutes: number
  message: string
  contactPhone: string
}): Promise<string> {
  return str(
    await rpc('community_apply_help', {
      p_post_id: input.postId,
      p_eta_minutes: input.etaMinutes,
      p_message: input.message.trim(),
      p_contact_phone: input.contactPhone.trim(),
    }),
  )
}

export async function withdrawApplication(applicationId: string): Promise<void> {
  await rpc('community_withdraw_application', { p_application_id: applicationId })
}

export async function selectApplication(applicationId: string): Promise<void> {
  await rpc('community_select_application', { p_application_id: applicationId })
}

export async function reportCompletion(input: {
  postId: string
  note: string
}): Promise<void> {
  await rpc('community_report_completion', {
    p_post_id: input.postId,
    p_note: input.note.trim(),
  })
}

export async function confirmCompletion(postId: string): Promise<void> {
  await rpc('community_confirm_completion', { p_post_id: postId })
}

export async function cancelHelpPost(input: {
  postId: string
  reason: string
}): Promise<void> {
  await rpc('community_cancel_help', {
    p_post_id: input.postId,
    p_reason: input.reason.trim(),
  })
}

export interface MarketPostWrite {
  propertyId: string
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

function marketArgs(input: MarketPostWrite): Record<string, unknown> {
  return {
    p_property_id: input.propertyId,
    p_kind: input.kind,
    p_category: input.category,
    p_condition: input.condition,
    p_title: input.title.trim(),
    p_description: input.description.trim(),
    p_price_krw: input.kind === 'sale' ? input.priceKrw : null,
    p_exchange_want: input.kind === 'exchange' ? input.exchangeWant.trim() : '',
    p_region: input.region.trim(),
    p_exact_address: input.exactAddress.trim(),
    p_contact_phone: input.contactPhone.trim(),
  }
}

export async function createMarketPost(input: MarketPostWrite): Promise<string> {
  return str(await rpc('community_create_market', marketArgs(input)))
}

export async function updateMarketPost(
  postId: string,
  input: MarketPostWrite,
): Promise<void> {
  await rpc('community_update_market', { p_post_id: postId, ...marketArgs(input) })
}

export async function inquireMarket(input: {
  postId: string
  message: string
  offerText: string
  contactPhone: string
}): Promise<string> {
  return str(
    await rpc('community_inquire_market', {
      p_post_id: input.postId,
      p_message: input.message.trim(),
      p_offer_text: input.offerText.trim(),
      p_contact_phone: input.contactPhone.trim(),
    }),
  )
}

export async function withdrawInquiry(inquiryId: string): Promise<void> {
  await rpc('community_withdraw_inquiry', { p_inquiry_id: inquiryId })
}

export async function acceptInquiry(input: {
  inquiryId: string
  deliveryMethod: DeliveryMethod
}): Promise<void> {
  await rpc('community_accept_inquiry', {
    p_inquiry_id: input.inquiryId,
    p_delivery_method: input.deliveryMethod,
  })
}

export async function completeMarket(postId: string): Promise<void> {
  await rpc('community_complete_market', { p_post_id: postId })
}

/** 구매자 취소면 'reopened', 판매자 취소면 'cancelled'를 돌려준다. */
export async function cancelMarketPost(input: {
  postId: string
  reason: string
}): Promise<string> {
  return str(
    await rpc('community_cancel_market', {
      p_post_id: input.postId,
      p_reason: input.reason.trim(),
    }),
  )
}

export async function reviewCommunity(input: {
  context: 'help' | 'market'
  postId: string
  rating: number
  comment: string
}): Promise<void> {
  await rpc('community_review', {
    p_context: input.context,
    p_post_id: input.postId,
    p_rating: input.rating,
    p_comment: input.comment.trim(),
  })
}

export async function reportCommunityPost(input: {
  targetType: 'help' | 'market'
  targetId: string
  reason: ReportReason
  detail: string
}): Promise<void> {
  await rpc('community_report', {
    p_target_type: input.targetType,
    p_target_id: input.targetId,
    p_reason: input.reason,
    p_detail: input.detail.trim(),
  })
}

export async function reportNoshow(input: {
  context: 'help' | 'market'
  postId: string
}): Promise<void> {
  await rpc('report_noshow', {
    p_context: input.context,
    p_post_id: input.postId,
    p_detail: '',
  })
}

export async function blockOperator(userId: string): Promise<void> {
  await rpc('community_block', { p_user_id: userId })
}

export async function unblockOperator(userId: string): Promise<void> {
  await rpc('community_unblock', { p_user_id: userId })
}

export interface BlockedOperator {
  id: string
  displayName: string
  createdAt: string
}

export async function fetchBlockedOperators(): Promise<BlockedOperator[]> {
  const data = await rpc('community_list_blocks')
  return rows(data).map((row) => ({
    id: str(row.id),
    displayName: str(row.display_name),
    createdAt: str(row.created_at),
  }))
}

/**
 * 사진 업로드: 서버가 경로를 발급하고, 업로드 뒤 confirm으로 확정한다.
 * EXIF 제거 재인코딩은 안내 사진과 같은 prepareGuidePhoto를 쓴다.
 */
export async function uploadCommunityPhoto(input: {
  targetType: 'help' | 'market'
  postId: string
  kind: 'post' | 'completion'
  file: File
}): Promise<void> {
  const prepared = await prepareGuidePhoto(input.file)
  const issued = ((await rpc('community_create_photo', {
    p_target_type: input.targetType,
    p_post_id: input.postId,
    p_kind: input.kind,
    p_file_name: prepared.name,
    p_content_type: prepared.type,
    p_size_bytes: prepared.size,
  })) ?? {}) as Row
  const photoId = str(issued.id)
  const storagePath = str(issued.storage_path)
  if (!photoId || !storagePath) throw new Error('사진 업로드 경로를 받지 못했어요.')
  const db = client()
  const { error } = await db.storage
    .from(COMMUNITY_PHOTOS_BUCKET)
    .upload(storagePath, prepared, { contentType: prepared.type, upsert: false })
  if (error) {
    // 발급만 되고 업로드 안 된 행은 서버가 정리 대상이라 그대로 둔다.
    throw new Error(error.message)
  }
  await rpc('community_confirm_photo', { p_photo_id: photoId })
}

/** 사진 삭제: 행을 먼저 지워 접근을 끊고, 파일은 best-effort로 지운다. */
export async function deleteCommunityPhoto(photoId: string): Promise<void> {
  const storagePath = str(
    await rpc('community_delete_photo', { p_photo_id: photoId }),
  )
  if (storagePath) {
    await client()
      .storage.from(COMMUNITY_PHOTOS_BUCKET)
      .remove([storagePath])
      .catch(() => undefined)
  }
}

// ---------------------------------------------------------------------------
// 관리자
// ---------------------------------------------------------------------------

export interface AdminCommunityReport {
  id: string
  targetType: 'help' | 'market'
  targetId: string
  targetTitle: string
  reporterName: string
  reason: string
  detail: string
  status: 'open' | 'resolved' | 'dismissed'
  createdAt: string
}

export interface AdminCommunityOverview {
  openHelpCount: number
  openMarketCount: number
  openReportCount: number
  completedCount: number
  helpPosts: HelpPost[]
  marketPosts: MarketPost[]
  reports: AdminCommunityReport[]
}

export async function fetchAdminCommunityOverview(): Promise<AdminCommunityOverview> {
  const row = ((await rpc('master_community_overview')) ?? {}) as Row
  const stats = (row.stats as Row) ?? {}
  return {
    openHelpCount: num(stats.open_help_count),
    openMarketCount: num(stats.open_market_count),
    openReportCount: num(stats.open_report_count),
    completedCount: num(stats.completed_count),
    helpPosts: rows(row.help_posts).map(toHelpPost),
    marketPosts: rows(row.market_posts).map(toMarketPost),
    reports: rows(row.reports).map((report) => ({
      id: str(report.id),
      targetType: str(report.target_type) === 'market' ? 'market' : 'help',
      targetId: str(report.target_id),
      targetTitle: str(report.target_title),
      reporterName: str(report.reporter_name),
      reason: str(report.reason),
      detail: str(report.detail),
      status: str(report.status) as AdminCommunityReport['status'],
      createdAt: str(report.created_at),
    })),
  }
}

export async function moderateCommunity(input: {
  action: 'hide' | 'unhide' | 'resolve_report' | 'dismiss_report'
  targetType: 'help' | 'market'
  targetId: string
  reason: string
}): Promise<void> {
  await rpc('master_community_moderate', {
    p_action: input.action,
    p_target_type: input.targetType,
    p_target_id: input.targetId,
    p_reason: input.reason.trim(),
  })
}

/** 신고 자동 숨김 임계값 설정 (관리자 전용 RPC). */
export async function setReportThreshold(threshold: number): Promise<void> {
  await rpc('master_set_report_threshold', { p_threshold: threshold })
}
