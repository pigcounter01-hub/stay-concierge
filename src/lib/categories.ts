import type { MessageKey } from './i18nCore'

/**
 * 저장값(한국어 카테고리)은 그대로 두고 표시 라벨만 번역한다.
 * 운영자·게스트·장소 화면이 같은 매핑을 쓴다. 매핑에 없는
 * 운영자 자유 입력 카테고리는 원문 그대로 보여준다.
 */
export const GUIDE_CATEGORY_LABEL_KEYS: Record<string, MessageKey> = {
  와이파이: 'catWifi',
  냉난방: 'catClimate',
  온수: 'catHotWater',
  세탁: 'catLaundry',
  주방: 'catKitchen',
  분리수거: 'catRecycling',
  주차: 'catParking',
  택배: 'catParcel',
  '생활 규칙': 'catRules',
  '긴급 연락': 'catEmergency',
  '퇴실 안내': 'catCheckoutGuide',
  퇴실: 'catCheckoutGuide',
  가전: 'catAppliance',
  기타: 'catOther',
}

export const PLACE_CATEGORY_LABEL_KEYS: Record<string, MessageKey> = {
  맛집: 'opxPlaceCategories맛집',
  카페: 'opxPlaceCategories카페',
  편의점: 'opxPlaceCategories편의점',
  마트: 'opxPlaceCategories마트',
  약국: 'opxPlaceCategories약국',
  병원: 'opxPlaceCategories병원',
  지하철: 'opxPlaceCategories지하철',
  버스: 'opxPlaceCategories버스',
  관광: 'opxPlaceCategories관광',
  기타: 'opxPlaceCategories기타',
}

export function guideCategoryLabel(
  category: string,
  t: (key: MessageKey) => string,
): string {
  const key = GUIDE_CATEGORY_LABEL_KEYS[category]
  return key ? t(key) : category
}

export function placeCategoryLabel(
  category: string,
  t: (key: MessageKey) => string,
): string {
  const key = PLACE_CATEGORY_LABEL_KEYS[category]
  return key ? t(key) : category
}
