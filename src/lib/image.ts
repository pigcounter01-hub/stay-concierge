import type { Locale } from './i18nCore'
import { imageFileMatchesMime } from './imageSniff'

export const MAX_IMAGE_DIMENSION = 1920
export const IMAGE_QUALITY = 0.82

export function scaledDimensions(
  width: number,
  height: number,
  max = MAX_IMAGE_DIMENSION,
): { width: number; height: number } {
  if (width <= max && height <= max) return { width, height }
  const ratio = max / Math.max(width, height)
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  }
}

export interface ReencodeImageOptions {
  maxDimension?: number
  quality?: number
  mimeType?: 'image/jpeg' | 'image/png' | 'image/webp'
  /** 투명 이미지를 JPEG로 바꿀 때 채울 배경색 */
  background?: string
}

const EXTENSION_BY_MIME = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
} as const

/**
 * 캔버스로 다시 그려 EXIF(위치정보 포함)를 제거한다.
 * 실패하면 예외를 던지므로, 원본 업로드를 막아야 하는 곳에서 쓴다.
 */
export async function reencodeImage(
  file: File,
  options: ReencodeImageOptions = {},
): Promise<File> {
  if (typeof document === 'undefined') throw new Error('이미지를 처리할 수 없는 환경입니다.')
  const mimeType = options.mimeType ?? 'image/jpeg'
  const bitmap = await createImageBitmap(file)
  try {
    const { width, height } = scaledDimensions(
      bitmap.width,
      bitmap.height,
      options.maxDimension ?? MAX_IMAGE_DIMENSION,
    )
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('이미지를 처리할 수 없습니다.')
    if (options.background) {
      ctx.fillStyle = options.background
      ctx.fillRect(0, 0, width, height)
    }
    ctx.drawImage(bitmap, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, mimeType, options.quality ?? IMAGE_QUALITY),
    )
    if (!blob) throw new Error('이미지를 다시 만들지 못했습니다.')
    const name =
      file.name.replace(/\.[^.]+$/, '') + '.' + EXTENSION_BY_MIME[mimeType]
    return new File([blob], name, { type: mimeType })
  } finally {
    bitmap.close()
  }
}

const COMPRESS_MESSAGES: Record<Locale, { type: string; unreadable: string }> = {
  ko: {
    type: '사진은 JPEG, PNG, WebP 파일만 올릴 수 있어요.',
    unreadable: '사진을 읽지 못했어요. 다른 JPEG, PNG, WebP 사진을 선택해 주세요.',
  },
  en: {
    type: 'Only JPEG, PNG, or WebP photo files can be uploaded.',
    unreadable: 'Could not read the photo. Choose a different JPEG, PNG, or WebP photo.',
  },
  ja: {
    type: '写真はJPEG、PNG、WebPファイルのみアップロードできます。',
    unreadable: '写真を読み取れませんでした。別のJPEG、PNG、WebP写真を選んでください。',
  },
  zh: {
    type: '照片只能上传 JPEG、PNG、WebP 文件。',
    unreadable: '无法读取照片。请选择其他 JPEG、PNG、WebP 照片。',
  },
}

const COMPRESSIBLE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

/**
 * 업로드 전 캔버스로 다시 그려 EXIF(위치정보 포함)를 제거하고 크기를 줄인다.
 * 요청·청소 사진용이다. 예전에는 디코딩에 실패하면 원본을 그대로 올려
 * 접수를 막지 않았지만, 위장 파일과 위치정보가 그대로 올라가는 문제가 있어
 * 이제는 매직바이트가 선언 타입과 다르거나 디코딩에 실패하면 예외를 던져
 * 그 파일만 업로드를 막는다. 호출자는 파일별 경고로 안내한다.
 */
export async function compressImage(
  file: File,
  locale: Locale = 'ko',
): Promise<File> {
  const m = COMPRESS_MESSAGES[locale]
  const type = file.type.toLowerCase()
  if (!COMPRESSIBLE_TYPES.includes(type)) throw new Error(m.type)
  if (!(await imageFileMatchesMime(file, type))) throw new Error(m.unreadable)
  try {
    return await reencodeImage(file)
  } catch {
    throw new Error(m.unreadable)
  }
}
