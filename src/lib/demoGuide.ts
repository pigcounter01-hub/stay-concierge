import type { PublicGuide } from './api'
import { DEFAULT_CHECKOUT_ITEMS } from './checkout'
import type { ContentItem, Property } from './properties'
import { filterPublicContents } from './publicGuide'

export const DEMO_PROPERTIES_KEY = 'stay-concierge-demo-properties'
export const DEMO_CONTENTS_KEY = 'stay-concierge-demo-contents'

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
    return {
      property: {
        id: property.id,
        name: property.name,
        type: property.type,
        publicSlug: property.publicSlug,
        coverImageUrl: property.coverImageUrl,
        checkoutItems: property.checkoutItems?.length
          ? property.checkoutItems
          : [...DEFAULT_CHECKOUT_ITEMS],
        reviewUrl: property.reviewUrl ?? '',
      },
      contents: filterPublicContents(contents.filter((c) => c.propertyId === property.id)),
    }
  } catch {
    return null
  }
}
