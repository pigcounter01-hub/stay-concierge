const lastRun = new Map<string, number>()

/** 클라이언트 쿨다운. 서버 제한을 대체하지 않고 중복 클릭·재발송 남용만 줄인다. */
export function cooldownRemainingMs(
  key: string,
  cooldownMs: number,
  now = Date.now(),
): number {
  const last = lastRun.get(key)
  if (last === undefined) return 0
  return Math.max(0, cooldownMs - (now - last))
}

export function markCooldown(key: string, now = Date.now()): void {
  lastRun.set(key, now)
}

export function checkAndMarkCooldown(
  key: string,
  cooldownMs: number,
  now = Date.now(),
): number {
  const remaining = cooldownRemainingMs(key, cooldownMs, now)
  if (remaining === 0) markCooldown(key, now)
  return remaining
}
