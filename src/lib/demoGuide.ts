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
