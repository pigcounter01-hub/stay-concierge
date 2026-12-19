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
import {
  GUIDE_VIDEOS_BUCKET,
  buildGuideVideoPath,
  guideVideoExtension,
  guideVideoMimeType,
  validateGuideVideoFile,
  validateGuideVideoSignature,
} from './guideVideo'
import { coverPhotoArrays, normalizeCoverPhotos } from './boardFeatures'
import { parseLogCounts, type LogCounts, type LogKind } from './logPurge'
import type { AdminAccount, MigrationStatus } from './adminOps'
import { CHECKOUT_LIST_LIMIT, LIST_LIMIT } from './listLimit'
import { extractReissuedToken } from './edgeCases'
import {
  fallbackAiIntegrationStatus,
  normalizeAiIntegrationStatus,
  type AiIntegrationStatus,
} from './aiFeatures'
import {
  cleanPropertyBasics,
  EMPTY_PUBLIC_BASICS,
  normalizePropertyBasics,
  type PropertyBasics,
  type PublicPropertyBasics,
} from './propertyBasics'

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
  cover_image_urls?: string[] | null
  cover_image_storage_paths?: string[] | null
  published: boolean
  is_active: boolean
  created_at: string
  checkout_items?: string[] | null
  review_url?: string | null
  operator_name?: string | null
  address_area?: string | null
  address_detail?: string | null
  unit_info?: string | null
  operator_phone?: string | null
  operator_email?: string | null
  // 관리자 목록 RPC는 인증 이메일(operator_email)과 구분해 숙소 연락 이메일을
  // contact_email로 돌려준다.
  contact_email?: string | null
  check_in_time?: string | null
  check_out_time?: string | null
  max_guests?: number | null
  show_address_public?: boolean | null
  show_contact_public?: boolean | null
  branch_id?: string | null
  guide_visibility?: string | null
  share_code?: string | null
  qr_version?: number | null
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
  video_storage_path?: string | null
  visibility: 'public' | 'private'
  sort_order: number
  reviewed_at: string | null
  created_at?: string | null
  updated_at?: string | null
}

const PROPERTY_COLUMNS =
  'id,owner_id,name,type,public_slug,contact_guide,cover_image_url,cover_image_storage_path,cover_image_urls,cover_image_storage_paths,published,is_active,created_at,checkout_items,review_url,operator_name,address_area,address_detail,unit_info,operator_phone,operator_email,check_in_time,check_out_time,max_guests,show_address_public,show_contact_public,branch_id,guide_visibility,share_code,qr_version'
const CONTENT_COLUMNS =
  'id,property_id,category,title,body,product_name,link_url,image_url,image_storage_path,video_url,video_storage_path,visibility,sort_order,reviewed_at,created_at,updated_at'

/**
 * 공개(anon) 조회는 컬럼 권한이 제한돼 있다.
 * owner_id, contact_guide를 공개 쿼리에 넣으면 권한 오류가 난다.
 */
export const PUBLIC_PROPERTY_COLUMNS =
  'id,name,type,public_slug,cover_image_url,cover_image_urls,published,is_active,created_at,updated_at,checkout_items,review_url,guide_visibility,share_code,qr_version'
export const PUBLIC_CONTENT_COLUMNS =
  'id,property_id,category,title,body,product_name,link_url,image_url,video_url,visibility,sort_order,reviewed_at,created_at,updated_at'

function basicsFromRow(row: Partial<PropertyRow>): PropertyBasics {
  return normalizePropertyBasics({
    operatorName: row.operator_name ?? '',
    addressArea: row.address_area ?? '',
    addressDetail: row.address_detail ?? '',
    unitInfo: row.unit_info ?? '',
    operatorPhone: row.operator_phone ?? '',
    operatorEmail: row.contact_email ?? row.operator_email ?? '',
    checkInTime: row.check_in_time ?? '',
    checkOutTime: row.check_out_time ?? '',
    maxGuests: row.max_guests ?? null,
    showAddressPublic: Boolean(row.show_address_public),
    showContactPublic: Boolean(row.show_contact_public),
  })
}

function basicsPayload(property: Property) {
  const basics = cleanPropertyBasics(normalizePropertyBasics(property.basics))
  return {
    operator_name: basics.operatorName,
    address_area: basics.addressArea,
    address_detail: basics.addressDetail,
    unit_info: basics.unitInfo,
    operator_phone: basics.operatorPhone,
    operator_email: basics.operatorEmail,
    check_in_time: basics.checkInTime,
    check_out_time: basics.checkOutTime,
    max_guests: basics.maxGuests,
    show_address_public: basics.showAddressPublic,
    show_contact_public: basics.showContactPublic,
  }
}

function toProperty(row: PropertyRow): Property {
  const photos = normalizeCoverPhotos({
    urls: row.cover_image_urls,
    storagePaths: row.cover_image_storage_paths,
    fallbackUrl: row.cover_image_url,
    fallbackStoragePath: row.cover_image_storage_path ?? '',
  })
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    type: row.type,
    publicSlug: row.public_slug,
    contactGuide: row.contact_guide,
    coverImageUrl: photos[0]?.url ?? '',
    coverImageStoragePath: photos[0]?.storagePath ?? '',
    coverImageUrls: photos.map((photo) => photo.url),
    coverImageStoragePaths: photos.map((photo) => photo.storagePath),
    published: row.published,
    isActive: row.is_active,
    createdAt: row.created_at,
    checkoutItems: normalizeCheckoutItems(
      row.checkout_items?.length ? row.checkout_items : [...DEFAULT_CHECKOUT_ITEMS],
    ),
    reviewUrl: row.review_url ?? '',
    basics: basicsFromRow(row),
    branchId: row.branch_id ?? null,
    guideVisibility: row.guide_visibility === 'private' ? 'private' : 'public',
    shareCode: row.share_code ?? '',
    qrVersion: Number(row.qr_version ?? 1),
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
    videoStoragePath: row.video_storage_path ?? '',
    visibility: row.visibility,
    sortOrder: row.sort_order,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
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
    video_storage_path: item.videoStoragePath ?? '',
    visibility: item.visibility,
    sort_order: item.sortOrder,
    reviewed_at: item.reviewedAt,
  }
}

/** 대표사진 배열과 기존 단일 컬럼(첫 장)을 항상 함께 맞춘다. */
function coverPhotoPayload(property: Property) {
  const photos = normalizeCoverPhotos({
    urls: property.coverImageUrls,
    storagePaths: property.coverImageStoragePaths,
    fallbackUrl: property.coverImageUrl,
    fallbackStoragePath: property.coverImageStoragePath,
  })
  const arrays = coverPhotoArrays(photos)
  return {
    cover_image_url: photos[0]?.url ?? '',
    cover_image_storage_path: photos[0]?.storagePath ?? '',
    cover_image_urls: arrays.urls,
    cover_image_storage_paths: arrays.storagePaths,
  }
}

const PROPERTY_COLUMNS_NO_BRANCH = PROPERTY_COLUMNS.replace(',branch_id,guide_visibility,share_code,qr_version', '')

export async function fetchMyProperties(userId: string): Promise<Property[]> {
  const query = (columns: string) =>
    client()
      .from('properties')
      .select(columns)
      .eq('owner_id', userId)
      .order('created_at', { ascending: true })
  let { data, error } = await query(PROPERTY_COLUMNS)
  // 지점 마이그레이션 적용 전이면 branch_id 없이 다시 읽어 화면을 살린다.
  if (error && /branch_id|guide_visibility|share_code|qr_version/.test(error.message)) {
    ;({ data, error } = await query(PROPERTY_COLUMNS_NO_BRANCH))
  }
  if (error) throw new Error(error.message)
  return (data as unknown as PropertyRow[]).map(toProperty)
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
      ...coverPhotoPayload(property),
      published: property.published,
      is_active: property.isActive,
      checkout_items: normalizeCheckoutItems(property.checkoutItems),
      review_url: property.reviewUrl.trim(),
      branch_id: property.branchId ?? null,
      guide_visibility: property.guideVisibility ?? 'public',
      ...basicsPayload(property),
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
      ...coverPhotoPayload(property),
      published: property.published,
      is_active: property.isActive,
      checkout_items: normalizeCheckoutItems(property.checkoutItems),
      review_url: property.reviewUrl.trim(),
      branch_id: property.branchId ?? null,
      guide_visibility: property.guideVisibility ?? 'public',
      ...basicsPayload(property),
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
  // 서버 구조 검사(verify-photo)를 통과한 파일만 안내에 연결한다.
  // 검사에 실패하거나 함수를 부르지 못하면 파일을 지우고 업로드를 막는다.
  // 배포 순서: 마이그레이션 → verify-photo 배포 → 앱 배포(docs/photo-verification.md).
  try {
    await verifyGuidePhotoUpload(imageStoragePath)
  } catch (err) {
    await deleteGuidePhoto(imageStoragePath)
    throw err
  }
  const { data } = db.storage.from(GUIDE_PHOTOS_BUCKET).getPublicUrl(imageStoragePath)
  return { imageUrl: data.publicUrl, imageStoragePath }
}

/**
 * 업로드된 안내 사진의 서버 구조 검사(Edge Function verify-photo).
 * 함수가 구조가 맞지 않는 객체를 지우므로, 여기서 실패하면 연결하지 않는다.
 */
export async function verifyGuidePhotoUpload(
  imageStoragePath: string,
): Promise<void> {
  const { data, error } = await client().functions.invoke('verify-photo', {
    body: { bucket: GUIDE_PHOTOS_BUCKET, path: imageStoragePath },
  })
  if (error) {
    throw new Error(
      '사진 검증을 마치지 못했어요. 잠시 뒤 다시 저장해 주세요.',
    )
  }
  if (!data || (data as { ok?: unknown }).ok !== true) {
    throw new Error(
      '사진 파일 형식이 올바르지 않아요. 다른 JPEG, PNG, WebP 사진을 선택해 주세요.',
    )
  }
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

export interface UploadedGuideVideo {
  videoUrl: string
  videoStoragePath: string
}

/**
 * 안내 동영상 업로드. 경로는 owner/property/content 규칙을 따르고,
 * Storage RLS가 본인 숙소·안내인지 다시 검증한다.
 * 안내 행이 먼저 저장돼 있어야 정책이 열린다.
 * 길이(120초) 검사는 폼의 validateGuideVideo가 맡고, 여기서는
 * 타입·크기·매직바이트를 다시 확인한다.
 */
export async function uploadGuideVideo(input: {
  ownerId: string
  propertyId: string
  contentId: string
  file: File
}): Promise<UploadedGuideVideo> {
  const validationError = validateGuideVideoFile(input.file)
  if (validationError) throw new Error(validationError)
  const signatureError = await validateGuideVideoSignature(input.file)
  if (signatureError) throw new Error(signatureError)
  const mimeType = guideVideoMimeType(input.file)
  if (!mimeType) throw new Error('동영상은 MP4, WebM 파일만 올릴 수 있어요.')
  const videoStoragePath = buildGuideVideoPath({
    ownerId: input.ownerId,
    propertyId: input.propertyId,
    contentId: input.contentId,
    fileId: crypto.randomUUID(),
    extension: guideVideoExtension(mimeType),
  })
  const db = client()
  const { error } = await db.storage
    .from(GUIDE_VIDEOS_BUCKET)
    .upload(videoStoragePath, input.file, {
      contentType: mimeType,
      cacheControl: '31536000',
      upsert: false,
    })
  if (error) throw new Error(error.message)
  const { data } = db.storage.from(GUIDE_VIDEOS_BUCKET).getPublicUrl(videoStoragePath)
  return { videoUrl: data.publicUrl, videoStoragePath }
}

/** 업로드 동영상 정리. 실패 여부는 호출자가 오류 로그와 안내 문구로 남긴다. */
export async function deleteGuideVideo(videoStoragePath: string): Promise<boolean> {
  if (!videoStoragePath) return true
  try {
    const { error } = await client()
      .storage.from(GUIDE_VIDEOS_BUCKET)
      .remove([videoStoragePath])
    return !error
  } catch {
    return false
  }
}

/** 숙소 복제 시 업로드 동영상을 새 안내 전용 경로로 복사한다. */
export async function copyGuideVideo(input: {
  sourcePath: string
  ownerId: string
  propertyId: string
  contentId: string
}): Promise<UploadedGuideVideo> {
  const extension = input.sourcePath.split('.').pop()?.toLowerCase() ?? ''
  const videoStoragePath = buildGuideVideoPath({
    ownerId: input.ownerId,
    propertyId: input.propertyId,
    contentId: input.contentId,
    fileId: crypto.randomUUID(),
    extension,
  })
  const db = client()
  const { error } = await db.storage
    .from(GUIDE_VIDEOS_BUCKET)
    .copy(input.sourcePath, videoStoragePath)
  if (error) throw new Error(error.message)
  const { data } = db.storage.from(GUIDE_VIDEOS_BUCKET).getPublicUrl(videoStoragePath)
  return { videoUrl: data.publicUrl, videoStoragePath }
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

export interface WifiInfo {
  ssid: string
  password: string
  /** WPA/WPA2/WEP/nopass 등. 빈 값이면 WPA로 본다. */
  security: string
}

export const EMPTY_WIFI: WifiInfo = { ssid: '', password: '', security: '' }

export interface LocalPlace {
  id: string
  propertyId: string
  category: string
  name: string
  description: string
  /** 거리 안내 문구 (예: 도보 3분, 지하철 2정거장) */
  distanceText: string
  walkMinutes: number | null
  /** 지도 검색어. 비어 있으면 장소 이름을 쓴다. */
  mapQuery: string
  sortOrder: number
  isVisible: boolean
}

export interface ServiceItem {
  id: string
  propertyId: string
  name: string
  description: string
  priceKrw: number
  /** 결제 안내 문구 (PG 연동 전 안내까지만) */
  paymentGuide: string
  sortOrder: number
  isActive: boolean
}

export type TranslationLocale = 'en' | 'ja' | 'zh'

export interface ContentTranslation {
  contentId: string
  locale: TranslationLocale
  title: string
  body: string
}

export interface PublicGuide {
  property: {
    id: string
    name: string
    type: PropertyType
    publicSlug: string
    coverImageUrl: string
    /** 대표사진 최대 5장. 첫 장이 coverImageUrl과 같다. */
    coverImageUrls: string[]
    checkoutItems: string[]
    reviewUrl: string
    shareCode?: string
    /** 공개 선택된 기본 정보만. 비공개 주소·연락처는 빈 값이다. */
    basics: PublicPropertyBasics
  }
  contents: ContentItem[]
  /**
   * 안내 본문 조회만 실패한 경우 true. 숙소 기본 정보는 있으므로
   * 퇴실·만족도·요청 같은 기능은 막지 않고 안내만 비워 둔다.
   */
  contentsLoadFailed?: boolean
  /** 공개 QR 안내에 나가는 와이파이 정보. 출입 안내·도어 코드는 여기 넣지 않는다. */
  wifi: WifiInfo
  localPlaces: LocalPlace[]
  serviceItems: ServiceItem[]
  translations: ContentTranslation[]
}

/**
 * 경쟁사 기능 확장 컬럼(anon 조회 가능해야 하는 것만).
 * access_guide·door_code는 공개 조회에 절대 넣지 않는다(예약자 전용 RPC만).
 */
export const PUBLIC_WIFI_COLUMNS = 'wifi_ssid,wifi_password,wifi_security'
export const PUBLIC_PLACE_COLUMNS =
  'id,property_id,category,name,description,distance_text,walk_minutes,map_query,sort_order,is_visible'
export const PUBLIC_SERVICE_ITEM_COLUMNS =
  'id,property_id,name,description,price_krw,payment_guide,sort_order,is_active'
export const PUBLIC_TRANSLATION_COLUMNS = 'content_id,locale,title,body'

function toLocalPlace(row: Record<string, unknown>): LocalPlace {
  return {
    id: row.id as string,
    propertyId: row.property_id as string,
    category: (row.category as string) ?? '',
    name: (row.name as string) ?? '',
    description: (row.description as string) ?? '',
    distanceText: (row.distance_text as string) ?? '',
    walkMinutes:
      row.walk_minutes === null || row.walk_minutes === undefined
        ? null
        : Number(row.walk_minutes),
    mapQuery: (row.map_query as string) ?? '',
    sortOrder: Number(row.sort_order ?? 0),
    isVisible: row.is_visible === undefined ? true : Boolean(row.is_visible),
  }
}

function toServiceItem(row: Record<string, unknown>): ServiceItem {
  return {
    id: row.id as string,
    propertyId: row.property_id as string,
    name: (row.name as string) ?? '',
    description: (row.description as string) ?? '',
    priceKrw: Number(row.price_krw ?? 0),
    paymentGuide: (row.payment_guide as string) ?? '',
    sortOrder: Number(row.sort_order ?? 0),
    isActive: row.is_active === undefined ? true : Boolean(row.is_active),
  }
}

function toTranslation(row: Record<string, unknown>): ContentTranslation {
  return {
    contentId: row.content_id as string,
    locale: row.locale as TranslationLocale,
    title: (row.title as string) ?? '',
    body: (row.body as string) ?? '',
  }
}

/**
 * 확장 테이블 조회는 마이그레이션·권한이 아직 없으면 빈 값으로 둔다.
 * 공개 안내 본체가 확장 기능 때문에 깨지면 안 된다.
 */
async function safeRows<T>(
  query: PromiseLike<{ data: unknown; error: { message: string } | null }>,
  map: (row: Record<string, unknown>) => T,
): Promise<T[]> {
  try {
    const { data, error } = await query
    if (error || !Array.isArray(data)) return []
    return (data as Array<Record<string, unknown>>).map(map)
  } catch {
    return []
  }
}

interface PublicPropertyRow {
  id: string
  name: string
  type: PropertyType
  public_slug: string
  cover_image_url: string
  cover_image_urls?: string[] | null
  checkout_items?: string[] | null
  review_url?: string | null
  guide_visibility?: string | null
  share_code?: string | null
}

function toPublicProperty(
  row: PublicPropertyRow,
  basics: PublicPropertyBasics,
): PublicGuide['property'] {
  const coverPhotos = normalizeCoverPhotos({
    urls: row.cover_image_urls,
    fallbackUrl: row.cover_image_url,
  })
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    publicSlug: row.public_slug,
    coverImageUrl: coverPhotos[0]?.url ?? '',
    coverImageUrls: coverPhotos.map((photo) => photo.url),
    checkoutItems: normalizeCheckoutItems(
      row.checkout_items?.length ? row.checkout_items : [...DEFAULT_CHECKOUT_ITEMS],
    ),
    reviewUrl: row.review_url ?? '',
    shareCode: row.share_code ?? '',
    basics,
  }
}

/** 발행·활성 숙소의 기본 정보 행만 조회한다. 없으면 null, 실패하면 throw. */
async function fetchPublicPropertyRow(
  slug: string,
): Promise<PublicPropertyRow | null> {
  const db = client()
  let { data: property, error } = await db
    .from('properties')
    .select(PUBLIC_PROPERTY_COLUMNS)
    .eq('public_slug', slug)
    .eq('published', true)
    .eq('is_active', true)
    .maybeSingle()
  if (error && /cover_image_urls/.test(error.message)) {
    // 대표사진 배열 마이그레이션 적용 전이면 기존 단일 사진으로 연다.
    ;({ data: property, error } = await db
      .from('properties')
      .select(
        'id,name,type,public_slug,cover_image_url,published,is_active,created_at,updated_at,checkout_items,review_url',
      )
      .eq('public_slug', slug)
      .eq('published', true)
      .eq('is_active', true)
      .maybeSingle())
  }
  if (error && /guide_visibility|share_code|qr_version/.test(error.message)) {
    ;({ data: property, error } = await db
      .from('properties')
      .select('id,name,type,public_slug,cover_image_url,cover_image_urls,published,is_active,created_at,updated_at,checkout_items,review_url')
      .eq('public_slug', slug)
      .eq('published', true)
      .eq('is_active', true)
      .maybeSingle())
  }
  if (error) throw new Error(error.message)
  if (!property) return null
  const row = property as unknown as PublicPropertyRow
  if (row.guide_visibility === 'private') return null
  return row
}

/**
 * 퇴실·만족도용 최소 조회: 숙소 기본 정보(이름·퇴실 항목·후기 링크)만으로
 * 동작하므로 안내 본문 조회 실패가 제출을 막지 않는다.
 */
export async function fetchCheckoutGuide(
  slug: string,
): Promise<PublicGuide | null> {
  const row = await fetchPublicPropertyRow(slug)
  if (!row) return null
  return {
    property: toPublicProperty(row, { ...EMPTY_PUBLIC_BASICS }),
    contents: [],
    contentsLoadFailed: true,
    wifi: { ...EMPTY_WIFI },
    localPlaces: [],
    serviceItems: [],
    translations: [],
  }
}

/** 로그인 없이 공개 안내 조회. 발행·활성 숙소의 공개+검수 항목만. */
export async function fetchPublicGuide(slug: string): Promise<PublicGuide | null> {
  const db = client()
  const row = await fetchPublicPropertyRow(slug)
  if (!row) return null

  const { data: contents, error: contentError } = await db
    .from('content_items')
    .select(PUBLIC_CONTENT_COLUMNS)
    .eq('property_id', row.id)
    .eq('visibility', 'public')
    .not('reviewed_at', 'is', null)
    .order('sort_order', { ascending: true })
  // 안내 본문 조회 실패가 퇴실·만족도·요청까지 막으면 안 된다.
  // 숙소 기본 정보는 살리고 안내만 비운 채 부분 실패로 알린다.
  const contentsLoadFailed = Boolean(contentError)
  const contentItems = contentError
    ? []
    : ((contents ?? []) as unknown as ContentRow[]).map(toContent)

  const [wifi, localPlaces, serviceItems, translations, basics] = await Promise.all([
    (async (): Promise<WifiInfo> => {
      try {
        const { data, error: wifiError } = await db
          .from('properties')
          .select(PUBLIC_WIFI_COLUMNS)
          .eq('id', row.id)
          .maybeSingle()
        if (wifiError || !data) return { ...EMPTY_WIFI }
        const wifiRow = data as unknown as Record<string, unknown>
        return {
          ssid: (wifiRow.wifi_ssid as string) ?? '',
          password: (wifiRow.wifi_password as string) ?? '',
          security: (wifiRow.wifi_security as string) ?? '',
        }
      } catch {
        return { ...EMPTY_WIFI }
      }
    })(),
    safeRows(
      db
        .from('local_places')
        .select(PUBLIC_PLACE_COLUMNS)
        .eq('property_id', row.id)
        .eq('is_visible', true)
        .order('sort_order', { ascending: true }),
      toLocalPlace,
    ),
    safeRows(
      db
        .from('service_items')
        .select(PUBLIC_SERVICE_ITEM_COLUMNS)
        .eq('property_id', row.id)
        .eq('is_active', true)
        .order('sort_order', { ascending: true }),
      toServiceItem,
    ),
    contentItems.length
      ? safeRows(
          db
            .from('content_translations')
            .select(PUBLIC_TRANSLATION_COLUMNS)
            .in(
              'content_id',
              contentItems.map((c) => c.id),
            ),
          toTranslation,
        )
      : Promise.resolve([] as ContentTranslation[]),
    // 공개 기본 정보는 RPC가 공개 선택된 값만 골라 돌려준다.
    // 마이그레이션 전이면 빈 값으로 두고 안내 본체는 계속 연다.
    (async (): Promise<PublicPropertyBasics> => {
      try {
        const { data, error: basicsError } = await db.rpc(
          'get_public_property_basics',
          { p_slug: slug },
        )
        if (basicsError || !data) return { ...EMPTY_PUBLIC_BASICS }
        const row = data as Record<string, unknown>
        return {
          operatorName: (row.operator_name as string) ?? '',
          address: (row.address as string) ?? '',
          operatorPhone: (row.operator_phone as string) ?? '',
          operatorEmail: (row.operator_email as string) ?? '',
          checkInTime: (row.check_in_time as string) ?? '',
          checkOutTime: (row.check_out_time as string) ?? '',
          maxGuests:
            typeof row.max_guests === 'number' ? row.max_guests : null,
        }
      } catch {
        return { ...EMPTY_PUBLIC_BASICS }
      }
    })(),
  ])

  return {
    property: toPublicProperty(row, basics),
    contents: contentItems,
    contentsLoadFailed,
    wifi,
    localPlaces,
    serviceItems,
    translations,
  }
}

import type { GuestRequest, RequestEvent, RequestStatus, RequestType } from './requests'

export interface SubmittedRequest {
  requestId: string
  token: string | null
  expiresAt: string
  alreadyExists: boolean
  /** 접수번호. 구버전 접수분 중복 응답에서는 null일 수 있다. */
  receiptCode: string | null
}

/** 공개 요청 접수: 서버 RPC가 검증·속도 제한·토큰 발급을 한다. */
export async function submitGuestRequest(input: {
  slug: string
  type: RequestType
  body: string
  idempotencyKey: string
  /** 본인 재발급용 6자리 PIN. 서버에 해시로만 저장된다. */
  pin: string
  /** 기기 키. 서버에 해시로만 저장되고 속도 제한 버킷에 쓰인다. */
  clientKey: string
}): Promise<SubmittedRequest> {
  const { data, error } = await client().rpc('submit_guest_request_v2', {
    p_slug: input.slug,
    p_type: input.type,
    p_body: input.body,
    p_idempotency_key: input.idempotencyKey,
    p_pin: input.pin,
    p_client_key: input.clientKey,
  })
  if (error) throw new Error(error.message)
  const row = (data as Array<Record<string, unknown>>)[0]
  if (!row) throw new Error('요청 접수 결과를 받지 못했어요.')
  return {
    requestId: row.request_id as string,
    token: (row.token as string | null) ?? null,
    expiresAt: row.expires_at as string,
    alreadyExists: Boolean(row.already_exists),
    receiptCode: (row.receipt_code as string | null) ?? null,
  }
}

/**
 * 접수번호+PIN 본인 재발급. 실패 사유는 서버가 구분하지 않으므로
 * token이 null이면 하나의 안내 문구로 보여준다.
 */
export async function reissueGuestRequestToken(input: {
  slug: string
  receiptCode: string
  pin: string
}): Promise<{ token: string | null; expiresAt: string | null }> {
  const { data, error } = await client().rpc('reissue_guest_request_token', {
    p_slug: input.slug,
    p_receipt_code: input.receiptCode,
    p_pin: input.pin,
  })
  if (error) throw new Error(error.message)
  const row = (data as Array<Record<string, unknown>>)[0]
  if (!row) return { token: null, expiresAt: null }
  return {
    token: (row.token as string | null) ?? null,
    expiresAt: (row.expires_at as string | null) ?? null,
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

/**
 * 본인 약관 동의 버전. 재동의 모달 판정용으로 프로필 조회와 분리해
 * 조회 실패가 역할·정지 상태 확인을 막지 않게 한다.
 */
export async function fetchMyTermsVersion(userId: string): Promise<string | null> {
  const { data, error } = await client()
    .from('profiles')
    .select('terms_version')
    .eq('id', userId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  const value = (data as Record<string, unknown>).terms_version
  return typeof value === 'string' ? value : null
}

/** 약관 재동의 기록 (RPC accept_terms). */
export async function acceptTerms(input: {
  termsVersion: string
  privacyVersion: string
}): Promise<void> {
  const { error } = await client().rpc('accept_terms', {
    p_version: input.termsVersion,
  })
  if (error) throw new Error(error.message)
}

/**
 * 도움 요청 확인 링크 재발급 (RPC reissue_request_token).
 * 기존 토큰은 무효가 되고 새 토큰을 돌려받는다.
 */
export async function reissueRequestToken(requestId: string): Promise<string> {
  const { data, error } = await client().rpc('reissue_request_token', {
    p_request_id: requestId,
  })
  if (error) throw new Error(error.message)
  const token = extractReissuedToken(data)
  if (!token) throw new Error('새 확인 링크를 받지 못했어요.')
  return token
}

/** 내 데이터 전체 내보내기 (RPC export_my_data, JSON). */
export async function exportMyData(): Promise<unknown> {
  const { data, error } = await client().rpc('export_my_data')
  if (error) throw new Error(error.message)
  return data
}

export interface MySubscription {
  status: string
  propertyLimit: number
  expiresAt: string | null
}

/** 본인 구독(숙소 한도 포함). RLS로 본인 행만 조회된다. */
export async function fetchMySubscription(
  userId: string,
): Promise<MySubscription | null> {
  const { data, error } = await client()
    .from('subscriptions')
    .select('status,property_limit,expires_at')
    .eq('owner_id', userId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  const row = data as Record<string, unknown>
  return {
    status: (row.status as string) ?? 'TRIAL',
    propertyLimit: Number(row.property_limit ?? 1),
    expiresAt: (row.expires_at as string | null) ?? null,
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

/**
 * 자동 번역·AI 챗봇 서버 연동 상태.
 * Edge Function이 아직 배포되지 않았거나 응답 형식이 다르면 예외를 던지지
 * 않고 미연결 폴백을 돌려준다. 키 값은 클라이언트로 오지 않는다.
 */
export async function fetchAiIntegrationStatus(): Promise<AiIntegrationStatus> {
  if (!supabase) return fallbackAiIntegrationStatus()
  try {
    const { data, error } = await supabase.functions.invoke('ai-assist', {
      body: { action: 'status' },
    })
    if (error) return fallbackAiIntegrationStatus(true)
    return normalizeAiIntegrationStatus(data)
  } catch {
    return fallbackAiIntegrationStatus(true)
  }
}

const NOTIFICATION_LOG_COLUMNS =
  'id,request_id,checkout_report_id,service_request_id,cleaning_job_id,event_type,channel,status,attempts,error_message,sent_at,created_at,updated_at'
/** 청소 알림 마이그레이션(20261219000000) 적용 전 컬럼. 적용 전에도 목록은 보여야 한다. */
const NOTIFICATION_LOG_COLUMNS_LEGACY =
  'id,request_id,checkout_report_id,service_request_id,event_type,channel,status,attempts,error_message,sent_at,created_at,updated_at'

function toNotificationLog(row: Record<string, unknown>): NotificationLog {
  return {
    id: row.id as string,
    requestId: (row.request_id as string | null) ?? null,
    checkoutReportId: (row.checkout_report_id as string | null) ?? null,
    serviceRequestId: (row.service_request_id as string | null) ?? null,
    cleaningJobId: (row.cleaning_job_id as string | null) ?? null,
    eventType: row.event_type as string,
    channel: row.channel as NotificationLog['channel'],
    status: row.status as NotificationLog['status'],
    attempts: Number(row.attempts ?? 0),
    errorMessage: (row.error_message as string | null) ?? null,
    sentAt: (row.sent_at as string | null) ?? null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  }
}

/** 운영자 현황판용 알림 기록. 본인 숙소 요청 건만 RLS로 조회된다. */
export async function fetchNotificationLogs(
  requestIds: string[],
  checkoutReportIds: string[] = [],
  cleaningJobIds: string[] = [],
): Promise<NotificationLog[]> {
  if (
    requestIds.length === 0 &&
    checkoutReportIds.length === 0 &&
    cleaningJobIds.length === 0
  )
    return []
  const filters: string[] = []
  if (requestIds.length) filters.push(`request_id.in.(${requestIds.join(',')})`)
  if (checkoutReportIds.length)
    filters.push(`checkout_report_id.in.(${checkoutReportIds.join(',')})`)
  if (cleaningJobIds.length)
    filters.push(`cleaning_job_id.in.(${cleaningJobIds.join(',')})`)
  const query = (columns: string, orFilter: string) =>
    client()
      .from('notification_logs')
      .select(columns)
      .or(orFilter)
      .order('created_at', { ascending: false })
  let { data, error } = await query(NOTIFICATION_LOG_COLUMNS, filters.join(','))
  if (error) {
    // 마이그레이션 적용 전이면 cleaning_job_id 컬럼·필터만 빼고 다시 조회한다.
    const legacyFilters = filters.filter((f) => !f.startsWith('cleaning_job_id.'))
    if (legacyFilters.length === 0) return []
    ;({ data, error } = await query(
      NOTIFICATION_LOG_COLUMNS_LEGACY,
      legacyFilters.join(','),
    ))
  }
  if (error) throw new Error(error.message)
  return (data as unknown as Array<Record<string, unknown>>).map(toNotificationLog)
}

/**
 * 알림 설정 화면용 발송 상태 재료. RLS로 본인 숙소 알림만 조회된다.
 * 제공자 키는 클라이언트가 볼 수 없으므로, 최근 기록(성공·대기·실패)과
 * 발송 시각이 지난 자동 메시지 대기 건수로 연결 상태를 추정해 보여준다.
 */
export async function fetchNotificationDeliveryStatus(): Promise<{
  logs: NotificationLog[]
  scheduledDuePending: number
  scheduledFailed: number
}> {
  const db = client()
  const logsQuery = (columns: string) =>
    db
      .from('notification_logs')
      .select(columns)
      .order('created_at', { ascending: false })
      .limit(LIST_LIMIT)
  const [logsFirst, dueResult, failedResult] = await Promise.all([
    logsQuery(NOTIFICATION_LOG_COLUMNS),
    
    db
      .from('scheduled_messages')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending')
      .lte('send_at', new Date().toISOString()),
    db
      .from('scheduled_messages')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'failed'),
  ])
  // 마이그레이션 적용 전이면 cleaning_job_id만 빼고 다시 조회한다.
  const logsResult = logsFirst.error
    ? await logsQuery(NOTIFICATION_LOG_COLUMNS_LEGACY)
    : logsFirst
  if (logsResult.error) throw new Error(logsResult.error.message)
  if (dueResult.error) throw new Error(dueResult.error.message)
  if (failedResult.error) throw new Error(failedResult.error.message)
  return {
    logs: (logsResult.data as unknown as Array<Record<string, unknown>>).map(
      toNotificationLog,
    ),
    scheduledDuePending: dueResult.count ?? 0,
    scheduledFailed: failedResult.count ?? 0,
  }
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
  const photos = normalizeCoverPhotos({
    urls: Array.isArray(row.cover_image_urls)
      ? (row.cover_image_urls as string[])
      : undefined,
    storagePaths: Array.isArray(row.cover_image_storage_paths)
      ? (row.cover_image_storage_paths as string[])
      : undefined,
    fallbackUrl: (row.cover_image_url as string) ?? '',
    fallbackStoragePath: (row.cover_image_storage_path as string) ?? '',
  })
  return {
    id: row.id as string,
    ownerId: row.owner_id as string,
    name: row.name as string,
    type: row.type as PropertyType,
    publicSlug: row.public_slug as string,
    contactGuide: (row.contact_guide as string) ?? '',
    coverImageUrl: photos[0]?.url ?? '',
    coverImageStoragePath: photos[0]?.storagePath ?? '',
    coverImageUrls: photos.map((photo) => photo.url),
    coverImageStoragePaths: photos.map((photo) => photo.storagePath),
    published: Boolean(row.published),
    isActive: Boolean(row.is_active),
    createdAt: row.created_at as string,
    checkoutItems: normalizeCheckoutItems(
      Array.isArray(row.checkout_items) && row.checkout_items.length
        ? (row.checkout_items as string[])
        : [...DEFAULT_CHECKOUT_ITEMS],
    ),
    reviewUrl: (row.review_url as string) ?? '',
    basics: basicsFromRow(row as Partial<PropertyRow>),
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
  basics: PropertyBasics
  reason: string
}): Promise<void> {
  const basics = cleanPropertyBasics(normalizePropertyBasics(input.basics))
  const { error } = await client().rpc('master_update_property', {
    p_property_id: input.propertyId,
    p_name: input.name,
    p_type: input.type,
    p_contact_guide: input.contactGuide,
    p_cover_image_url: input.coverImageUrl,
    p_published: input.published,
    p_is_active: input.isActive,
    p_operator_name: basics.operatorName,
    p_address_area: basics.addressArea,
    p_address_detail: basics.addressDetail,
    p_unit_info: basics.unitInfo,
    p_operator_phone: basics.operatorPhone,
    p_operator_email: basics.operatorEmail,
    p_check_in_time: basics.checkInTime,
    p_check_out_time: basics.checkOutTime,
    p_max_guests: basics.maxGuests,
    p_show_address_public: basics.showAddressPublic,
    p_show_contact_public: basics.showContactPublic,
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
    .limit(CHECKOUT_LIST_LIMIT)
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
    .limit(LIST_LIMIT)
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

/** 관리자 로그 건수: 삭제 확인 모달의 예정 건수 표시용. MFA 세션만 서버가 허용한다. */
export async function masterLogCounts(): Promise<LogCounts> {
  const { data, error } = await client().rpc('master_log_counts')
  if (error) throw new Error(error.message)
  return parseLogCounts(data)
}

/**
 * 관리자 로그 정리. olderThanDays 0은 전체 삭제(오류 로그만 서버가 허용).
 * 삭제 행위는 서버가 감사 로그에 남긴다.
 */
export async function masterPurgeLogs(
  kind: LogKind,
  olderThanDays: number,
): Promise<number> {
  const { data, error } = await client().rpc('master_purge_logs', {
    p_kind: kind,
    p_older_than_days: olderThanDays,
  })
  if (error) throw new Error(error.message)
  const row = (data ?? {}) as Record<string, unknown>
  return Number(row.deleted ?? 0)
}

export interface MasterPropertyListItem {
  operatorEmail: string
  property: MasterProperty
}

/** 관리자 전체 숙소 목록. 상세 열람은 masterGetProperty가 감사 로그를 남긴다. */
export async function masterListProperties(
  search = '',
  limit = LIST_LIMIT,
): Promise<MasterPropertyListItem[]> {
  const { data, error } = await client().rpc('master_list_properties', {
    p_search: search,
    p_limit: limit,
  })
  if (error) throw new Error(error.message)
  return (data as Array<Record<string, unknown>>).map((row) => ({
    operatorEmail: (row.operator_email as string) ?? '',
    property: toMasterProperty(row),
  }))
}

export interface MasterRequestListItem {
  propertyName: string
  operatorEmail: string
  request: GuestRequest
}

export interface MasterRequestList {
  openCount: number
  totalCount: number
  requests: MasterRequestListItem[]
}

/** 관리자 전체 도움 요청 목록 + 전체 기준 미처리 수. */
export async function masterListRequests(
  status: '' | RequestStatus = '',
  limit = LIST_LIMIT,
): Promise<MasterRequestList> {
  const { data, error } = await client().rpc('master_list_requests', {
    p_status: status,
    p_limit: limit,
  })
  if (error) throw new Error(error.message)
  const root = (data ?? {}) as Record<string, unknown>
  const rows = (root.requests as Array<Record<string, unknown>>) ?? []
  return {
    openCount: Number(root.open_count ?? 0),
    totalCount: Number(root.total_count ?? 0),
    requests: rows.map((row) => ({
      propertyName: (row.property_name as string) ?? '',
      operatorEmail: (row.operator_email as string) ?? '',
      request: {
        id: row.id as string,
        propertyId: row.property_id as string,
        type: row.type as RequestType,
        body: row.body as string,
        status: row.status as RequestStatus,
        createdAt: row.created_at as string,
        updatedAt: row.updated_at as string,
      },
    })),
  }
}

// --- 경쟁사 기능: 와이파이·주변 장소·예약·부가서비스·메시지·번역 ---
// 스키마·RPC는 supabase/migrations/20261217011000_competitor_features.sql 기준.

export interface PropertyAccess extends WifiInfo {
  /** 예약자 전용 출입 안내. 공개 안내에는 나가지 않는다. */
  accessGuide: string
  /** 예약자 전용 도어 코드. 공개 안내에는 나가지 않는다. */
  doorCode: string
}

export const EMPTY_PROPERTY_ACCESS: PropertyAccess = {
  ...EMPTY_WIFI,
  accessGuide: '',
  doorCode: '',
}

const ACCESS_COLUMNS = 'wifi_ssid,wifi_password,wifi_security,access_guide,door_code'

/** 운영자: 본인 숙소의 와이파이·출입 정보. RLS가 소유권을 검증한다. */
export async function fetchPropertyAccess(propertyId: string): Promise<PropertyAccess> {
  const { data, error } = await client()
    .from('properties')
    .select(ACCESS_COLUMNS)
    .eq('id', propertyId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return { ...EMPTY_PROPERTY_ACCESS }
  const row = data as unknown as Record<string, unknown>
  return {
    ssid: (row.wifi_ssid as string) ?? '',
    password: (row.wifi_password as string) ?? '',
    security: (row.wifi_security as string) ?? '',
    accessGuide: (row.access_guide as string) ?? '',
    doorCode: (row.door_code as string) ?? '',
  }
}

export async function savePropertyAccess(
  propertyId: string,
  access: PropertyAccess,
): Promise<void> {
  const security = ['WPA', 'WEP', 'nopass'].includes(access.security)
    ? access.security
    : 'WPA'
  const { error } = await client()
    .from('properties')
    .update({
      wifi_ssid: access.ssid.trim(),
      wifi_password: access.password,
      wifi_security: security,
      access_guide: access.accessGuide,
      door_code: access.doorCode.trim(),
    })
    .eq('id', propertyId)
  if (error) throw new Error(error.message)
}

// --- 주변 장소 (운영자 CRUD) ---

export async function fetchLocalPlaces(propertyId: string): Promise<LocalPlace[]> {
  const { data, error } = await client()
    .from('local_places')
    .select(PUBLIC_PLACE_COLUMNS)
    .eq('property_id', propertyId)
    .order('sort_order', { ascending: true })
  if (error) throw new Error(error.message)
  return (data as unknown as Array<Record<string, unknown>>).map(toLocalPlace)
}

export async function saveLocalPlace(place: LocalPlace): Promise<LocalPlace> {
  const { data, error } = await client()
    .from('local_places')
    .upsert({
      id: place.id,
      property_id: place.propertyId,
      category: place.category.trim() || '주변',
      name: place.name.trim(),
      description: place.description,
      distance_text: place.distanceText.trim(),
      walk_minutes: place.walkMinutes,
      map_query: place.mapQuery.trim(),
      sort_order: place.sortOrder,
      is_visible: place.isVisible,
    })
    .select(PUBLIC_PLACE_COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  return toLocalPlace(data as unknown as Record<string, unknown>)
}

export async function deleteLocalPlace(id: string): Promise<void> {
  const { error } = await client().from('local_places').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

// --- 부가서비스 항목 (운영자 CRUD) ---

export async function fetchServiceItems(propertyId: string): Promise<ServiceItem[]> {
  const { data, error } = await client()
    .from('service_items')
    .select(PUBLIC_SERVICE_ITEM_COLUMNS)
    .eq('property_id', propertyId)
    .order('sort_order', { ascending: true })
  if (error) throw new Error(error.message)
  return (data as unknown as Array<Record<string, unknown>>).map(toServiceItem)
}

export async function saveServiceItem(item: ServiceItem): Promise<ServiceItem> {
  const { data, error } = await client()
    .from('service_items')
    .upsert({
      id: item.id,
      property_id: item.propertyId,
      name: item.name.trim(),
      description: item.description,
      price_krw: Math.max(0, Math.round(item.priceKrw) || 0),
      payment_guide: item.paymentGuide,
      sort_order: item.sortOrder,
      is_active: item.isActive,
    })
    .select(PUBLIC_SERVICE_ITEM_COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  return toServiceItem(data as unknown as Record<string, unknown>)
}

export async function deleteServiceItem(id: string): Promise<void> {
  const { error } = await client().from('service_items').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

// --- 부가서비스 신청 ---

export type ServiceRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'

export interface ServiceRequest {
  id: string
  propertyId: string
  serviceItemId: string
  /** 이름·표시. 이메일이면 운영자가 그 주소로 연락할 수 있다. */
  guestLabel: string
  note: string
  status: ServiceRequestStatus
  createdAt: string
  decidedAt: string | null
  /** 확인 링크 만료 시각. 마이그레이션 적용 전 조회에서는 null */
  expiresAt: string | null
  /** 확인 링크 폐기 시각. 폐기되지 않았으면 null */
  revokedAt: string | null
}

const SERVICE_REQUEST_COLUMNS =
  'id,property_id,service_item_id,guest_label,note,status,created_at,decided_at,expires_at,revoked_at'
const SERVICE_REQUEST_COLUMNS_LEGACY =
  'id,property_id,service_item_id,guest_label,note,status,created_at,decided_at'

function toServiceRequest(row: Record<string, unknown>): ServiceRequest {
  return {
    id: row.id as string,
    propertyId: (row.property_id as string) ?? '',
    serviceItemId: (row.service_item_id as string) ?? '',
    guestLabel: (row.guest_label as string) ?? '',
    note: (row.note as string) ?? '',
    status: (row.status as ServiceRequestStatus) ?? 'pending',
    createdAt: (row.created_at as string) ?? '',
    decidedAt: (row.decided_at as string | null) ?? null,
    expiresAt: (row.expires_at as string | null) ?? null,
    revokedAt: (row.revoked_at as string | null) ?? null,
  }
}

/** RPC 반환이 표(배열)든 객체든 첫 행을 꺼낸다. */
function firstRpcRow(data: unknown): Record<string, unknown> | null {
  if (Array.isArray(data)) {
    return (data[0] as Record<string, unknown> | undefined) ?? null
  }
  if (data && typeof data === 'object') return data as Record<string, unknown>
  return null
}

export interface SubmittedServiceRequest {
  requestId: string
  /** 같은 멱등 키 재제출이면 null (토큰은 해시만 저장돼 다시 발급할 수 없다). */
  token: string | null
}

/** 공개 부가서비스 신청: 서버 RPC가 검증·속도 제한·토큰 발급을 한다. */
export async function submitServiceRequest(input: {
  slug: string
  serviceItemId: string
  guestLabel: string
  note: string
  idempotencyKey: string
}): Promise<SubmittedServiceRequest> {
  const { data, error } = await client().rpc('submit_service_request', {
    p_slug: input.slug,
    p_service_item_id: input.serviceItemId,
    p_guest_label: input.guestLabel,
    p_note: input.note,
    p_idempotency_key: input.idempotencyKey,
  })
  if (error) throw new Error(error.message)
  const row = firstRpcRow(data)
  if (!row) throw new Error('신청 접수 결과를 받지 못했어요.')
  return {
    requestId: (row.id as string) ?? '',
    token: (row.token as string | null) ?? null,
  }
}

export interface ServiceRequestStatusView {
  id: string
  status: ServiceRequestStatus
  guestLabel: string
  note: string
  createdAt: string
  decidedAt: string | null
  /** 확인 링크 만료 시각. 마이그레이션 적용 전 조회에서는 null */
  expiresAt: string | null
  propertyName: string
  propertySlug: string
  serviceName: string
  priceKrw: number
  paymentGuide: string
}

/** 비공개 확인 링크 토큰으로 본인 신청 하나만 조회한다. */
export async function fetchServiceRequestStatus(
  slug: string,
  token: string,
): Promise<ServiceRequestStatusView | null> {
  const { data, error } = await client().rpc('get_service_request', {
    p_slug: slug,
    p_token: token,
  })
  if (error) throw new Error(error.message)
  const row = firstRpcRow(data)
  if (!row) return null
  return {
    id: row.id as string,
    status: (row.status as ServiceRequestStatus) ?? 'pending',
    guestLabel: (row.guest_label as string) ?? '',
    note: (row.note as string) ?? '',
    createdAt: (row.created_at as string) ?? '',
    decidedAt: (row.decided_at as string | null) ?? null,
    expiresAt: (row.expires_at as string | null) ?? null,
    propertyName: (row.property_name as string) ?? '',
    propertySlug: (row.property_slug as string) ?? slug,
    serviceName: (row.service_item_name as string) ?? '',
    priceKrw: Number(row.price_krw ?? 0),
    paymentGuide: (row.payment_guide as string) ?? '',
  }
}

/** 운영자: 본인 숙소 신청만 RLS로 조회된다. 토큰 해시는 가져오지 않는다. */
export async function fetchServiceRequests(
  propertyIds: string[],
): Promise<ServiceRequest[]> {
  if (propertyIds.length === 0) return []
  const query = (columns: string) =>
    client()
      .from('service_requests')
      .select(columns)
      .in('property_id', propertyIds)
      .order('created_at', { ascending: false })
      .limit(LIST_LIMIT)
  let { data, error } = await query(SERVICE_REQUEST_COLUMNS)
  if (error) {
    // 만료·폐기 마이그레이션(20261219020000) 적용 전이면 링크 상태만 빠지고 목록은 보인다.
    ;({ data, error } = await query(SERVICE_REQUEST_COLUMNS_LEGACY))
  }
  if (error) throw new Error(error.message)
  return (data as unknown as Array<Record<string, unknown>>).map(toServiceRequest)
}

/** 운영자: 본인 숙소 신청의 확인 링크를 폐기한다. 서버 RPC가 소유권을 검증한다. */
export async function revokeServiceRequest(requestId: string): Promise<void> {
  const { error } = await client().rpc('revoke_service_request', {
    p_id: requestId,
  })
  if (error) throw new Error(error.message)
}

/** 운영자 승인·거절: 서버 RPC가 소유권과 상태 전이(대기 중만)를 검증한다. */
export async function decideServiceRequest(input: {
  requestId: string
  decision: 'approved' | 'rejected'
}): Promise<void> {
  const { error } = await client().rpc('decide_service_request', {
    p_id: input.requestId,
    p_status: input.decision,
  })
  if (error) throw new Error(error.message)
}

// --- 예약 (운영자 등록·폐기, 예약자 전용 안내) ---

export interface Reservation {
  id: string
  propertyId: string
  /** 이름·표시. 이메일이면 예약 메시지가 그 주소로 간다. */
  guestLabel: string
  checkinAt: string
  checkoutAt: string
  revokedAt: string | null
  createdAt: string
}

const RESERVATION_COLUMNS =
  'id,property_id,guest_label,checkin_at,checkout_at,revoked_at,created_at'

function toReservation(row: Record<string, unknown>): Reservation {
  return {
    id: row.id as string,
    propertyId: (row.property_id as string) ?? '',
    guestLabel: (row.guest_label as string) ?? '',
    checkinAt: (row.checkin_at as string) ?? '',
    checkoutAt: (row.checkout_at as string) ?? '',
    revokedAt: (row.revoked_at as string | null) ?? null,
    createdAt: (row.created_at as string) ?? '',
  }
}

/** 운영자: 본인 숙소 예약만 RLS로 조회된다. 토큰 해시는 가져오지 않는다. */
export async function fetchReservations(propertyId: string): Promise<Reservation[]> {
  const { data, error } = await client()
    .from('reservations')
    .select(RESERVATION_COLUMNS)
    .eq('property_id', propertyId)
    .order('checkin_at', { ascending: false })
    .limit(LIST_LIMIT)
  if (error) throw new Error(error.message)
  return (data as unknown as Array<Record<string, unknown>>).map(toReservation)
}

export interface CreatedReservation {
  reservationId: string
  /** 전용 링크용 토큰 원문. 이 응답에서만 받을 수 있고 다시 조회할 수 없다. */
  token: string
}

/**
 * 운영자 예약 등록: 서버 RPC가 토큰을 발급하고 해시만 저장하며,
 * 활성 템플릿으로 예약 메시지도 함께 만든다.
 */
export async function createReservation(input: {
  propertyId: string
  guestLabel: string
  checkinAt: string
  checkoutAt: string
}): Promise<CreatedReservation> {
  const { data, error } = await client().rpc('create_reservation', {
    p_property_id: input.propertyId,
    p_guest_label: input.guestLabel,
    p_checkin_at: input.checkinAt,
    p_checkout_at: input.checkoutAt,
  })
  if (error) throw new Error(error.message)
  const row = firstRpcRow(data)
  if (!row) throw new Error('예약 등록 결과를 받지 못했어요.')
  return {
    reservationId: (row.id as string) ?? '',
    token: (row.token as string) ?? '',
  }
}

export async function revokeReservation(reservationId: string): Promise<void> {
  const { error } = await client().rpc('revoke_reservation', { p_id: reservationId })
  if (error) throw new Error(error.message)
}

export type ReservationGuideStatus =
  | 'active'
  | 'before'
  | 'after'
  | 'revoked'
  | 'invalid'

export interface ReservationGuide {
  status: ReservationGuideStatus
  /** 기간 안(active)일 때만 채워진다. 기간 밖·폐기는 상태만 내려온다. */
  propertyName: string
  propertySlug: string
  guestLabel: string
  checkinAt: string
  checkoutAt: string
  accessGuide: string
  doorCode: string
  wifi: WifiInfo
}

/**
 * 예약자 전용 안내: 해시 토큰으로 서버 RPC를 호출한다.
 * 공개 구간은 체크인 24시간 전 ~ 체크아웃 6시간 후(서버 강제).
 */
export async function fetchReservationGuide(
  slug: string,
  token: string,
): Promise<ReservationGuide | null> {
  const { data, error } = await client().rpc('get_reservation_guide', {
    p_slug: slug,
    p_token: token,
  })
  if (error) throw new Error(error.message)
  const row = firstRpcRow(data)
  if (!row) return null
  const status = (row.status as ReservationGuideStatus) ?? 'invalid'
  const active = status === 'active'
  return {
    status,
    propertyName: active ? ((row.property_name as string) ?? '') : '',
    propertySlug: active ? ((row.property_slug as string) ?? slug) : slug,
    guestLabel: active ? ((row.guest_label as string) ?? '') : '',
    checkinAt: active ? ((row.checkin_at as string) ?? '') : '',
    checkoutAt: active ? ((row.checkout_at as string) ?? '') : '',
    // 기간 밖이면 서버가 보내더라도 화면에 쓰지 않는다.
    accessGuide: active ? ((row.access_guide as string) ?? '') : '',
    doorCode: active ? ((row.door_code as string) ?? '') : '',
    wifi: active
      ? {
          ssid: (row.wifi_ssid as string) ?? '',
          password: (row.wifi_password as string) ?? '',
          security: (row.wifi_security as string) ?? '',
        }
      : { ...EMPTY_WIFI },
  }
}

// --- 메시지 템플릿·발송 대기 (운영자) ---

export type MessageTriggerType =
  | 'checkin_minus_1d'
  | 'checkin_day'
  | 'checkout_minus_1d'
  | 'checkout_day'

export interface MessageTemplate {
  id: string
  ownerId: string
  /** null이면 운영자의 모든 숙소에 적용되는 기본 템플릿 */
  propertyId: string | null
  triggerType: MessageTriggerType
  channel: 'email' | 'sms'
  subject: string
  body: string
  isActive: boolean
}

const TEMPLATE_COLUMNS =
  'id,owner_id,property_id,trigger_type,channel,subject,body,is_active'

function toMessageTemplate(row: Record<string, unknown>): MessageTemplate {
  return {
    id: row.id as string,
    ownerId: (row.owner_id as string) ?? '',
    propertyId: (row.property_id as string | null) ?? null,
    triggerType: (row.trigger_type as MessageTriggerType) ?? 'checkin_day',
    channel: row.channel === 'sms' ? 'sms' : 'email',
    subject: (row.subject as string) ?? '',
    body: (row.body as string) ?? '',
    isActive: row.is_active === undefined ? true : Boolean(row.is_active),
  }
}

/** 이 숙소 템플릿 + 전체 숙소 기본 템플릿을 함께 가져온다. */
export async function fetchMessageTemplates(
  ownerId: string,
  propertyId: string,
): Promise<MessageTemplate[]> {
  const { data, error } = await client()
    .from('message_templates')
    .select(TEMPLATE_COLUMNS)
    .eq('owner_id', ownerId)
    .or(`property_id.is.null,property_id.eq.${propertyId}`)
    .order('trigger_type', { ascending: true })
  if (error) throw new Error(error.message)
  return (data as unknown as Array<Record<string, unknown>>).map(toMessageTemplate)
}

export async function saveMessageTemplate(
  template: MessageTemplate,
): Promise<MessageTemplate> {
  const { data, error } = await client()
    .from('message_templates')
    .upsert({
      id: template.id,
      owner_id: template.ownerId,
      property_id: template.propertyId,
      trigger_type: template.triggerType,
      channel: template.channel,
      subject: template.subject.trim(),
      body: template.body,
      is_active: template.isActive,
    })
    .select(TEMPLATE_COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  return toMessageTemplate(data as unknown as Record<string, unknown>)
}

export async function deleteMessageTemplate(id: string): Promise<void> {
  const { error } = await client().from('message_templates').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

export type ScheduledMessageStatus =
  | 'pending'
  | 'sending'
  | 'sent'
  | 'failed'
  | 'cancelled'

export const SCHEDULED_MESSAGE_STATUS_LABELS: Record<ScheduledMessageStatus, string> = {
  pending: '발송 대기',
  sending: '발송 중',
  sent: '발송됨',
  failed: '발송 실패',
  cancelled: '취소됨',
}

export interface ScheduledMessage {
  id: string
  reservationId: string
  templateId: string
  channel: string
  /** 수신처를 모르면 null이고 pending으로 남는다. */
  recipient: string | null
  subject: string
  body: string
  sendAt: string
  status: ScheduledMessageStatus
  attempts: number
  lastError: string
  sentAt: string | null
  createdAt: string
}

const SCHEDULED_MESSAGE_COLUMNS =
  'id,reservation_id,template_id,channel,recipient,subject,body,send_at,status,attempts,last_error,sent_at,created_at'

/**
 * 발송 대기 목록(예약 단위). 발송 키가 없거나 수신처를 모르면 pending으로
 * 남아 있고, 화면은 그 상태를 그대로 보여준다(보낸 척하지 않는다).
 */
export async function fetchScheduledMessages(
  reservationIds: string[],
): Promise<ScheduledMessage[]> {
  if (reservationIds.length === 0) return []
  const { data, error } = await client()
    .from('scheduled_messages')
    .select(SCHEDULED_MESSAGE_COLUMNS)
    .in('reservation_id', reservationIds)
    .order('send_at', { ascending: true })
    .limit(LIST_LIMIT)
  if (error) throw new Error(error.message)
  return (data as unknown as Array<Record<string, unknown>>).map((row) => ({
    id: row.id as string,
    reservationId: (row.reservation_id as string) ?? '',
    templateId: (row.template_id as string) ?? '',
    channel: (row.channel as string) ?? 'email',
    recipient: (row.recipient as string | null) ?? null,
    subject: (row.subject as string) ?? '',
    body: (row.body as string) ?? '',
    sendAt: (row.send_at as string) ?? '',
    status: (row.status as ScheduledMessageStatus) ?? 'pending',
    attempts: Number(row.attempts ?? 0),
    lastError: (row.last_error as string) ?? '',
    sentAt: (row.sent_at as string | null) ?? null,
    createdAt: (row.created_at as string) ?? '',
  }))
}

// --- 안내 번역 (운영자 저장, 공개 조회는 fetchPublicGuide) ---

export async function fetchContentTranslations(
  contentIds: string[],
): Promise<ContentTranslation[]> {
  if (contentIds.length === 0) return []
  const { data, error } = await client()
    .from('content_translations')
    .select(PUBLIC_TRANSLATION_COLUMNS)
    .in('content_id', contentIds)
  if (error) throw new Error(error.message)
  return (data as unknown as Array<Record<string, unknown>>).map(toTranslation)
}

/**
 * 안내 하나의 en/ja/zh 번역을 저장한다.
 * 제목·본문이 모두 빈 언어는 행을 지워 원문으로 돌아가게 한다.
 */
export async function saveContentTranslations(
  contentId: string,
  translations: ContentTranslation[],
): Promise<ContentTranslation[]> {
  const db = client()
  const filled = translations.filter((t) => t.title.trim() || t.body.trim())
  const emptied = translations.filter((t) => !t.title.trim() && !t.body.trim())
  if (filled.length) {
    const { error } = await db.from('content_translations').upsert(
      filled.map((t) => ({
        content_id: contentId,
        locale: t.locale,
        title: t.title.trim(),
        body: t.body,
      })),
      { onConflict: 'content_id,locale' },
    )
    if (error) throw new Error(error.message)
  }
  for (const t of emptied) {
    const { error } = await db
      .from('content_translations')
      .delete()
      .eq('content_id', contentId)
      .eq('locale', t.locale)
    if (error) throw new Error(error.message)
  }
  return filled.map((t) => ({ ...t, contentId, title: t.title.trim() }))
}

export async function masterListAdmins(): Promise<AdminAccount[]> {
  const { data, error } = await client().rpc('master_list_admins')
  if (error) throw new Error(error.message)
  return (data as Array<Record<string, unknown>>).map((row) => ({
    id: row.id as string,
    email: (row.email as string) ?? '',
    displayName: (row.display_name as string) ?? '',
    createdAt: row.created_at as string,
    expiresAt: (row.master_expires_at as string | null) ?? null,
    lastSignInAt: (row.last_sign_in_at as string | null) ?? null,
  }))
}

export async function masterSetAdminExpiry(input: {
  adminId: string
  expiresAt: string | null
  reason: string
}): Promise<void> {
  const { error } = await client().rpc('master_set_admin_expiry', {
    p_admin_id: input.adminId,
    p_expires_at: input.expiresAt,
    p_reason: input.reason,
  })
  if (error) throw new Error(error.message)
}

export async function masterListMigrations(): Promise<MigrationStatus[]> {
  const { data, error } = await client().rpc('master_list_migrations')
  if (error) throw new Error(error.message)
  return (data as Array<Record<string, unknown>>).map((row) => ({
    version: row.version as string,
    description: (row.description as string) ?? '',
    status: row.status as MigrationStatus['status'],
    errorMessage: (row.error_message as string) ?? '',
    appliedAt: (row.applied_at as string | null) ?? null,
    updatedAt: row.updated_at as string,
  }))
}

export async function masterMarkMigration(input: {
  version: string
  status: MigrationStatus['status']
  errorMessage: string
  reason: string
}): Promise<void> {
  const { error } = await client().rpc('master_mark_migration', {
    p_version: input.version,
    p_status: input.status,
    p_error: input.errorMessage,
    p_reason: input.reason,
  })
  if (error) throw new Error(error.message)
}

export async function reissuePropertyQr(propertyId: string): Promise<{
  publicSlug: string
  shareCode: string
  qrVersion: number
}> {
  const { data, error } = await client().rpc('reissue_property_qr', {
    p_property_id: propertyId,
  })
  if (error) throw new Error(error.message)
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown>
  return {
    publicSlug: row.public_slug as string,
    shareCode: (row.share_code as string) ?? '',
    qrVersion: Number(row.qr_version ?? 1),
  }
}
