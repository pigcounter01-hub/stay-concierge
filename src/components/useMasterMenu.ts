import { useCallback, useEffect, useRef, useState } from 'react'
import type { MasterMenu } from '../lib/masterDashboard'
import {
  MASTER_MENU_STORAGE_KEY,
  masterMenuFromHistoryState,
  parseMasterMenu,
} from '../lib/masterMenu'

/**
 * 관리자 메뉴 유지: 새로고침(sessionStorage)과 뒤로/앞으로(history state).
 * URL은 바꾸지 않아 /admin 주소와 인증 해시에 영향을 주지 않는다.
 */
export function useMasterMenu(): [MasterMenu, (next: MasterMenu) => void] {
  const [menu, setMenuState] = useState<MasterMenu>(() => {
    try {
      return parseMasterMenu(sessionStorage.getItem(MASTER_MENU_STORAGE_KEY))
    } catch {
      return 'summary'
    }
  })
  const fromHistory = useRef(false)
  const firstSync = useRef(true)

  const setMenu = useCallback((next: MasterMenu) => {
    setMenuState(next)
  }, [])

  useEffect(() => {
    try {
      sessionStorage.setItem(MASTER_MENU_STORAGE_KEY, menu)
    } catch {
      // 저장 못 해도 메뉴 이동 자체는 동작한다.
    }
    if (fromHistory.current) {
      fromHistory.current = false
      firstSync.current = false
      return
    }
    if (firstSync.current) {
      firstSync.current = false
      window.history.replaceState({ masterMenu: menu }, '')
      return
    }
    if (masterMenuFromHistoryState(window.history.state) !== menu) {
      window.history.pushState({ masterMenu: menu }, '')
    }
  }, [menu])

  useEffect(() => {
    function onPopState(event: PopStateEvent) {
      if (!event.state || !('masterMenu' in event.state)) return
      fromHistory.current = true
      setMenuState(masterMenuFromHistoryState(event.state))
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  return [menu, setMenu]
}
