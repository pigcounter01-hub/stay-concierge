/**
 * 게시판형 운영 화면·대표사진·부가서비스 샘플의 순수 규칙.
 * 화면과 서버 마이그레이션이 같은 상한을 쓰도록 한곳에 둔다.
 */

/** 숙소당 주변 장소 추천 최대 개수 (DB 트리거와 동일) */
export const MAX_LOCAL_PLACES = 20

/** 숙소 대표사진 최대 장수 (DB 제약·트리거와 동일) */
export const MAX_COVER_PHOTOS = 5

export function canAddLocalPlace(count: number, editing: boolean): boolean {
  return editing || count < MAX_LOCAL_PLACES
}

export interface CoverPhoto {
  url: string
  storagePath: string
}

/**
 * 대표사진 목록을 정규화한다.
 * - 새 배열 컬럼이 있으면 그 순서가 기준이고 첫 장이 대표다.
 * - 배열이 비어 있으면 기존 단일 cover 값을 첫 장으로 승격한다(하위 호환).
 * - 빈 URL은 버리고 최대 장수까지만 남긴다.
 */
export function normalizeCoverPhotos(input: {
  urls?: readonly string[] | null
  storagePaths?: readonly string[] | null
  fallbackUrl?: string
  fallbackStoragePath?: string
}): CoverPhoto[] {
  const urls = input.urls ?? []
  const paths = input.storagePaths ?? []
  const photos: CoverPhoto[] = []
  urls.forEach((url, index) => {
    const trimmed = url?.trim() ?? ''
    if (!trimmed || photos.length >= MAX_COVER_PHOTOS) return
    photos.push({ url: trimmed, storagePath: paths[index] ?? '' })
  })
  if (photos.length === 0 && input.fallbackUrl?.trim()) {
    photos.push({
      url: input.fallbackUrl.trim(),
      storagePath: input.fallbackStoragePath ?? '',
    })
  }
  return photos
}

export function coverPhotoArrays(photos: readonly CoverPhoto[]): {
  urls: string[]
  storagePaths: string[]
} {
  const kept = photos.filter((p) => p.url.trim()).slice(0, MAX_COVER_PHOTOS)
  return {
    urls: kept.map((p) => p.url),
    storagePaths: kept.map((p) => p.storagePath ?? ''),
  }
}

export interface SampleServiceItem {
  name: string
  description: string
  priceKrw: number
  paymentGuide: string
}

/**
 * 부가서비스 샘플. 실제 신청 대상이 아니며, 운영자가 눌러 등록 폼에
 * 채운 뒤 가격·조건을 고쳐 저장하는 출발점으로만 쓴다.
 * 가격은 예시일 뿐이라 화면에 '샘플' 표시를 함께 둔다.
 */
export const SAMPLE_SERVICE_ITEMS: SampleServiceItem[] = [
  {
    name: '이른 체크인',
    description: '체크인 시간보다 일찍 입실할 수 있어요. 숙소 준비 상태에 따라 가능 여부가 달라집니다.',
    priceKrw: 10000,
    paymentGuide: '승인 후 결제 방법을 안내해 드려요.',
  },
  {
    name: '늦은 체크아웃',
    description: '체크아웃 시간을 늦출 수 있어요. 다음 예약 일정에 따라 가능 여부가 달라집니다.',
    priceKrw: 10000,
    paymentGuide: '승인 후 결제 방법을 안내해 드려요.',
  },
  {
    name: '추가 침구',
    description: '이불·베개 세트를 추가로 준비해 드려요.',
    priceKrw: 5000,
    paymentGuide: '승인 후 결제 방법을 안내해 드려요.',
  },
  {
    name: '중간 청소',
    description: '머무시는 동안 한 번 청소와 수건 교체를 해 드려요.',
    priceKrw: 30000,
    paymentGuide: '승인 후 결제 방법을 안내해 드려요.',
  },
  {
    name: '짐 보관',
    description: '체크인 전이나 체크아웃 뒤에 짐을 맡길 수 있어요.',
    priceKrw: 0,
    paymentGuide: '',
  },
]

/** 게시판 행 요약: 본문 첫 줄을 짧게 자른다. */
export function boardSummary(text: string, maxLength = 60): string {
  const firstLine = text.trim().split('\n')[0]?.trim() ?? ''
  if (firstLine.length <= maxLength) return firstLine
  return `${firstLine.slice(0, maxLength)}…`
}
