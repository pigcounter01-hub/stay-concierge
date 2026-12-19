// verify-photo Edge Function의 순수 로직 (Deno·네트워크 의존 없음).
// 앱 테스트(vitest)가 이 파일을 직접 import해 검증한다.
// Deno 배포 시에는 index.ts가 상대 경로로 함께 번들한다.
//
// 검사 범위: 파일 구조(헤더·꼬리·크기 필드)만 본다. 실제 디코딩이나
// 악성코드 검사가 아니므로, 클라이언트 재인코딩(안내 사진)과
// Storage 버킷의 타입·크기 제한이 함께 있어야 한다.

export type PhotoStructureType = 'jpeg' | 'png' | 'webp'

export interface PhotoStructureResult {
  ok: boolean
  type: PhotoStructureType | null
  /** 실패 사유 코드. 통과하면 null. */
  reason: string | null
}

export const PHOTO_STRUCTURE_MIME: Record<PhotoStructureType, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

/** guide-photos 버킷 file_size_limit와 같은 값. */
export const VERIFY_PHOTO_MAX_BYTES = 5 * 1024 * 1024

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
// PNG IEND 청크: 길이 0 + 'IEND' + CRC(AE 42 60 82)
const PNG_IEND = [
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]

function ascii(bytes: Uint8Array, start: number, text: string): boolean {
  if (bytes.length < start + text.length) return false
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[start + i] !== text.charCodeAt(i)) return false
  }
  return true
}

function fail(type: PhotoStructureType | null, reason: string): PhotoStructureResult {
  return { ok: false, type, reason }
}

/**
 * 업로드된 사진 바이트의 구조를 검사한다.
 * - JPEG: FF D8 FF로 시작하고 FF D9(EOI)로 끝난다.
 * - PNG: 시그니처로 시작하고 IEND 청크로 끝난다.
 * - WebP: RIFF/WEBP 마커와 RIFF 크기 필드가 실제 길이와 맞는다.
 * declaredMimeType이 있으면 실제 형식과 일치해야 한다.
 */
export function inspectPhotoStructure(
  bytes: Uint8Array,
  declaredMimeType?: string | null,
): PhotoStructureResult {
  if (bytes.length === 0) return fail(null, 'empty')
  if (bytes.length > VERIFY_PHOTO_MAX_BYTES) return fail(null, 'too_large')

  let type: PhotoStructureType | null = null
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    type = 'jpeg'
  } else if (
    bytes.length >= PNG_SIGNATURE.length &&
    PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)
  ) {
    type = 'png'
  } else if (ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP')) {
    type = 'webp'
  }
  if (!type) return fail(null, 'unknown_signature')

  if (
    declaredMimeType &&
    PHOTO_STRUCTURE_MIME[type] !== declaredMimeType.toLowerCase()
  ) {
    return fail(type, 'mime_mismatch')
  }

  if (type === 'jpeg') {
    const n = bytes.length
    if (n < 4 || bytes[n - 2] !== 0xff || bytes[n - 1] !== 0xd9) {
      return fail(type, 'jpeg_missing_eoi')
    }
  } else if (type === 'png') {
    const n = bytes.length
    if (
      n < PNG_SIGNATURE.length + PNG_IEND.length ||
      !PNG_IEND.every((byte, index) => bytes[n - PNG_IEND.length + index] === byte)
    ) {
      return fail(type, 'png_missing_iend')
    }
  } else {
    // RIFF 크기 필드(리틀엔디언)는 파일 길이 - 8이어야 한다.
    if (bytes.length < 12) return fail(type, 'webp_truncated')
    const riffSize =
      bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) | (bytes[7] << 24)
    if ((riffSize >>> 0) !== bytes.length - 8) {
      return fail(type, 'webp_riff_size_mismatch')
    }
  }

  return { ok: true, type, reason: null }
}

const GUIDE_PHOTO_PATH_PATTERN =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/

/**
 * 안내 사진 경로(owner/property/content/file.ext)인지 확인하고
 * 소유자 id를 돌려준다. 경로 규칙은 src/lib/guidePhoto.ts와 같다.
 */
export function guidePhotoPathOwner(path: string): string | null {
  const match = GUIDE_PHOTO_PATH_PATTERN.exec(path)
  return match ? match[1] : null
}

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

/** 경로 확장자가 선언하는 MIME 타입. 검사 시 실제 형식과 대조한다. */
export function guidePhotoPathMime(path: string): string | null {
  const extension = path.split('.').pop()?.toLowerCase() ?? ''
  return MIME_BY_EXTENSION[extension] ?? null
}
