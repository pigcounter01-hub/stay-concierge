import type { Locale } from './i18nCore'
import { DEFAULT_CHECKOUT_ITEMS } from './checkout'
import { normalizeCoverPhotos } from './boardFeatures'
import {
  normalizePropertyBasics,
  type PropertyBasics,
} from './propertyBasics'

export type { PropertyBasics } from './propertyBasics'

export type PropertyType = '원룸' | '오피스텔' | '투룸' | '레지던스'

export interface Property {
  id: string
  ownerId: string
  name: string
  type: PropertyType
  publicSlug: string
  contactGuide: string
  coverImageUrl: string
  /**
   * 직접 업로드한 대표사진의 Storage 경로(선택).
   * 외부 URL 대표사진은 비어 있고, 교체·삭제 정리 대상은 이 경로가 있는 파일만이다.
   */
  coverImageStoragePath?: string
  /** 대표사진 최대 5장. 첫 장이 대표이며 coverImageUrl과 동기화한다. */
  coverImageUrls?: string[]
  /** coverImageUrls와 같은 순서의 업로드 경로(외부 URL 사진은 빈 값) */
  coverImageStoragePaths?: string[]
  published: boolean
  isActive: boolean
  createdAt: string
  /** 숙소별 퇴실 체크 항목 (운영자 편집 가능) */
  checkoutItems: string[]
  /** 외부 플랫폼 후기 링크 (선택). 점수와 무관하게 동일하게 안내한다. */
  reviewUrl: string
  /** 운영자 이름·주소·연락처 등 기본 정보 (기존 숙소는 빈 값) */
  basics?: PropertyBasics
  /** 소속 지점 id. 비어 있으면 기본 지점으로 자동 배정된다. */
  branchId?: string | null
  guideVisibility?: 'public' | 'private'
  shareCode?: string
  qrVersion?: number
}

export interface ContentItem {
  id: string
  propertyId: string
  category: string
  title: string
  body: string
  productName: string
  linkUrl: string
  imageUrl: string
  /**
   * 직접 업로드한 안내 사진의 Storage 경로(선택).
   * 외부 URL 사진은 비어 있고, 교체·삭제 정리 대상은 이 경로가 있는 파일만이다.
   */
  imageStoragePath?: string
  /** 안내 동영상 URL(선택). 직접 업로드 파일이면 공개 주소가 들어간다. */
  videoUrl?: string
  /**
   * 직접 업로드한 안내 동영상의 Storage 경로(선택).
   * 외부 URL 동영상은 비어 있고, 교체·삭제 정리 대상은 이 경로가 있는 파일만이다.
   */
  videoStoragePath?: string
  visibility: 'public' | 'private'
  sortOrder: number
  reviewedAt: string | null
  /** 서버 생성·수정 시각. 검수 방치(3일+) 판정에 쓴다. 데모·복제본은 없을 수 있다. */
  createdAt?: string | null
  updatedAt?: string | null
}

/** 운영자 본인 데이터만 접근 가능 (서버 RLS와 같은 규칙을 클라이언트에서도 검증) */
export function canAccessProperty(userId: string, property: Property): boolean {
  return property.ownerId === userId
}

export function visibleProperties(userId: string, properties: Property[]): Property[] {
  return properties.filter((p) => canAccessProperty(userId, p))
}

export function slugify(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return base || 'property'
}

export function uniqueSlug(name: string, existing: string[]): string {
  const base = slugify(name)
  if (!existing.includes(base)) return base
  let n = 2
  while (existing.includes(`${base}-${n}`)) n += 1
  return `${base}-${n}`
}

const PROPERTY_MESSAGES: Record<Locale, { nameRequired: string; nameTooLong: string }> = {
  ko: { nameRequired: '숙소명을 입력해 주세요.', nameTooLong: '숙소명은 60자 이내로 입력해 주세요.' },
  en: { nameRequired: 'Please enter a property name.', nameTooLong: 'Property name must be 60 characters or fewer.' },
  ja: { nameRequired: '宿名を入力してください。', nameTooLong: '宿名は60文字以内で入力してください。' },
  zh: { nameRequired: '请输入房源名称。', nameTooLong: '房源名称请控制在60个字符以内。' },
}

export function validateProperty(
  input: { name: string },
  locale: Locale = 'ko',
): string | null {
  const m = PROPERTY_MESSAGES[locale]
  if (!input.name.trim()) return m.nameRequired
  if (input.name.trim().length > 60) return m.nameTooLong
  return null
}

/**
 * 숙소 복제: 콘텐츠만 복사한다.
 * 요청·후기·토큰·구독 상태는 복제 대상이 아니며, 새 숙소는 비공개·미발행으로 시작한다.
 */
export function duplicateProperty(
  source: Property,
  contents: ContentItem[],
  existingSlugs: string[],
  newId: () => string,
  now: string,
): { property: Property; contents: ContentItem[] } {
  // 업로드 사진은 원본 숙소 전용이라 복제본에 그대로 넘기지 않는다.
  // 외부 URL 사진만 남기고, 실제 복제에서는 업로드 파일을 새 숙소
  // cover 경로로 복사한 뒤 목록을 다시 채운다.
  const keptPhotos = normalizeCoverPhotos({
    urls: source.coverImageUrls,
    storagePaths: source.coverImageStoragePaths,
    fallbackUrl: source.coverImageUrl,
    fallbackStoragePath: source.coverImageStoragePath,
  }).filter((photo) => !photo.storagePath)
  const property: Property = {
    id: newId(),
    ownerId: source.ownerId,
    name: `${source.name} 복사본`,
    type: source.type,
    publicSlug: uniqueSlug(`${source.name} 복사본`, existingSlugs),
    contactGuide: source.contactGuide,
    coverImageUrl: keptPhotos[0]?.url ?? '',
    coverImageStoragePath: '',
    coverImageUrls: keptPhotos.map((photo) => photo.url),
    coverImageStoragePaths: keptPhotos.map(() => ''),
    published: false,
    isActive: true,
    createdAt: now,
    // 퇴실 체크 항목과 후기 링크는 안내 콘텐츠처럼 복제한다.
    // 퇴실 신고·만족도 응답 자체는 복제하지 않는다.
    checkoutItems: [...(source.checkoutItems ?? DEFAULT_CHECKOUT_ITEMS)],
    reviewUrl: source.reviewUrl ?? '',
    // 기본 정보는 복사하되 공개 선택은 복제본에서 다시 켜게 한다.
    // 복제본은 원본과 같은 지점에 둔다.
    branchId: source.branchId ?? null,
    basics: {
      ...normalizePropertyBasics(source.basics),
      showAddressPublic: false,
      showContactPublic: false,
    },
  }
  const copied = contents
    .filter((c) => c.propertyId === source.id)
    .map((c) => ({
      ...c,
      id: newId(),
      propertyId: property.id,
      // 업로드 파일 경로는 원본 안내 전용이라 복제본에 그대로 넘기지 않는다.
      // 실제 복제에서는 파일을 새 경로로 복사한 뒤 이 값을 채운다.
      imageStoragePath: '',
      videoStoragePath: '',
      // 복제본은 다시 검수해야 공개된다.
      visibility: 'private' as const,
      reviewedAt: null,
      // 검수 방치 판정은 복제 시점부터 다시 센다.
      createdAt: now,
      updatedAt: now,
    }))
  return { property, contents: copied }
}
