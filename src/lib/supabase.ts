import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { resolveAppEnv, type AppEnv } from './env'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** 환경변수가 없으면 null. 이때 앱은 로컬 데모 모드로 동작한다. */
export const supabase: SupabaseClient | null =
  url && anonKey
    ? createClient(url, anonKey, {
        auth: {
          // 브라우저·앱 재시작 후에도 로그인 유지, 토큰 자동 갱신.
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      })
    : null

export const isSupabaseConfigured = supabase !== null

/** VITE_APP_ENV=prod일 때만 운영으로 표시한다. 기본값 dev로 오인 방지. */
export const appEnv: AppEnv = resolveAppEnv(
  isSupabaseConfigured,
  import.meta.env.VITE_APP_ENV as string | undefined,
)
