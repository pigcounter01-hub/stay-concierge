import type { ContentItem, Property, PropertyType } from './properties'
import {
  DEFAULT_CHECKOUT_ITEMS,
  normalizeCheckoutItems,
  type CheckoutReport,
  type CheckoutStatus,
  type Feedback,
} from './checkout'
import { supabase } from './supabase'
import {
  GUIDE_PHOTOS_BUCKET,
  buildCoverPhotoPath,
  buildGuidePhotoPath,
  guidePhotoExtension,
  guidePhotoMimeType,
  validateGuidePhotoFile,
} from './guidePhoto'

function client() {
  if (!supabase) throw new Error('Supabase가 연결되지 않았습니다.')
  return supabase
}

interface PropertyRow {
  id: string
  owner_id: string
  name: string
  type: PropertyType
  public_slug: string
  contact_guide: string
  cover_image_url: string
  cover_image_storage_path?: string | null
  published: boolean
  is_active: boolean
  created_at: string
  checkout_items?: string[] | null
  review_url?: string | null
}

interface ContentRow {
  id: string
  property_id: string
  category: string
  title: string
  body: string
  product_name: string
  link_url: string
  image_url: string
  image_storage_path?: string | null
  video_url?: string | null
  visibility: 'public' | 'private'
  sort_order: number
  reviewed_at: string | null
}

const PROPERTY_COLUMNS =
  'id,owner_id,name,type,public_slug,contact_guide,cover_image_url,cover_image_storage_path,published,is_active,created_at,checkout_items,review_url'
const CONTENT_COLUMNS =
  'id,property_id,category,title,body,product_name,link_url,image_url,image_storage_path,video_url,visibility,sort_order,reviewed_at'

/**
 * 공개(anon) 조회는 컬럼 권한이 제한돼 있다.
 * owner_id, contact_guide를 공개 쿼리에 넣으면 권한 오류가 난다.
 */
export const PUBLIC_PROPERTY_COLUMNS =
  'id,name,type,public_slug,cover_image_url,published,is_active,created_at,updated_at,checkout_items,review_url'
export const PUBLIC_CONTENT_COLUMNS =
  'id,property_id,category,title,body,product_name,link_url,image_url,video_url,visibility,sort_order,reviewed_at,created_at,updated_at'

function toProperty(row: PropertyRow): Property {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    type: row.type,
    publicSlug: row.public_slug,
    contactGuide: row.contact_guide,
    coverImageUrl: row.cover_image_url,
    coverImageStoragePath: row.cover_image_storage_path ?? '',
    published: row.published,
    isActive: row.is_active,
    createdAt: row.created_at,
    checkoutItems: normalizeCheckoutItems(
      row.checkout_items?.length ? row.checkout_items : [...DEFAULT_CHECKOUT_ITEMS],
    ),
    reviewUrl: row.review_url ?? '',
  }
}

function toContent(row: ContentRow): ContentItem {
  return {
    id: row.id,
    propertyId: row.property_id,
    category: row.category,
    title: row.title,
    body: row.body,
    productName: row.product_name,
    linkUrl: row.link_url,
    imageUrl: row.image_url,
    imageStoragePath: row.image_storage_path ?? '',
    videoUrl: row.video_url ?? '',
    visibility: row.visibility,
    sortOrder: row.sort_order,
    reviewedAt: row.reviewed_at,
  }
}

function contentPayload(item: ContentItem) {
  return {
    id: item.id,
    property_id: item.propertyId,
    category: item.category,
    title: item.title,
    body: item.body,
    product_name: item.productName,
    link_url: item.linkUrl,
    image_url: item.imageUrl,
    image_storage_path: item.imageStoragePath ?? '',
    video_url: item.videoUrl ?? '',
    visibility: item.visibility,
    sort_order: item.sortOrder,
    reviewed_at: item.reviewedAt,
  }
}

export async function fetchMyProperties(userId: string): Promise<Property[]> {
  const { data, error } = await client()
    .from('properties')
    .select(PROPERTY_COLUMNS)
    .eq('owner_id', userId)
    .order('created_at', { ascending: true })
  if (error) throw new Error(error.message)
  return (data as PropertyRow[]).map(toProperty)
}

export async function insertProperty(property: Property): Promise<Property> {
  const { data, error } = await client()
    .from('properties')
    .insert({
      id: property.id,
      owner_id: property.ownerId,
      name: property.name,
      type: property.type,
      public_slug: property.publicSlug,
      contact_guide: property.contactGuide,
      cover_image_url: property.coverImageUrl,
      cover_image_storage_path: property.coverImageStoragePath ?? '',
      published: property.published,
      is_active: property.isActive,
      checkout_items: normalizeCheckoutItems(property.checkoutItems),
      review_url: property.reviewUrl.trim(),
    })
    .select(PROPERTY_COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  return toProperty(data as PropertyRow)
}

export async function updateProperty(property: Property): Promise<Property> {
  const { data, error } = await client()
    .from('properties')
    .update({
      name: property.name,
      type: property.type,
      contact_guide: property.contactGuide,
      cover_image_url: property.coverImageUrl,
      cover_image_storage_path: property.coverImageStoragePath ?? '',
      published: property.published,
      is_active: property.isActive,
      checkout_items: normalizeCheckoutItems(property.checkoutItems),
      review_url: property.reviewUrl.trim(),
    })
    .eq('id', property.id)
    .eq('owner_id', property.ownerId)
    .select(PROPERTY_COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  return toProperty(data as PropertyRow)
}

export async function fetchContents(propertyId: string): Promise<ContentItem[]> {
  const { data, error } = await client()
    .from('content_items')
    .select(CONTENT_COLUMNS)
    .eq('property_id', propertyId)
    .order('sort_order', { ascending: true })
  if (error) throw new Error(error.message)
  return (data as ContentRow[]).map(toContent)
}

export async function insertContents(items: ContentItem[]): Promise<ContentItem[]> {
  if (items.length === 0) return []
  const { data, error } = await client()
    .from('content_items')
    .insert(items.map(contentPayload))
    .select(CONTENT_COLUMNS)
  if (error) throw new Error(error.message)
  return (data as ContentRow[]).map(toContent)
}

export async function saveContent(item: ContentItem): Promise<ContentItem> {
  const { data, error } = await client()
    .from('content_items')
    .upsert(contentPayload(item))
    .select(CONTENT_COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  return toContent(data as ContentRow)
}

export async function deleteContent(id: string): Promise<void> {
  const { error } = await client().from('content_items').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

export interface UploadedGuidePhoto {
  imageUrl: string
  imageStoragePath: string
}

/**
 * 안내 사진 업로드. 경로는 owner/property/content 규칙을 따르고,
 * Storage RLS가 본인 숙소·안내인지 다시 검증한다.
 * 안내 행이 먼저 저장돼 있어야 정책이 열린다.
 */
export async function uploadGuidePhoto(input: {
  ownerId: string
  propertyId: string
  contentId: string
  file: File
}): Promise<UploadedGuidePhoto> {
  const validationError = validateGuidePhotoFile(input.file, 'upload')
  if (validationError) throw new Error(validationError)
  const mimeType = guidePhotoMimeType(input.file)
  if (!mimeType) throw new Error('사진은 JPEG, PNG, WebP 파일만 올릴 수 있어요.')
  const imageStoragePath = buildGuidePhotoPath({
    ownerId: input.ownerId,
    propertyId: input.propertyId,
    contentId: input.contentId,
    fileId: crypto.randomUUID(),
    extension: guidePhotoExtension(mimeType),
  })
  const db = client()
  const { error } = await db.storage
    .from(GUIDE_PHOTOS_BUCKET)
    .upload(imageStoragePath, input.file, {
      contentType: mimeType,
      cacheControl: '31536000',
      upsert: false,
    })
  if (error) throw new Error(error.message)
  const { data } = db.storage.from(GUIDE_PHOTOS_BUCKET).getPublicUrl(imageStoragePath)
  return { imageUrl: data.publicUrl, imageStoragePath }
}

/**
 * 업로드 파일 정리. 실패해도 안내 저장을 되돌리지 않으므로
 * 성공 여부를 돌려주고, 호출자가 오류 로그와 안내 문구로 남긴다.
 */
export async function deleteGuidePhoto(imageStoragePath: string): Promise<boolean> {
  if (!imageStoragePath) return true
  try {
    const { error } = await client()
      .storage.from(GUIDE_PHOTOS_BUCKET)
      .remove([imageStoragePath])
    return !error
  } catch {
    return false
  }
}

/** 숙소 복제 시 업로드 사진을 새 안내 전용 경로로 복사한다. */
export async function copyGuidePhoto(input: {
  sourcePath: string
  ownerId: string
  propertyId: string
  contentId: string
}): Promise<UploadedGuidePhoto> {
  const extension = input.sourcePath.split('.').pop()?.toLowerCase() ?? ''
  const imageStoragePath = buildGuidePhotoPath({
    ownerId: input.ownerId,
    propertyId: input.propertyId,
    contentId: input.contentId,
    fileId: crypto.randomUUID(),
    extension,
  })
  const db = client()
  const { error } = await db.storage
    .from(GUIDE_PHOTOS_BUCKET)
    .copy(input.sourcePath, imageStoragePath)
  if (error) throw new Error(error.message)
  const { data } = db.storage.from(GUIDE_PHOTOS_BUCKET).getPublicUrl(imageStoragePath)
  return { imageUrl: data.publicUrl, imageStoragePath }
}

export interface UploadedCoverPhoto {
  coverImageUrl: string
  coverImageStoragePath: string
}

/**
 * 숙소 대표사진 업로드. 경로는 owner/property/cover 규칙을 따르고,
 * Storage RLS가 본인 숙소인지 다시 검증한다.
 * 숙소 행이 먼저 저장돼 있어야 정책이 열린다.
 */
export async function uploadCoverPhoto(input: {
  ownerId: string
  propertyId: string
  file: File
}): Promise<UploadedCoverPhoto> {
  const validationError = validateGuidePhotoFile(input.file, 'upload')
  if (validationError) throw new Error(validationError)
  const mimeType = guidePhotoMimeType(input.file)
  if (!mimeType) throw new Error('사진은 JPEG, PNG, WebP 파일만 올릴 수 있어요.')
  const coverImageStoragePath = buildCoverPhotoPath({
    ownerId: input.ownerId,
    propertyId: input.propertyId,
    fileId: crypto.randomUUID(),
    extension: guidePhotoExtension(mimeType),
  })
  const db = client()
  const { error } = await db.storage
    .from(GUIDE_PHOTOS_BUCKET)
    .upload(coverImageStoragePath, input.file, {
      contentType: mimeType,
      cacheControl: '31536000',
      upsert: false,
    })
  if (error) throw new Error(error.message)
  const { data } = db.storage.from(GUIDE_PHOTOS_BUCKET).getPublicUrl(coverImageStoragePath)
  return { coverImageUrl: data.publicUrl, coverImageStoragePath }
}

/** 대표사진 파일 정리. 안내 사진과 같은 버킷·기준을 쓴다. */
export const deleteCoverPhoto = deleteGuidePhoto

/** 숙소 복제 시 대표사진을 새 숙소 전용 cover 경로로 복사한다. */
export async function copyCoverPhoto(input: {
  sourcePath: string
  ownerId: string
  propertyId: string
}): Promise<UploadedCoverPhoto> {
  const extension = input.sourcePath.split('.').pop()?.toLowerCase() ?? ''
  const coverImageStoragePath = buildCoverPhotoPath({
    ownerId: input.ownerId,
    propertyId: input.propertyId,
    fileId: crypto.randomUUID(),
    extension,
  })
  const db = client()
  const { error } = await db.storage
    .from(GUIDE_PHOTOS_BUCKET)
    .copy(input.sourcePath, coverImageStoragePath)
  if (error) throw new Error(error.message)
  const { data } = db.storage.from(GUIDE_PHOTOS_BUCKET).getPublicUrl(coverImageStoragePath)
  return { coverImageUrl: data.publicUrl, coverImageStoragePath }
}

export interface PublicGuide {
  property: {
    id: string
    name: string
    type: PropertyType
    publicSlug: string
    coverImageUrl: string
    checkoutItems: string[]
    reviewUrl: string
  }
  contents: ContentItem[]
}

/** 로그인 없이 공개 안내 조회. 발행·활성 숙소의 공개+검수 항목만. */
export async function fetchPublicGuide(slug: string): Promise<PublicGuide | null> {
  const db = client()
  const { data: property, error } = await db
    .from('properties')
    .select(PUBLIC_PROPERTY_COLUMNS)
    .eq('public_slug', slug)
    .eq('published', true)
    .eq('is_active', true)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!property) return null

  const row = property as unknown as {
    id: string
    name: string
    type: PropertyType
    public_slug: string
    cover_image_url: string
    checkout_items?: string[] | null
    review_url?: string | null
  }
  const { data: contents, error: contentError } = await db
    .from('content_items')
    .select(PUBLIC_CONTENT_COLUMNS)
    .eq('property_id', row.id)
    .eq('visibility', 'public')
    .not('reviewed_at', 'is', null)
    .order('sort_order', { ascending: true })
  if (contentError) throw new Error(contentError.message)

  return {
    property: {
      id: row.id,
      name: row.name,
      type: row.type,
      publicSlug: row.public_slug,
      coverImageUrl: row.cover_image_url,
      checkoutItems: normalizeCheckoutItems(
        row.checkout_items?.length ? row.checkout_items : [...DEFAULT_CHECKOUT_ITEMS],
      ),
      reviewUrl: row.review_url ?? '',
    },
    contents: (contents as unknown as ContentRow[]).map(toContent),
  }
}

import type { GuestRequest, RequestEvent, RequestStatus, RequestType } from './requests'

export interface SubmittedRequest {
  requestId: string
  token: string | null
  expiresAt: string
  alreadyExists: boolean
}

/** 공개 요청 접수: 서버 RPC가 검증·속도 제한·토큰 발급을 한다. */
export async function submitGuestRequest(input: {
  slug: string
  type: RequestType
  body: string
  idempotencyKey: string
}): Promise<SubmittedRequest> {
  const { data, error } = await client().rpc('submit_guest_request', {
    p_slug: input.slug,
    p_type: input.type,
    p_body: input.body,
    p_idempotency_key: input.idempotencyKey,
  })
  if (error) throw new Error(error.message)
  const row = (data as Array<Record<string, unknown>>)[0]
  if (!row) throw new Error('요청 접수 결과를 받지 못했어요.')
  return {
    requestId: row.request_id as string,
    token: (row.token as string | null) ?? null,
    expiresAt: row.expires_at as string,
    alreadyExists: Boolean(row.already_exists),
  }
}

export interface GuestRequestStatus {
  id: string
  type: RequestType
  body: string
  status: RequestStatus
  createdAt: string
  updatedAt: string
  expiresAt: string
  propertyName: string
  propertySlug: string
  events: RequestEvent[]
  attachmentCount: number
}

/** 비공개 확인 링크 토큰으로 본인 요청 하나만 조회한다. */
export async function fetchGuestRequestStatus(
  token: string,
): Promise<GuestRequestStatus | null> {
  const { data, error } = await client().rpc('get_guest_request', { p_token: token })
  if (error) throw new Error(error.message)
  if (!data) return null
  const row = data as Record<string, unknown>
  const events = (row.events as Array<Record<string, unknown>>).map((e) => ({
    actorType: e.actor_type as RequestEvent['actorType'],
    status: e.status as RequestStatus,
    message: (e.message as string) ?? '',
    createdAt: e.created_at as string,
  }))
  return {
    id: row.id as string,
    type: row.type as RequestType,
    body: row.body as string,
    status: row.status as RequestStatus,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
    expiresAt: row.expires_at as string,
    propertyName: row.property_name as string,
    propertySlug: row.property_slug as string,
    events,
    attachmentCount: Number(row.attachment_count ?? 0),
  }
}

/**
 * 사진 업로드: 토큰 검증으로 저장 경로를 발급받은 뒤 비공개 버킷에 올리고
 * 완료를 확인한다. 발급받지 않은 경로에는 업로드 정책이 열리지 않는다.
 */
export async function uploadRequestPhoto(token: string, file: File): Promise<void> {
  const db = client()
  const { data, error } = await db.rpc('create_request_attachment', {
    p_token: token,
    p_file_name: file.name,
    p_content_type: file.type,
    p_size_bytes: file.size,
  })
  if (error) throw new Error(error.message)
  const row = (data as Array<Record<string, unknown>>)[0]
  if (!row) throw new Error('사진 업로드 자리를 받지 못했어요.')
  const attachmentId = row.attachment_id as string
  const storagePath = row.storage_path as string

  const { error: uploadError } = await db.storage
    .from('request-photos')
    .upload(storagePath, file, { contentType: file.type, upsert: false })
  if (uploadError) throw new Error(uploadError.message)

  const { error: confirmError } = await db.rpc('confirm_request_attachment', {
    p_token: token,
    p_attachment_id: attachmentId,
  })
  if (confirmError) throw new Error(confirmError.message)
}

export async function recordSelfHelp(input: {
  slug: string
  contentId: string
  result: 'resolved' | 'unresolved'
}): Promise<void> {
  const { error } = await client().rpc('record_self_help', {
    p_slug: input.slug,
    p_content_id: input.contentId,
    p_result: input.result,
  })
  if (error) throw new Error(error.message)
}

interface GuestRequestRow {
  id: string
  property_id: string
  type: RequestType
  body: string
  status: RequestStatus
  created_at: string
  updated_at: string
}

function toGuestRequest(row: GuestRequestRow): GuestRequest {
  return {
    id: row.id,
    propertyId: row.property_id,
    type: row.type,
    body: row.body,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** 운영자: 본인 숙소 요청만 RLS로 조회된다. 토큰 해시는 가져오지 않는다. */
export async function fetchMyRequests(propertyIds: string[]): Promise<GuestRequest[]> {
  if (propertyIds.length === 0) return []
  const { data, error } = await client()
    .from('guest_requests')
    .select('id,property_id,type,body,status,created_at,updated_at')
    .in('property_id', propertyIds)
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return (data as GuestRequestRow[]).map(toGuestRequest)
}

export async function fetchRequestEvents(requestId: string): Promise<RequestEvent[]> {
  const { data, error } = await client()
    .from('request_events')
    .select('actor_type,status,message,created_at')
    .eq('request_id', requestId)
    .order('created_at', { ascending: true })
  if (error) throw new Error(error.message)
  return (data as Array<Record<string, unknown>>).map((e) => ({
    actorType: e.actor_type as RequestEvent['actorType'],
    status: e.status as RequestStatus,
    message: (e.message as string) ?? '',
    createdAt: e.created_at as string,
  }))
}

export interface RequestPhoto {
  id: string
  fileName: string
  signedUrl: string
}

/** 운영자 사진 조회: 비공개 버킷 단기 서명 URL(10분). */
export async function fetchRequestPhotos(requestId: string): Promise<RequestPhoto[]> {
  const db = client()
  const { data, error } = await db
    .from('attachments')
    .select('id,storage_path,file_name')
    .eq('request_id', requestId)
    .not('uploaded_at', 'is', null)
    .order('created_at', { ascending: true })
  if (error) throw new Error(error.message)
  const photos: RequestPhoto[] = []
  for (const row of data as Array<Record<string, unknown>>) {
    const { data: signed, error: signError } = await db.storage
      .from('request-photos')
      .createSignedUrl(row.storage_path as string, 600)
    if (!signError && signed?.signedUrl) {
      photos.push({
        id: row.id as string,
        fileName: (row.file_name as string) ?? '',
        signedUrl: signed.signedUrl,
      })
    }
  }
  return photos
}

/** 운영자 상태 변경·답변: 서버 RPC가 소유권과 상태 전이를 검증한다. */
export async function updateGuestRequest(input: {
  requestId: string
  status: RequestStatus
  message: string
}): Promise<void> {
  const { error } = await client().rpc('update_guest_request', {
    p_request_id: input.requestId,
    p_status: input.status,
    p_message: input.message,
  })
  if (error) throw new Error(error.message)
}

import type {
  AuditLog,
  MasterProperty,
  OperatorSummary,
  Role,
  SubscriptionStatus,
} from './master'
import type { NotificationLog } from './notifications'

export interface MyProfile {
  id: string
  role: Role
  displayName: string
  suspendedAt: string | null
  suspensionReason: string
}

export async function fetchMyProfile(userId: string): Promise<MyProfile | null> {
  const { data, error } = await client()
    .from('profiles')
    .select('id,role,display_name,suspended_at,suspension_reason')
    .eq('id', userId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  const row = data as Record<string, unknown>
  return {
    id: row.id as string,
    role: row.role as Role,
    displayName: (row.display_name as string) ?? '',
    suspendedAt: (row.suspended_at as string | null) ?? null,
    suspensionReason: (row.suspension_reason as string) ?? '',
  }
}

export interface OperatorSettings {
  notificationEmail: string
  emailNotificationsEnabled: boolean
}

export async function fetchOperatorSettings(
  userId: string,
): Promise<OperatorSettings> {
  const { data, error } = await client()
    .from('operator_settings')
    .select('notification_email,email_notifications_enabled')
    .eq('owner_id', userId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return { notificationEmail: '', emailNotificationsEnabled: true }
  const row = data as Record<string, unknown>
  return {
    notificationEmail: (row.notification_email as string) ?? '',
    emailNotificationsEnabled: Boolean(row.email_notifications_enabled),
  }
}

export async function saveOperatorSettings(
  userId: string,
  settings: OperatorSettings,
): Promise<OperatorSettings> {
  const { data, error } = await client()
    .from('operator_settings')
    .upsert({
      owner_id: userId,
      notification_email: settings.notificationEmail.trim(),
      email_notifications_enabled: settings.emailNotificationsEnabled,
    })
    .select('notification_email,email_notifications_enabled')
    .single()
  if (error) throw new Error(error.message)
  const row = data as Record<string, unknown>
  return {
    notificationEmail: (row.notification_email as string) ?? '',
    emailNotificationsEnabled: Boolean(row.email_notifications_enabled),
  }
}

/** 운영자 현황판용 알림 기록. 본인 숙소 요청 건만 RLS로 조회된다. */
export async function fetchNotificationLogs(
  requestIds: string[],
  checkoutReportIds: string[] = [],
): Promise<NotificationLog[]> {
  if (requestIds.length === 0 && checkoutReportIds.length === 0) return []
  const filters: string[] = []
  if (requestIds.length) filters.push(`request_id.in.(${requestIds.join(',')})`)
  if (checkoutReportIds.length)
    filters.push(`checkout_report_id.in.(${checkoutReportIds.join(',')})`)
  const { data, error } = await client()
    .from('notification_logs')
    .select('id,request_id,checkout_report_id,event_type,channel,status,attempts,error_message,created_at,updated_at')
    .or(filters.join(','))
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return (data as Array<Record<string, unknown>>).map((row) => ({
    id: row.id as string,
    requestId: (row.request_id as string | null) ?? null,
    checkoutReportId: (row.checkout_report_id as string | null) ?? null,
    eventType: row.event_type as string,
    channel: row.channel as NotificationLog['channel'],
    status: row.status as NotificationLog['status'],
    attempts: Number(row.attempts ?? 0),
    errorMessage: (row.error_message as string | null) ?? null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  }))
}

export async function retryNotification(
  notificationId: string,
  reason = '',
): Promise<void> {
  const { error } = await client().rpc('retry_notification', {
    p_notification_id: notificationId,
    p_reason: reason,
  })
  if (error) throw new Error(error.message)
}

// --- 마스터 (role=master + MFA aal2, 서버 RPC가 강제하고 감사 로그를 남긴다) ---

export async function masterListOperators(
  search: string,
  status: '' | SubscriptionStatus,
): Promise<OperatorSummary[]> {
  const { data, error } = await client().rpc('master_list_operators', {
    p_search: search,
    p_status: status,
  })
  if (error) throw new Error(error.message)
  return (data as Array<Record<string, unknown>>).map((row) => ({
    id: row.id as string,
    email: (row.email as string) ?? '',
    displayName: (row.display_name as string) ?? '',
    role: row.role as Role,
    createdAt: row.created_at as string,
    subscriptionStatus: row.subscription_status as SubscriptionStatus,
    subscriptionExpiresAt: (row.subscription_expires_at as string | null) ?? null,
    propertyLimit: Number(row.property_limit ?? 1),
    propertyCount: Number(row.property_count ?? 0),
    suspendedAt: (row.suspended_at as string | null) ?? null,
  }))
}

export interface MasterOperatorDetail {
  operator: { id: string; email: string; displayName: string; role: Role; createdAt: string }
  subscription: {
    status: SubscriptionStatus
    expiresAt: string | null
    propertyLimit: number
  } | null
  settings: OperatorSettings | null
  properties: MasterProperty[]
}

function toMasterProperty(row: Record<string, unknown>): MasterProperty {
  return {
    id: row.id as string,
    ownerId: row.owner_id as string,
    name: row.name as string,
    type: row.type as PropertyType,
    publicSlug: row.public_slug as string,
    contactGuide: (row.contact_guide as string) ?? '',
    coverImageUrl: (row.cover_image_url as string) ?? '',
    coverImageStoragePath: (row.cover_image_storage_path as string) ?? '',
    published: Boolean(row.published),
    isActive: Boolean(row.is_active),
    createdAt: row.created_at as string,
    checkoutItems: normalizeCheckoutItems(
      Array.isArray(row.checkout_items) && row.checkout_items.length
        ? (row.checkout_items as string[])
        : [...DEFAULT_CHECKOUT_ITEMS],
    ),
    reviewUrl: (row.review_url as string) ?? '',
    unprocessedRequests: Number(row.unprocessed_requests ?? 0),
  }
}

export async function masterGetOperator(
  operatorId: string,
  reason = '',
): Promise<MasterOperatorDetail> {
  const { data, error } = await client().rpc('master_get_operator', {
    p_operator_id: operatorId,
    p_reason: reason,
  })
  if (error) throw new Error(error.message)
  const root = data as Record<string, unknown>
  const operator = root.operator as Record<string, unknown>
  const subscription = root.subscription as Record<string, unknown> | null
  const settings = root.settings as Record<string, unknown> | null
  return {
    operator: {
      id: operator.id as string,
      email: (operator.email as string) ?? '',
      displayName: (operator.display_name as string) ?? '',
      role: operator.role as Role,
      createdAt: operator.created_at as string,
    },
    subscription: subscription
      ? {
          status: subscription.status as SubscriptionStatus,
          expiresAt: (subscription.expires_at as string | null) ?? null,
          propertyLimit: Number(subscription.property_limit ?? 1),
        }
      : null,
    settings: settings
      ? {
          notificationEmail: (settings.notification_email as string) ?? '',
          emailNotificationsEnabled: Boolean(settings.email_notifications_enabled),
        }
      : null,
    properties: ((root.properties as Array<Record<string, unknown>>) ?? []).map(
      (row) =>
        toMasterProperty({ ...row, owner_id: operator.id }),
    ),
  }
}

export interface MasterPropertyDetail {
  property: MasterProperty
  contents: ContentItem[]
  requests: GuestRequest[]
}

export async function masterGetProperty(
  propertyId: string,
  reason = '',
): Promise<MasterPropertyDetail> {
  const { data, error } = await client().rpc('master_get_property', {
    p_property_id: propertyId,
    p_reason: reason,
  })
  if (error) throw new Error(error.message)
  const root = data as Record<string, unknown>
  const property = toMasterProperty(root.property as Record<string, unknown>)
  return {
    property,
    contents: ((root.contents as Array<Record<string, unknown>>) ?? []).map((row) =>
      toContent(row as unknown as ContentRow),
    ),
    requests: ((root.requests as Array<Record<string, unknown>>) ?? []).map((row) => ({
      id: row.id as string,
      propertyId: property.id,
      type: row.type as RequestType,
      body: row.body as string,
      status: row.status as RequestStatus,
      createdAt: row.created_at as string,
      updatedAt: row.updated_at as string,
    })),
  }
}

export async function masterUpdateProperty(input: {
  propertyId: string
  name: string
  type: PropertyType
  contactGuide: string
  coverImageUrl: string
  published: boolean
  isActive: boolean
  reason: string
}): Promise<void> {
  const { error } = await client().rpc('master_update_property', {
    p_property_id: input.propertyId,
    p_name: input.name,
    p_type: input.type,
    p_contact_guide: input.contactGuide,
    p_cover_image_url: input.coverImageUrl,
    p_published: input.published,
    p_is_active: input.isActive,
    p_reason: input.reason,
  })
  if (error) throw new Error(error.message)
}

export async function masterUpdateContent(input: {
  contentId: string
  title: string
  body: string
  visibility: 'public' | 'private'
  reason: string
}): Promise<void> {
  const { error } = await client().rpc('master_update_content', {
    p_content_id: input.contentId,
    p_title: input.title,
    p_body: input.body,
    p_visibility: input.visibility,
    p_reason: input.reason,
  })
  if (error) throw new Error(error.message)
}

export async function masterUpdateSubscription(input: {
  operatorId: string
  status: SubscriptionStatus
  propertyLimit: number
  expiresAt: string | null
  reason: string
}): Promise<void> {
  const { error } = await client().rpc('master_update_subscription', {
    p_operator_id: input.operatorId,
    p_status: input.status,
    p_property_limit: input.propertyLimit,
    p_expires_at: input.expiresAt,
    p_reason: input.reason,
  })
  if (error) throw new Error(error.message)
}

export async function masterListAuditLogs(limit = 100): Promise<AuditLog[]> {
  const { data, error } = await client().rpc('master_list_audit_logs', {
    p_limit: limit,
  })
  if (error) throw new Error(error.message)
  return (data as Array<Record<string, unknown>>).map((row) => ({
    id: row.id as string,
    actorId: row.actor_id as string,
    action: row.action as string,
    targetOperatorId: (row.target_operator_id as string | null) ?? null,
    propertyId: (row.property_id as string | null) ?? null,
    targetType: (row.target_type as string) ?? '',
    targetId: (row.target_id as string) ?? '',
    reason: (row.reason as string) ?? '',
    beforeValue: row.before_value ?? null,
    afterValue: row.after_value ?? null,
    createdAt: row.created_at as string,
  }))
}

// --- 퇴실 신고·만족도 (5주차) ---

export interface SubmittedCheckout {
  reportId: string
  alreadyExists: boolean
}

/** 공개 퇴실 신고: 서버 RPC가 발행 숙소·속도 제한·중복을 검증한다. */
export async function submitCheckoutReport(input: {
  slug: string
  checkedItems: string[]
  note: string
  idempotencyKey: string
}): Promise<SubmittedCheckout> {
  const { data, error } = await client().rpc('submit_checkout_report', {
    p_slug: input.slug,
    p_checked_items: input.checkedItems,
    p_note: input.note,
    p_idempotency_key: input.idempotencyKey,
  })
  if (error) throw new Error(error.message)
  const row = (data as Array<Record<string, unknown>>)[0]
  if (!row) throw new Error('퇴실 신고 결과를 받지 못했어요.')
  return {
    reportId: row.report_id as string,
    alreadyExists: Boolean(row.already_exists),
  }
}

interface CheckoutReportRow {
  id: string
  property_id: string
  status: CheckoutStatus
  checked_items: string[] | null
  note: string
  created_at: string
  updated_at: string
  confirmed_at: string | null
  cancelled_at: string | null
  cancel_reason: string
}

function toCheckoutReport(row: CheckoutReportRow): CheckoutReport {
  return {
    id: row.id,
    propertyId: row.property_id,
    status: row.status,
    checkedItems: row.checked_items ?? [],
    note: row.note ?? '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    confirmedAt: row.confirmed_at,
    cancelledAt: row.cancelled_at,
    cancelReason: row.cancel_reason ?? '',
  }
}

const CHECKOUT_COLUMNS =
  'id,property_id,status,checked_items,note,created_at,updated_at,confirmed_at,cancelled_at,cancel_reason'

/** 운영자: 본인 숙소 퇴실 신고만 RLS로 조회된다. */
export async function fetchMyCheckoutReports(
  propertyIds: string[],
): Promise<CheckoutReport[]> {
  if (propertyIds.length === 0) return []
  const { data, error } = await client()
    .from('checkout_reports')
    .select(CHECKOUT_COLUMNS)
    .in('property_id', propertyIds)
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) throw new Error(error.message)
  return (data as CheckoutReportRow[]).map(toCheckoutReport)
}

/** 운영자 확인·취소: 서버 RPC가 소유권·상태 전이·취소 사유를 검증한다. */
export async function updateCheckoutReport(input: {
  reportId: string
  status: 'confirmed' | 'cancelled'
  reason: string
}): Promise<void> {
  const { error } = await client().rpc('update_checkout_report', {
    p_report_id: input.reportId,
    p_status: input.status,
    p_reason: input.reason,
  })
  if (error) throw new Error(error.message)
}

export interface SubmittedFeedback {
  feedbackId: string
  alreadyExists: boolean
}

/** 익명 만족도 제출: 서버 RPC가 점수·속도 제한·중복을 검증한다. */
export async function submitFeedback(input: {
  slug: string
  overallScore: number
  cleanlinessScore: number | null
  guideScore: number | null
  convenienceScore: number | null
  comment: string
  idempotencyKey: string
}): Promise<SubmittedFeedback> {
  const { data, error } = await client().rpc('submit_feedback', {
    p_slug: input.slug,
    p_overall_score: input.overallScore,
    p_cleanliness_score: input.cleanlinessScore,
    p_guide_score: input.guideScore,
    p_convenience_score: input.convenienceScore,
    p_comment: input.comment,
    p_idempotency_key: input.idempotencyKey,
  })
  if (error) throw new Error(error.message)
  const row = (data as Array<Record<string, unknown>>)[0]
  if (!row) throw new Error('만족도 제출 결과를 받지 못했어요.')
  return {
    feedbackId: row.feedback_id as string,
    alreadyExists: Boolean(row.already_exists),
  }
}

interface FeedbackRow {
  id: string
  property_id: string
  overall_score: number
  cleanliness_score: number | null
  guide_score: number | null
  convenience_score: number | null
  comment: string
  created_at: string
}

/** 운영자: 본인 숙소 만족도만 RLS로 조회된다. 익명·미검증 응답이다. */
export async function fetchMyFeedback(propertyIds: string[]): Promise<Feedback[]> {
  if (propertyIds.length === 0) return []
  const { data, error } = await client()
    .from('feedback')
    .select(
      'id,property_id,overall_score,cleanliness_score,guide_score,convenience_score,comment,created_at',
    )
    .in('property_id', propertyIds)
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) throw new Error(error.message)
  return (data as FeedbackRow[]).map((row) => ({
    id: row.id,
    propertyId: row.property_id,
    overallScore: row.overall_score,
    cleanlinessScore: row.cleanliness_score,
    guideScore: row.guide_score,
    convenienceScore: row.convenience_score,
    comment: row.comment ?? '',
    createdAt: row.created_at,
  }))
}


export async function masterSetOperatorSuspension(input: {
  operatorId: string
  suspended: boolean
  reason: string
}): Promise<void> {
  const { error } = await client().rpc('master_set_operator_suspension', {
    p_operator_id: input.operatorId,
    p_suspended: input.suspended,
    p_reason: input.reason,
  })
  if (error) throw new Error(error.message)
}

export interface ErrorLog {
  id: string
  eventType: string
  message: string
  path: string
  createdAt: string
}

/** 마스터 오류 조회: RLS가 role=master + MFA(aal2)만 허용한다. */
export async function masterListErrorLogs(limit = 50): Promise<ErrorLog[]> {
  const { data, error } = await client()
    .from('error_logs')
    .select('id,event_type,message,path,created_at')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error(error.message)
  return (data as Array<Record<string, unknown>>).map((row) => ({
    id: row.id as string,
    eventType: row.event_type as string,
    message: row.message as string,
    path: (row.path as string) ?? '',
    createdAt: row.created_at as string,
  }))
}
