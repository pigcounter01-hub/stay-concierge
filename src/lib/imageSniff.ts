/**
 * 사진 파일 매직바이트 검사(순수 함수).
 *
 * 확장자·MIME 타입은 위장할 수 있으므로 실제 바이트 앞부분으로 형식을 판정한다.
 * 여기서 통과해도 디코딩까지 보장하지는 않는다. 안내 사진은 캔버스 재인코딩,
 * 요청·청소 사진은 compressImage의 디코딩이 다음 방어선이고,
 * 업로드된 안내 사진은 Edge Function(verify-photo)이 구조를 다시 검사한다.
 */
export type SniffedImageType = 'jpeg' | 'png' | 'webp'

export const SNIFFED_IMAGE_MIME: Record<SniffedImageType, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

/** 판정에 필요한 최소 바이트 수(WebP의 RIFF+WEBP 마커까지). */
export const IMAGE_SNIFF_BYTES = 16

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

function ascii(bytes: Uint8Array, start: number, text: string): boolean {
  if (bytes.length < start + text.length) return false
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[start + i] !== text.charCodeAt(i)) return false
  }
  return true
}

/** 바이트 앞부분만으로 JPEG/PNG/WebP 여부를 판정한다. 아니면 null. */
export function sniffImageType(bytes: Uint8Array): SniffedImageType | null {
  // JPEG: SOI(FF D8) + 다음 마커 시작(FF)
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg'
  }
  // PNG: 8바이트 시그니처
  if (
    bytes.length >= PNG_SIGNATURE.length &&
    PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)
  ) {
    return 'png'
  }
  // WebP: RIFF 컨테이너 + WEBP 폼 타입
  if (ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP')) {
    return 'webp'
  }
  return null
}

export function sniffedImageMime(bytes: Uint8Array): string | null {
  const type = sniffImageType(bytes)
  return type ? SNIFFED_IMAGE_MIME[type] : null
}

/** 선언한 MIME 타입과 실제 매직바이트가 일치하는지 본다. */
export function imageBytesMatchMime(bytes: Uint8Array, mimeType: string): boolean {
  return sniffedImageMime(bytes) === mimeType.toLowerCase()
}

/** 파일 앞부분만 읽어 형식을 판정한다. 전체를 메모리에 올리지 않는다. */
export async function sniffImageFile(file: Blob): Promise<SniffedImageType | null> {
  const head = new Uint8Array(await file.slice(0, IMAGE_SNIFF_BYTES).arrayBuffer())
  return sniffImageType(head)
}

/** 파일의 실제 형식이 선언한 MIME 타입과 일치하는지 확인한다. */
export async function imageFileMatchesMime(
  file: Blob,
  mimeType: string,
): Promise<boolean> {
  const type = await sniffImageFile(file)
  return type !== null && SNIFFED_IMAGE_MIME[type] === mimeType.toLowerCase()
}
