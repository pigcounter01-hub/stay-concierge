import { useEffect, useMemo, useRef, useState } from 'react'
import {
  computeNewCounts,
  increasedSections,
  loadSeenState,
  markSectionSeen,
  saveSeenState,
  type AlertItem,
  type SeenState,
} from '../lib/newAlerts'

export interface NewAlertEvent<S extends string> {
  section: S
  count: number
  /** 같은 섹션 알람이 반복돼도 토스트가 다시 뜨게 하는 식별자 */
  key: number
}

/**
 * 섹션별 새 항목 강조 상태.
 * - scope(사용자)별로 확인 기준점을 localStorage에 유지한다.
 * - 지금 보고 있는 섹션은 확인한 것으로 보고 원래색으로 되돌린다.
 * - 다른 섹션 새 항목이 늘면 alert 이벤트를 내보낸다(토스트/브라우저 알림용).
 */
export function useNewAlerts<S extends string>({
  scope,
  itemsBySection,
  activeSection,
  enabled,
}: {
  scope: string
  itemsBySection: Partial<Record<S, AlertItem[]>>
  activeSection: S
  enabled: boolean
}): {
  newCounts: Partial<Record<S, number>>
  alert: NewAlertEvent<S> | null
  dismissAlert: () => void
} {
  const [seen, setSeen] = useState<SeenState>({})
  const [loadedScope, setLoadedScope] = useState('')
  const [alert, setAlert] = useState<NewAlertEvent<S> | null>(null)
  const prevCountsRef = useRef<Partial<Record<S, number>> | null>(null)
  const alertKeyRef = useRef(0)

  useEffect(() => {
    if (!enabled || !scope) return
    setSeen(loadSeenState(scope))
    setLoadedScope(scope)
    prevCountsRef.current = null
  }, [scope, enabled])

  const ready = enabled && loadedScope === scope && Boolean(scope)

  const { counts, baseline } = useMemo(
    () =>
      ready
        ? computeNewCounts(itemsBySection, seen, new Date().toISOString())
        : { counts: {} as Partial<Record<S, number>>, baseline: {} },
    [ready, itemsBySection, seen],
  )

  // 처음 보는 섹션 기준점 저장 + 보고 있는 섹션 확인 처리.
  useEffect(() => {
    if (!ready) return
    let next = seen
    if (Object.keys(baseline).length > 0) next = { ...next, ...baseline }
    const activeItems = itemsBySection[activeSection]
    if (activeItems && (counts[activeSection] ?? 0) > 0) {
      next = markSectionSeen(next, activeSection, activeItems, new Date().toISOString())
    }
    if (next !== seen) {
      setSeen(next)
      saveSeenState(scope, next)
    }
  }, [ready, baseline, counts, itemsBySection, activeSection, seen, scope])

  // 새 항목이 늘어난 섹션이 있으면 알람 이벤트를 낸다.
  useEffect(() => {
    if (!ready) return
    const prev = prevCountsRef.current
    prevCountsRef.current = counts
    if (!prev) {
      // 첫 계산: 자리 비운 사이 생긴 새 항목도 한 번은 알린다.
      const fresh = increasedSections({}, counts).filter((s) => s !== activeSection)
      if (fresh.length > 0) {
        const section = fresh[0]
        alertKeyRef.current += 1
        setAlert({ section, count: counts[section] ?? 0, key: alertKeyRef.current })
      }
      return
    }
    const increased = increasedSections(prev, counts).filter((s) => s !== activeSection)
    if (increased.length > 0) {
      const section = increased[0]
      alertKeyRef.current += 1
      setAlert({ section, count: counts[section] ?? 0, key: alertKeyRef.current })
    }
  }, [ready, counts, activeSection])

  return {
    newCounts: counts,
    alert,
    dismissAlert: () => setAlert(null),
  }
}

/** 브라우저 알림: 권한이 이미 허용된 경우에만 보낸다(요청은 버튼 클릭에서만). */
export function notifyBrowser(title: string, body: string): void {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return
    new Notification(title, { body })
  } catch {
    // 알림 실패가 화면 동작을 막지 않는다.
  }
}
