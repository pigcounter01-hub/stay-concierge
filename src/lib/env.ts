export type AppEnv = 'dev' | 'prod' | 'demo'

export function resolveAppEnv(
  configured: boolean,
  value: string | undefined,
): AppEnv {
  if (!configured) return 'demo'
  return value === 'prod' ? 'prod' : 'dev'
}

import type { MessageKey } from './i18nCore'

export const APP_ENV_LABEL_KEYS: Record<AppEnv, MessageKey> = {
  dev: 'envDev',
  prod: 'envProd',
  demo: 'envDemo',
}
