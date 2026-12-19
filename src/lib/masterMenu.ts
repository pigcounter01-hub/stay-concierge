import { MASTER_MENUS, type MasterMenu } from './masterDashboard'

export const MASTER_MENU_STORAGE_KEY = 'stay-concierge-master-menu'

export function parseMasterMenu(value: string | null | undefined): MasterMenu {
  return MASTER_MENUS.includes(value as MasterMenu)
    ? (value as MasterMenu)
    : 'summary'
}

export function masterMenuFromHistoryState(state: unknown): MasterMenu {
  if (state && typeof state === 'object' && 'masterMenu' in state) {
    return parseMasterMenu(
      String((state as { masterMenu?: unknown }).masterMenu ?? ''),
    )
  }
  return 'summary'
}
