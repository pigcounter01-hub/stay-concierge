/** 목록 조회 상한. 상한만큼 받았으면 더 있을 수 있음을 화면에 알린다. */
export const LIST_LIMIT = 200
export const CHECKOUT_LIST_LIMIT = 100
export const CLEANING_LIST_LIMIT = 500

export function mayBeTruncated(count: number, limit: number = LIST_LIMIT): boolean {
  return count >= limit
}
