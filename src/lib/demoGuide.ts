import {
  EMPTY_PROPERTY_ACCESS,
  EMPTY_WIFI,
  type PropertyAccess,
  type PublicGuide,
} from './api'
import { DEFAULT_CHECKOUT_ITEMS } from './checkout'
import type { ContentItem, Property } from './properties'
import { filterPublicContents } from './publicGuide'
import { normalizeCoverPhotos } from './boardFeatures'
import {
  EMPTY_PUBLIC_BASICS,
  normalizePropertyBasics,
  publicPropertyBasics,
} from './propertyBasics'

export const DEMO_PROPERTIES_KEY = 'stay-concierge-demo-properties'
export const DEMO_CONTENTS_KEY = 'stay-concierge-demo-contents'
/** 데모 모드 숙소별 와이파이·출입 정보 (propertyId → PropertyAccess) */
export const DEMO_ACCESS_KEY = 'stay-concierge-demo-access'

export function loadDemoAccess(propertyId: string): PropertyAccess {
  try {
    const all = JSON.parse(localStorage.getItem(DEMO_ACCESS_KEY) ?? '{}') as Record<
      string,
      Partial<PropertyAccess>
    >
    return { ...EMPTY_PROPERTY_ACCESS, ...(all[propertyId] ?? {}) }
  } catch {
    return { ...EMPTY_PROPERTY_ACCESS }
  }
}

export function saveDemoAccess(propertyId: string, access: PropertyAccess): void {
  try {
    const all = JSON.parse(localStorage.getItem(DEMO_ACCESS_KEY) ?? '{}') as Record<
      string,
      PropertyAccess
    >
    all[propertyId] = access
    localStorage.setItem(DEMO_ACCESS_KEY, JSON.stringify(all))
  } catch {
    // 데모 저장 실패는 무시한다. 화면은 계속 동작해야 한다.
  }
}

/** 데모 모드(환경변수 없음)에서 브라우저에 저장된 숙소로 공개 안내를 만든다. */
export function loadDemoGuide(slug: string): PublicGuide | null {
  try {
    const properties = JSON.parse(
      localStorage.getItem(DEMO_PROPERTIES_KEY) ?? '[]',
    ) as Property[]
    const contents = JSON.parse(localStorage.getItem(DEMO_CONTENTS_KEY) ?? '[]') as ContentItem[]
    const property = properties.find(
      (p) => p.publicSlug === slug && p.published && p.isActive,
    )
    if (!property) return null
    const access = loadDemoAccess(property.id)
    return {
      property: {
        id: property.id,
        name: property.name,
        type: property.type,
        publicSlug: property.publicSlug,
        coverImageUrl: property.coverImageUrl,
        coverImageUrls: normalizeCoverPhotos({
          urls: property.coverImageUrls,
          fallbackUrl: property.coverImageUrl,
        }).map((photo) => photo.url),
        checkoutItems: property.checkoutItems?.length
          ? property.checkoutItems
          : [...DEFAULT_CHECKOUT_ITEMS],
        reviewUrl: property.reviewUrl ?? '',
        basics: publicPropertyBasics(normalizePropertyBasics(property.basics)),
      },
      contents: filterPublicContents(contents.filter((c) => c.propertyId === property.id)),
      // 데모에서도 출입 안내·도어 코드는 공개 안내에 넣지 않는다.
      wifi: access.ssid
        ? { ssid: access.ssid, password: access.password, security: access.security }
        : { ...EMPTY_WIFI },
      localPlaces: [],
      serviceItems: [],
      translations: [],
    }
  } catch {
    return null
  }
}

/** 샘플 숙소 slug. 실제 숙소 slug와 겹치지 않게 예약어로 쓴다. */
export const SAMPLE_SLUG = 'sample'

function sampleContent(
  id: string,
  category: string,
  title: string,
  body: string,
  sortOrder: number,
): ContentItem {
  return {
    id,
    propertyId: 'sample-property',
    category,
    title,
    body,
    productName: '',
    linkUrl: '',
    imageUrl: '',
    visibility: 'public',
    sortOrder,
    reviewedAt: '2026-01-01T00:00:00Z',
  }
}

/**
 * 로그인 없이 둘러보는 샘플 숙소 안내.
 * 실제 데이터가 아니며 요청·퇴실·신청은 화면에서 막는다.
 */
export function loadSampleGuide(): PublicGuide {
  return {
    property: {
      id: 'sample-property',
      name: '샘플 숙소 (신촌 원룸)',
      type: '원룸',
      publicSlug: SAMPLE_SLUG,
      coverImageUrl: '',
      coverImageUrls: [],
      checkoutItems: [...DEFAULT_CHECKOUT_ITEMS],
      reviewUrl: '',
      basics: {
        ...EMPTY_PUBLIC_BASICS,
        operatorName: '샘플 운영자',
        address: '서울특별시 마포구 연남동',
        operatorPhone: '010-0000-0000',
        checkInTime: '15:00',
        checkOutTime: '11:00',
        maxGuests: 2,
      },
    },
    contents: [
      sampleContent('sample-wifi', '와이파이', '와이파이 연결하기', '아래 와이파이 카드의 QR을 카메라로 찍으면 바로 연결돼요. 비밀번호는 카드에서 복사할 수 있습니다.', 1),
      sampleContent('sample-heating', '냉난방', '보일러·난방 사용법', '현관 옆 조절기에서 실내 온도를 설정하세요. 외출할 때는 외출 모드로 두면 동파를 막을 수 있어요.', 2),
      sampleContent('sample-hotwater', '온수', '온수 안 나올 때', '보일러 온수 온도를 45도 이상으로 올리고 1분쯤 기다려 보세요. 그래도 안 나오면 도움 요청으로 알려 주세요.', 3),
      sampleContent('sample-laundry', '세탁', '세탁기 사용법', '세제는 세탁기 옆 바구니에 있어요. 밤 10시 이후에는 층간소음 때문에 세탁을 피해 주세요.', 4),
      sampleContent('sample-recycling', '분리수거', '분리수거·음식물 쓰레기', '일반 쓰레기는 종량제 봉투에, 음식물은 건물 뒤 음식물 수거함에 버려 주세요. 재활용은 종류별로 나눠 주세요.', 5),
      sampleContent('sample-checkout', '퇴실', '퇴실할 때', '개인 물품을 챙기고, 창문과 가스 밸브를 잠근 뒤, 아래 퇴실 체크·신고로 알려 주세요.', 6),
    ],
    wifi: { ssid: 'SampleStay_5G', password: 'sample1234', security: 'WPA' },
    localPlaces: [
      {
        id: 'sample-place-1', propertyId: 'sample-property', category: '편의점',
        name: '샘플 편의점', description: '24시간 운영, 건물에서 나가 오른쪽으로 가면 보여요.',
        distanceText: '도보 2분', walkMinutes: 2, mapQuery: '신촌 편의점', sortOrder: 1, isVisible: true,
      },
      {
        id: 'sample-place-2', propertyId: 'sample-property', category: '지하철',
        name: '샘플역 2번 출구', description: '2호선, 홍대·합정 방향은 반대쪽 승강장입니다.',
        distanceText: '도보 5분', walkMinutes: 5, mapQuery: '신촌역', sortOrder: 2, isVisible: true,
      },
      {
        id: 'sample-place-3', propertyId: 'sample-property', category: '맛집',
        name: '샘플 국밥집', description: '혼밥하기 좋은 국밥집. 점심시간에는 줄이 길어요.',
        distanceText: '도보 4분', walkMinutes: 4, mapQuery: '신촌 국밥', sortOrder: 3, isVisible: true,
      },
    ],
    serviceItems: [
      {
        id: 'sample-service-1', propertyId: 'sample-property', name: '얼리 체크인',
        description: '오후 1시부터 입실할 수 있어요. 전날까지 신청해 주세요.',
        priceKrw: 10000, paymentGuide: '운영자 승인 후 안내드립니다.', sortOrder: 1, isActive: true,
      },
      {
        id: 'sample-service-2', propertyId: 'sample-property', name: '추가 침구',
        description: '이불·베개 1세트를 추가로 준비해 드려요.',
        priceKrw: 5000, paymentGuide: '운영자 승인 후 안내드립니다.', sortOrder: 2, isActive: true,
      },
    ],
    translations: [],
  }
}
