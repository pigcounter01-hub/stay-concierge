import { isFeatureEnabled } from './features'

/**
 * 자동 번역·AI 챗봇 연동 상태의 순수 판정 로직.
 *
 * 클라이언트는 서버 키 자체를 보거나 입력받지 않는다. Edge Function
 * `ai-assist`의 status 응답이 돌려주는 boolean 두 개와 기능 플래그만으로
 * 화면 상태를 정한다. 키가 서버에 있어도 제공자 호출 어댑터가 검증되기
 * 전에는 `provider_not_ready`로 남아 버튼을 켜지 않는다.
 */

export type AiFeatureKey = 'autoTranslation' | 'aiChatbot'

export interface AiIntegrationStatus {
  autoTranslationConfigured: boolean
  aiChatbotConfigured: boolean
  /** status 조회 자체가 실패해 실제 등록 여부를 모르는 경우 true. */
  statusCheckFailed: boolean
}

export type AiFeatureState =
  | 'ready'
  | 'feature_disabled'
  | 'not_configured'
  | 'provider_not_ready'
  | 'status_unavailable'

/**
 * 실제 외부 제공자 호출이 구현·검증됐는지 여부.
 * 제공자 어댑터와 비용·속도 제한을 붙이는 후속 단계에서만 true로 바꾼다.
 */
export const AI_PROVIDER_READY: Record<AiFeatureKey, boolean> = {
  autoTranslation: false,
  aiChatbot: false,
}

export function fallbackAiIntegrationStatus(
  statusCheckFailed = false,
): AiIntegrationStatus {
  return {
    autoTranslationConfigured: false,
    aiChatbotConfigured: false,
    statusCheckFailed,
  }
}

/**
 * 서버 응답을 boolean 상태로만 정규화한다.
 * 문자열 "true"나 숫자 1 같은 값은 설정 완료로 인정하지 않으며,
 * 응답에 섞인 다른 필드는 모두 버린다.
 */
export function normalizeAiIntegrationStatus(
  value: unknown,
): AiIntegrationStatus {
  if (!value || typeof value !== 'object') {
    return fallbackAiIntegrationStatus(true)
  }
  const record = value as Record<string, unknown>
  const hasBooleanStatus =
    typeof record.autoTranslationConfigured === 'boolean' &&
    typeof record.aiChatbotConfigured === 'boolean'
  if (!hasBooleanStatus) return fallbackAiIntegrationStatus(true)
  return {
    autoTranslationConfigured: record.autoTranslationConfigured === true,
    aiChatbotConfigured: record.aiChatbotConfigured === true,
    statusCheckFailed: record.statusCheckFailed === true,
  }
}

export interface AiFeatureStateInput {
  featureEnabled: boolean
  configured: boolean
  statusCheckFailed?: boolean
  providerReady?: boolean
}

/**
 * 화면에 보여줄 단일 상태를 정한다.
 * 조회 실패를 먼저 드러내 "미등록"으로 단정하지 않고, 그다음 기능 플래그,
 * 서버 키 등록, 제공자 준비 순서로 막힌 지점을 알려준다.
 */
export function resolveAiFeatureState(
  input: AiFeatureStateInput,
): AiFeatureState {
  if (input.statusCheckFailed) return 'status_unavailable'
  if (!input.featureEnabled) return 'feature_disabled'
  if (!input.configured) return 'not_configured'
  if (!input.providerReady) return 'provider_not_ready'
  return 'ready'
}

export function aiFeatureStates(
  status: AiIntegrationStatus,
  flags: Record<AiFeatureKey, boolean> = {
    autoTranslation: isFeatureEnabled('autoTranslation'),
    aiChatbot: isFeatureEnabled('aiChatbot'),
  },
  providerReady: Record<AiFeatureKey, boolean> = AI_PROVIDER_READY,
): Record<AiFeatureKey, AiFeatureState> {
  return {
    autoTranslation: resolveAiFeatureState({
      featureEnabled: flags.autoTranslation,
      configured: status.autoTranslationConfigured,
      statusCheckFailed: status.statusCheckFailed,
      providerReady: providerReady.autoTranslation,
    }),
    aiChatbot: resolveAiFeatureState({
      featureEnabled: flags.aiChatbot,
      configured: status.aiChatbotConfigured,
      statusCheckFailed: status.statusCheckFailed,
      providerReady: providerReady.aiChatbot,
    }),
  }
}

export function isAiFeatureReady(state: AiFeatureState): boolean {
  return state === 'ready'
}
