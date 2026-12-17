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

/**
 * 업로드 전 캔버스로 다시 그려 EXIF(위치정보 포함)를 제거하고 크기를 줄인다.
 * 결과가 원본보다 크면 원본을 쓰되, 그 경우 EXIF가 남을 수 있어 재인코딩본을 우선한다.
 * 디코딩에 실패하면 원본을 그대로 반환한다(서버 형식 검사가 최종 방어선).
 */
export async function compressImage(file: File): Promise<File> {
  if (typeof document === 'undefined' || !file.type.startsWith('image/')) return file
  try {
    const bitmap = await createImageBitmap(file)
    const { width, height } = scaledDimensions(bitmap.width, bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', IMAGE_QUALITY),
    )
    if (!blob) return file
    const name = file.name.replace(/\.[^.]+$/, '') + '.jpg'
    return new File([blob], name, { type: 'image/jpeg' })
  } catch {
    return file
  }
}
