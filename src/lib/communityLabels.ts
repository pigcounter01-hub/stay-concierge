import type { MessageKey } from './i18nCore'

/** 커뮤니티 분류·상태 표시 라벨 키. 운영자 화면과 관리자 화면이 함께 쓴다. */

export const HELP_CATEGORY_KEYS: Record<string, MessageKey> = {
  doorlock: 'cmuHelpCatDoorlock',
  hvac: 'cmuHelpCatHvac',
  plumbing: 'cmuHelpCatPlumbing',
  electric: 'cmuHelpCatElectric',
  cleaning_cover: 'cmuHelpCatCleaningCover',
  key_delivery: 'cmuHelpCatKeyDelivery',
  guest_care: 'cmuHelpCatGuestCare',
  other: 'cmuHelpCatOther',
}
export const MARKET_KIND_KEYS: Record<string, MessageKey> = {
  sale: 'cmuKindSale',
  exchange: 'cmuKindExchange',
  free: 'cmuKindFree',
}
export const MARKET_CATEGORY_KEYS: Record<string, MessageKey> = {
  bedding: 'cmuMarketCatBedding',
  appliance: 'cmuMarketCatAppliance',
  furniture: 'cmuMarketCatFurniture',
  supplies: 'cmuMarketCatSupplies',
  cleaning_supplies: 'cmuMarketCatCleaningSupplies',
  interior: 'cmuMarketCatInterior',
  other: 'cmuMarketCatOther',
}
export const MARKET_CONDITION_KEYS: Record<string, MessageKey> = {
  new: 'cmuCondNew',
  like_new: 'cmuCondLikeNew',
  used: 'cmuCondUsed',
}
export const HELP_STATUS_KEYS: Record<string, MessageKey> = {
  open: 'cmuHelpStatusOpen',
  matched: 'cmuHelpStatusMatched',
  completed: 'cmuHelpStatusCompleted',
  cancelled: 'cmuHelpStatusCancelled',
  expired: 'cmuHelpStatusExpired',
}
export const MARKET_STATUS_KEYS: Record<string, MessageKey> = {
  open: 'cmuMarketStatusOpen',
  reserved: 'cmuMarketStatusReserved',
  completed: 'cmuMarketStatusCompleted',
  cancelled: 'cmuMarketStatusCancelled',
}
