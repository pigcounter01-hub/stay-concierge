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

/**
 * 업로드 전 캔버스로 다시 그려 EXIF(위치정보 포함)를 제거하고 크기를 줄인다.
 * 요청 사진처럼 실패 시에도 접수를 막지 않는 흐름용이라,
 * 디코딩에 실패하면 원본을 그대로 반환한다(서버 형식 검사가 최종 방어선).
 * 공개 안내 사진은 원본 대체를 허용하지 않는 prepareGuidePhoto를 쓴다.
 */
export async function compressImage(file: File): Promise<File> {
  if (typeof document === 'undefined' || !file.type.startsWith('image/')) return file
  try {
    return await reencodeImage(file)
  } catch {
    return file
  }
}
