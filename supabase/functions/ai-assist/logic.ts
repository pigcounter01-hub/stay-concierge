// ai-assist Edge Function의 순수 로직 (Deno·네트워크 의존 없음).
// 앱 테스트(vitest)가 이 파일을 직접 import해 검증한다.
// Deno 배포 시에는 index.ts가 상대 경로로 함께 번들한다.
//
// 이 단계는 외부 AI 제공자를 호출하지 않는다. 서버 시크릿 존재 여부만
// boolean으로 알려주고, 키가 없으면 translate/chat을 503으로 막는다.
// 키 값은 어떤 응답·로그에도 넣지 않는다.

export type AiAssistAction = 'status' | 'translate' | 'chat'
export type AiAssistFeature = 'autoTranslation' | 'aiChatbot'

/** Supabase Edge Function secrets에만 등록하는 이름. 클라이언트에 두지 않는다. */
export const AI_TRANSLATION_SECRET_NAME = 'AI_TRANSLATION_API_KEY'
export const AI_CHATBOT_SECRET_NAME = 'AI_CHATBOT_API_KEY'

export interface AiAssistStatus {
  autoTranslationConfigured: boolean
  aiChatbotConfigured: boolean
}

export type AiAssistGate =
  | { ok: true; feature: AiAssistFeature }
  | {
      ok: false
      feature: AiAssistFeature
      status: 503
      error: 'not_configured'
    }

function hasSecret(value: string | undefined): boolean {
  return typeof value === 'string' && value.trim().length > 0
}

/**
 * 환경변수 맵에서 등록 여부만 뽑는다.
 * 반환값은 boolean 두 개뿐이며 키 값·제공자명·모델명은 포함하지 않는다.
 */
export function aiAssistStatus(
  env: Record<string, string | undefined>,
): AiAssistStatus {
  return {
    autoTranslationConfigured: hasSecret(env[AI_TRANSLATION_SECRET_NAME]),
    aiChatbotConfigured: hasSecret(env[AI_CHATBOT_SECRET_NAME]),
  }
}

export function parseAiAssistAction(value: unknown): AiAssistAction | null {
  if (!value || typeof value !== 'object') return null
  const action = (value as Record<string, unknown>).action
  return action === 'status' || action === 'translate' || action === 'chat'
    ? action
    : null
}

export function aiAssistFeatureForAction(
  action: Exclude<AiAssistAction, 'status'>,
): AiAssistFeature {
  return action === 'translate' ? 'autoTranslation' : 'aiChatbot'
}

/** 키가 없으면 외부 호출을 시도하지 않고 503 not_configured로 막는다. */
export function aiAssistGate(
  action: Exclude<AiAssistAction, 'status'>,
  env: Record<string, string | undefined>,
): AiAssistGate {
  const feature = aiAssistFeatureForAction(action)
  const status = aiAssistStatus(env)
  const configured =
    feature === 'autoTranslation'
      ? status.autoTranslationConfigured
      : status.aiChatbotConfigured
  return configured
    ? { ok: true, feature }
    : { ok: false, feature, status: 503, error: 'not_configured' }
}
