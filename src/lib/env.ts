export type AppEnv = 'dev' | 'prod' | 'demo'

export function resolveAppEnv(
  configured: boolean,
  value: string | undefined,
): AppEnv {
  if (!configured) return 'demo'
  return value === 'prod' ? 'prod' : 'dev'
}

export const APP_ENV_LABELS: Record<AppEnv, string> = {
  dev: '개발 환경',
  prod: '운영 환경',
  demo: '로컬 데모',
}
