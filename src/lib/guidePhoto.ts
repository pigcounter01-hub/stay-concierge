import type { Locale } from './i18nCore'
import { reencodeImage } from './image'
import { imageFileMatchesMime } from './imageSniff'

/**
 * 안내 사진 직접 업로드 규칙.
 * 새 미디어 타입을 추가할 때는 이 파일의 경로·검증 규칙을 재사용하고,
 * 버킷/정책은 마이그레이션에서 따로 넓힌다.
 */
export const GUIDE_PHOTOS_BUCKET = 'guide-photos'
export const GUIDE_PHOTO_MAX_DIMENSION = 1600
export const GUIDE_PHOTO_QUALITY = 0.85
/** 선택한 원본 파일 상한. 브라우저 메모리와 압축 시간을 지키기 위한 값이다. */
export const GUIDE_PHOTO_MAX_ORIGINAL_BYTES = 15 * 1024 * 1024
/** 압축 후 업로드 상한. Storage 버킷 file_size_limit와 같은 값이어야 한다. */
export const GUIDE_PHOTO_MAX_UPLOAD_BYTES = 5 * 1024 * 1024

export const GUIDE_PHOTO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export type GuidePhotoMimeType = (typeof GUIDE_PHOTO_MIME_TYPES)[number]

const EXTENSION_BY_MIME: Record<GuidePhotoMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

const MIME_BY_EXTENSION: Record<string, GuidePhotoMimeType> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function guidePhotoMimeType(file: Pick<File, 'name' | 'type'>): GuidePhotoMimeType | null {
  const type = file.type.toLowerCase()
  if ((GUIDE_PHOTO_MIME_TYPES as readonly string[]).includes(type)) {
    return type as GuidePhotoMimeType
  }
  // 일부 모바일 브라우저는 파일 타입을 비워 보낸다. 확장자로만 보완하고,
  // 실제 디코딩·재인코딩에 성공해야 업로드되므로 위장 파일은 여기서 통과해도 막힌다.
  if (!type) {
    const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
    return MIME_BY_EXTENSION[extension] ?? null
  }
  return null
}

const PHOTO_MESSAGES: Record<
  Locale,
  { type: string; empty: string; originalTooLarge: string; uploadTooLarge: string }
> = {
  ko: {
    type: '사진은 JPEG, PNG, WebP 파일만 올릴 수 있어요.',
    empty: '빈 파일은 올릴 수 없어요.',
    originalTooLarge: '원본 사진은 15MB 이하만 선택할 수 있어요.',
    uploadTooLarge: '압축한 사진이 5MB를 넘어 업로드할 수 없어요. 더 작은 사진을 선택해 주세요.',
  },
  en: {
    type: 'Only JPEG, PNG, or WebP photo files can be uploaded.',
    empty: 'Empty files cannot be uploaded.',
    originalTooLarge: 'Original photos must be 15MB or smaller.',
    uploadTooLarge: 'The compressed photo exceeds 5MB and cannot be uploaded. Choose a smaller photo.',
  },
  ja: {
    type: '写真はJPEG、PNG、WebPファイルのみアップロードできます。',
    empty: '空のファイルはアップロードできません。',
    originalTooLarge: '元の写真は15MB以下のみ選択できます。',
    uploadTooLarge: '圧縮した写真が5MBを超えるためアップロードできません。より小さい写真を選んでください。',
  },
  zh: {
    type: '照片只能上传 JPEG、PNG、WebP 文件。',
    empty: '无法上传空文件。',
    originalTooLarge: '原图只能选择 15MB 以下的照片。',
    uploadTooLarge: '压缩后的照片超过 5MB，无法上传。请选择较小的照片。',
  },
}

export function validateGuidePhotoFile(
  file: Pick<File, 'name' | 'type' | 'size'>,
  stage: 'original' | 'upload' = 'original',
  locale: Locale = 'ko',
): string | null {
  const m = PHOTO_MESSAGES[locale]
  if (!guidePhotoMimeType(file)) {
    return m.type
  }
  if (file.size <= 0) return m.empty
  const limit =
    stage === 'original' ? GUIDE_PHOTO_MAX_ORIGINAL_BYTES : GUIDE_PHOTO_MAX_UPLOAD_BYTES
  if (file.size > limit) {
    return stage === 'original' ? m.originalTooLarge : m.uploadTooLarge
  }
  return null
}

export function guidePhotoExtension(mimeType: GuidePhotoMimeType): string {
  return EXTENSION_BY_MIME[mimeType]
}

export interface GuidePhotoPathParts {
  ownerId: string
  propertyId: string
  contentId: string
  fileId: string
  extension: string
}

/** 경로 규칙: owner_id/property_id/content_id/file_id.ext */
export function buildGuidePhotoPath(parts: GuidePhotoPathParts): string {
  const extension = parts.extension.toLowerCase().replace(/^\./, '')
  if (
    !UUID_PATTERN.test(parts.ownerId) ||
    !UUID_PATTERN.test(parts.propertyId) ||
    !UUID_PATTERN.test(parts.contentId) ||
    !UUID_PATTERN.test(parts.fileId) ||
    !Object.values(EXTENSION_BY_MIME).includes(extension)
  ) {
    throw new Error('사진 저장 경로를 만들 수 없어요.')
  }
  return `${parts.ownerId}/${parts.propertyId}/${parts.contentId}/${parts.fileId}.${extension}`
}

export function parseGuidePhotoPath(path: string): GuidePhotoPathParts | null {
  const segments = path.split('/')
  if (segments.length !== 4) return null
  const [ownerId, propertyId, contentId, fileName] = segments
  const match = /^([0-9a-f-]{36})\.(jpg|png|webp)$/i.exec(fileName)
  if (!match) return null
  const parts = {
    ownerId,
    propertyId,
    contentId,
    fileId: match[1],
    extension: match[2].toLowerCase(),
  }
  try {
    return buildGuidePhotoPath(parts) === path ? parts : null
  } catch {
    return null
  }
}

export function isGuidePhotoPathFor(
  path: string,
  expected: { ownerId: string; propertyId: string; contentId: string },
): boolean {
  const parsed = parseGuidePhotoPath(path)
  return Boolean(
    parsed &&
      parsed.ownerId === expected.ownerId &&
      parsed.propertyId === expected.propertyId &&
      parsed.contentId === expected.contentId,
  )
}

/** image_url에 저장된 공개 주소에서 업로드 경로만 안전하게 꺼낸다. */
export function extractGuidePhotoPath(imageUrl: string): string | null {
  const marker = `/storage/v1/object/public/${GUIDE_PHOTOS_BUCKET}/`
  const index = imageUrl.indexOf(marker)
  if (index < 0) return null
  const rawPath = imageUrl.slice(index + marker.length).split(/[?#]/)[0]
  try {
    const path = decodeURIComponent(rawPath)
    return parseGuidePhotoPath(path) ? path : null
  } catch {
    return null
  }
}

export interface CoverPhotoPathParts {
  ownerId: string
  propertyId: string
  fileId: string
  extension: string
}

/** 숙소 대표사진 경로 규칙: owner_id/property_id/cover/file_id.ext */
export function buildCoverPhotoPath(parts: CoverPhotoPathParts): string {
  const extension = parts.extension.toLowerCase().replace(/^\./, '')
  if (
    !UUID_PATTERN.test(parts.ownerId) ||
    !UUID_PATTERN.test(parts.propertyId) ||
    !UUID_PATTERN.test(parts.fileId) ||
    !Object.values(EXTENSION_BY_MIME).includes(extension)
  ) {
    throw new Error('대표사진 저장 경로를 만들 수 없어요.')
  }
  return `${parts.ownerId}/${parts.propertyId}/cover/${parts.fileId}.${extension}`
}

export function parseCoverPhotoPath(path: string): CoverPhotoPathParts | null {
  const segments = path.split('/')
  if (segments.length !== 4 || segments[2] !== 'cover') return null
  const [ownerId, propertyId, , fileName] = segments
  const match = /^([0-9a-f-]{36})\.(jpg|png|webp)$/i.exec(fileName)
  if (!match) return null
  const parts = {
    ownerId,
    propertyId,
    fileId: match[1],
    extension: match[2].toLowerCase(),
  }
  try {
    return buildCoverPhotoPath(parts) === path ? parts : null
  } catch {
    return null
  }
}

export function isCoverPhotoPathFor(
  path: string,
  expected: { ownerId: string; propertyId: string },
): boolean {
  const parsed = parseCoverPhotoPath(path)
  return Boolean(
    parsed && parsed.ownerId === expected.ownerId && parsed.propertyId === expected.propertyId,
  )
}

/** cover_image_url에 저장된 공개 주소에서 대표사진 업로드 경로만 꺼낸다. */
export function extractCoverPhotoPath(imageUrl: string): string | null {
  const marker = `/storage/v1/object/public/${GUIDE_PHOTOS_BUCKET}/`
  const index = imageUrl.indexOf(marker)
  if (index < 0) return null
  const rawPath = imageUrl.slice(index + marker.length).split(/[?#]/)[0]
  try {
    const path = decodeURIComponent(rawPath)
    return parseCoverPhotoPath(path) ? path : null
  } catch {
    return null
  }
}

/**
 * 안내 사진은 공개 버킷에 올라가므로 원본을 그대로 올리지 않는다.
 * 캔버스 재인코딩으로 EXIF(위치정보 포함)를 제거하고 긴 변을 1600px로 줄인다.
 * 디코딩·재인코딩에 실패하면 원본으로 대체하지 않고 업로드를 막는다.
 */
export async function prepareGuidePhoto(file: File): Promise<File> {
  const originalError = validateGuidePhotoFile(file, 'original')
  if (originalError) throw new Error(originalError)
  const mimeType = guidePhotoMimeType(file)
  if (!mimeType) throw new Error('사진은 JPEG, PNG, WebP 파일만 올릴 수 있어요.')
  // 확장자·타입 위장 차단: 실제 매직바이트가 선언 타입과 같아야 한다.
  if (!(await imageFileMatchesMime(file, mimeType))) {
    throw new Error('사진 파일 형식이 올바르지 않아요. 다른 JPEG, PNG, WebP 사진을 선택해 주세요.')
  }

  let prepared: File
  try {
    prepared = await reencodeImage(file, {
      maxDimension: GUIDE_PHOTO_MAX_DIMENSION,
      quality: GUIDE_PHOTO_QUALITY,
      mimeType,
    })
  } catch {
    throw new Error('사진을 읽지 못했어요. 다른 JPEG, PNG, WebP 사진을 선택해 주세요.')
  }

  // PNG처럼 압축 후에도 큰 파일은 흰 배경 JPEG로 한 번 더 줄인다.
  if (prepared.size > GUIDE_PHOTO_MAX_UPLOAD_BYTES && mimeType !== 'image/jpeg') {
    try {
      prepared = await reencodeImage(file, {
        maxDimension: GUIDE_PHOTO_MAX_DIMENSION,
        quality: 0.82,
        mimeType: 'image/jpeg',
        background: '#ffffff',
      })
    } catch {
      throw new Error('사진을 압축하지 못했어요. 더 작은 사진을 선택해 주세요.')
    }
  }
  if (prepared.size > GUIDE_PHOTO_MAX_UPLOAD_BYTES) {
    try {
      prepared = await reencodeImage(prepared, {
        maxDimension: GUIDE_PHOTO_MAX_DIMENSION,
        quality: 0.72,
        mimeType: 'image/jpeg',
        background: '#ffffff',
      })
    } catch {
      throw new Error('사진을 압축하지 못했어요. 더 작은 사진을 선택해 주세요.')
    }
  }

  const uploadError = validateGuidePhotoFile(prepared, 'upload')
  if (uploadError) throw new Error(uploadError)
  return prepared
}

/** 대표사진도 안내 사진과 같은 압축·EXIF 제거 규칙을 쓴다. */
export const prepareCoverPhoto = prepareGuidePhoto
