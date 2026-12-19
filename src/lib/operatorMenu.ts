/**
 * 운영자 메뉴 상태 판정.
 * 어떤 메뉴·상태에서도 빈 페이지가 되지 않도록, 메뉴 본문 대신
 * 무엇을 보여줄지(안내/로딩/오류/본문)를 한곳에서 정한다.
 */

export type OperatorMenu =
  | 'summary'
  | 'properties'
  | 'requests'
  | 'community'
  | 'checkout'
  | 'cleaning'
  | 'extras'
  | 'settings'

export const OPERATOR_MENUS: OperatorMenu[] = [
  'summary',
  'properties',
  'requests',
  'community',
  'checkout',
  'cleaning',
  'extras',
  'settings',
]

/** 등록한 숙소가 있어야 본문을 보여줄 수 있는 메뉴 */
export const PROPERTY_REQUIRED_MENUS: readonly OperatorMenu[] = [
  'requests',
  'checkout',
  'cleaning',
  'extras',
]

export function menuNeedsProperty(menu: OperatorMenu): boolean {
  return PROPERTY_REQUIRED_MENUS.includes(menu)
}

export type OperatorMenuView = 'content' | 'no-property' | 'loading' | 'load-error'

/**
 * 메뉴 본문 대신 보여줄 화면을 정한다.
 * - 숙소 불필요 메뉴(요약·내 숙소·설정)는 항상 본문
 * - 숙소가 1개 이상이면 본문 (새로고침 실패는 배너로 따로 알린다)
 * - 숙소 0개: 불러오는 중이면 로딩, 실패했으면 오류+재시도,
 *   아니면 '숙소 먼저 등록' 안내
 */
export function operatorMenuView({
  menu,
  propertyCount,
  loading,
  loadError,
}: {
  menu: OperatorMenu
  propertyCount: number
  loading: boolean
  loadError: boolean
}): OperatorMenuView {
  if (!menuNeedsProperty(menu)) return 'content'
  if (propertyCount > 0) return 'content'
  if (loadError) return 'load-error'
  if (loading) return 'loading'
  return 'no-property'
}

/** 요약이 아닌 모든 하위 메뉴에 '요약으로 돌아가기'를 보여준다. */
export function showsBackToSummary(menu: OperatorMenu): boolean {
  return menu !== 'summary'
}

export const OPERATOR_MENU_STORAGE_KEY = 'stay-concierge-operator-menu'

/** 새로고침 후에도 보던 메뉴를 유지한다. 모르는 값은 요약으로. */
export function parseOperatorMenu(value: string | null | undefined): OperatorMenu {
  return OPERATOR_MENUS.includes(value as OperatorMenu)
    ? (value as OperatorMenu)
    : 'summary'
}

/** 브라우저 뒤로/앞으로(popstate) 상태에 담긴 메뉴를 꺼낸다. */
export function menuFromHistoryState(state: unknown): OperatorMenu {
  if (state && typeof state === 'object' && 'opMenu' in state) {
    return parseOperatorMenu(String((state as { opMenu?: unknown }).opMenu ?? ''))
  }
  return 'summary'
}
