import { supabase } from './supabase'
import { isFeatureEnabled } from './features'

/** 오류 이벤트 타입. 새 타입은 여기에 추가한다(DB는 text라 마이그레이션 불필요). */
export type ErrorEventType =
  | 'window_error'
  | 'unhandled_rejection'
  | 'api_error'
  | 'render_error'
  | 'guide_photo_cleanup_failed'
  | 'guide_video_cleanup_failed'
  | 'cover_photo_cleanup_failed'

export function sanitizeErrorText(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/(access_token|refresh_token|token|password|apikey|api_key)=[^&\s]+/gi, '$1=[redacted]')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[jwt]')
    .replace(/\b[0-9a-f]{64}\b/gi, '[token]')
    .slice(0, 500)
}

export function sanitizePath(pathname: string): string {
  // 공개 slug와 요청 토큰이 남지 않게 경로 패턴만 기록한다.
  return pathname
    .replace(/\/g\/[^/]+/g, '/g/:slug')
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, ':id')
    .slice(0, 200)
}

let reporting = false

export async function reportError(
  eventType: ErrorEventType,
  error: unknown,
): Promise<void> {
  if (!supabase || reporting || !isFeatureEnabled('errorLogging')) return
  reporting = true
  try {
    const message = sanitizeErrorText(
      error instanceof Error ? error.message : String(error),
    )
    await supabase.from('error_logs').insert({
      event_type: eventType,
      message,
      path: sanitizePath(window.location.pathname),
      user_agent: navigator.userAgent.slice(0, 200),
    })
  } catch {
    // 오류 기록 실패가 앱을 깨면 안 된다.
  } finally {
    reporting = false
  }
}

export function installGlobalErrorHandlers(): void {
  window.addEventListener('error', (event) => {
    void reportError('window_error', event.error ?? event.message)
  })
  window.addEventListener('unhandledrejection', (event) => {
    void reportError('unhandled_rejection', event.reason)
  })
}
