/**
 * 기능 플래그: 새 기능은 여기에 키를 추가하고 VITE_FEATURE_<KEY>=on/off 로 제어한다.
 * 기본값은 현재 출시 범위 기준이며, 플래그를 꺼도 기존 데이터는 삭제되지 않는다.
 */
export const FEATURE_DEFAULTS = {
  videoGuide: true,
  errorLogging: true,
  pwaInstall: true,
  operatorSuspension: true,
} as const

export type FeatureKey = keyof typeof FEATURE_DEFAULTS

export function isFeatureEnabled(
  key: FeatureKey,
  env: Record<string, string | undefined> = import.meta.env as Record<
    string,
    string | undefined
  >,
): boolean {
  const raw = env[`VITE_FEATURE_${key.replace(/[A-Z]/g, (c) => `_${c}`).toUpperCase()}`]
  if (raw === 'on' || raw === 'true') return true
  if (raw === 'off' || raw === 'false') return false
  return FEATURE_DEFAULTS[key]
}
