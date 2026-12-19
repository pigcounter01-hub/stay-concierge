/**
 * 새 알림(섹션 강조) 판정.
 *
 * 섹션마다 "여기까지 확인함" 시각(lastSeenAt)을 사용자별로 localStorage에 둔다.
 * - 처음 보는 섹션은 현재 항목까지를 기준점으로 삼아 전부 새 알림으로 칠하지 않는다.
 * - 기준점보다 늦게 생긴 항목이 새 알림이다.
 * - 섹션을 열어 확인하면 기준점을 최신으로 옮겨 원래색으로 돌아간다.
 */

export interface AlertItem {
  createdAt: string
}

export type SeenState = Record<string, string>

export function seenStorageKey(scope: string): string {
  return `stay-concierge-seen:${scope}`
}

export function parseSeenState(raw: string | null): SeenState {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: SeenState = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) out[key] = value
    }
    return out
  } catch {
    return {}
  }
}

export function loadSeenState(scope: string): SeenState {
  try {
    return parseSeenState(localStorage.getItem(seenStorageKey(scope)))
  } catch {
    return {}
  }
}

/** 두 확인 상태를 섹션별로 더 늦은 시각만 남겨 합친다(읽음이 되돌아가지 않게). */
export function mergeSeenStates(a: SeenState, b: SeenState): SeenState {
  const out: SeenState = { ...a }
  for (const [key, value] of Object.entries(b)) {
    if (!out[key] || Date.parse(value) > Date.parse(out[key])) out[key] = value
  }
  return out
}

export function saveSeenState(scope: string, seen: SeenState): void {
  try {
    // 다른 탭이 먼저 확인한 기록을 오래된 상태로 덮지 않는다.
    const merged = mergeSeenStates(loadSeenState(scope), seen)
    localStorage.setItem(seenStorageKey(scope), JSON.stringify(merged))
  } catch {
    // 저장 못 해도 화면 강조 자체는 동작한다.
  }
}

function latestAt(items: AlertItem[]): string | null {
  let latest: string | null = null
  for (const item of items) {
    if (!item.createdAt || Number.isNaN(Date.parse(item.createdAt))) continue
    if (!latest || Date.parse(item.createdAt) > Date.parse(latest)) latest = item.createdAt
  }
  return latest
}

/**
 * 섹션별 새 항목 수를 센다.
 * 아직 기준점이 없는 섹션은 baseline에 현재 최신 시각(없으면 now)을 넣어
 * 호출자가 저장하게 하고, 그 섹션은 새 알림 0으로 본다.
 */
export function computeNewCounts<S extends string>(
  itemsBySection: Partial<Record<S, AlertItem[]>>,
  seen: SeenState,
  nowIso: string,
): { counts: Partial<Record<S, number>>; baseline: SeenState } {
  const counts: Partial<Record<S, number>> = {}
  const baseline: SeenState = {}
  for (const [section, items] of Object.entries(itemsBySection) as Array<
    [S, AlertItem[] | undefined]
  >) {
    if (!items) continue
    const seenAt = seen[section]
    if (!seenAt) {
      baseline[section] = latestAt(items) ?? nowIso
      counts[section] = 0
      continue
    }
    const seenMs = Date.parse(seenAt)
    counts[section] = items.filter(
      (item) => item.createdAt && Date.parse(item.createdAt) > seenMs,
    ).length
  }
  return { counts, baseline }
}

/** 섹션을 확인한 것으로 표시할 기준점. 항목이 없으면 지금 시각. */
export function markSectionSeen(
  seen: SeenState,
  section: string,
  items: AlertItem[],
  nowIso: string,
): SeenState {
  const latest = latestAt(items)
  let next =
    latest && Date.parse(latest) > Date.parse(nowIso) ? latest : nowIso
  // 이미 확인한 기준점보다 뒤로 물러나지 않는다(항목 삭제·시계 차이에도 읽음 유지).
  if (seen[section] && Date.parse(seen[section]) > Date.parse(next)) {
    next = seen[section]
  }
  if (seen[section] === next) return seen
  return { ...seen, [section]: next }
}

/** 이전보다 새 항목이 늘어난 섹션 목록(알람 토스트 대상). */
export function increasedSections<S extends string>(
  prev: Partial<Record<S, number>>,
  next: Partial<Record<S, number>>,
): S[] {
  return (Object.keys(next) as S[]).filter(
    (section) => (next[section] ?? 0) > (prev[section] ?? 0),
  )
}
