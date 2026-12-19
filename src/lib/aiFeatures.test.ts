import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  AI_PROVIDER_READY,
  aiFeatureStates,
  fallbackAiIntegrationStatus,
  isAiFeatureReady,
  normalizeAiIntegrationStatus,
  resolveAiFeatureState,
} from './aiFeatures'
import { FEATURE_DEFAULTS, isFeatureEnabled } from './features'
import { ko } from './locales/ko'
import en from './locales/en'
import ja from './locales/ja'
import zh from './locales/zh'
import {
  AI_CHATBOT_SECRET_NAME,
  AI_TRANSLATION_SECRET_NAME,
  aiAssistGate,
  aiAssistStatus,
  parseAiAssistAction,
} from '../../supabase/functions/ai-assist/logic'

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf8')
}

function clientSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return clientSourceFiles(path)
    if (!/\.(ts|tsx)$/.test(entry.name) || entry.name.endsWith('.test.ts')) {
      return []
    }
    return [path]
  })
}

describe('AI 기능 플래그', () => {
  it('자동 번역과 AI 챗봇은 기본으로 꺼져 있다', () => {
    expect(FEATURE_DEFAULTS.autoTranslation).toBe(false)
    expect(FEATURE_DEFAULTS.aiChatbot).toBe(false)
    expect(isFeatureEnabled('autoTranslation', {})).toBe(false)
    expect(isFeatureEnabled('aiChatbot', {})).toBe(false)
    expect(
      isFeatureEnabled('autoTranslation', {
        VITE_FEATURE_AUTO_TRANSLATION: 'on',
      }),
    ).toBe(true)
    expect(
      isFeatureEnabled('aiChatbot', { VITE_FEATURE_AI_CHATBOT: 'off' }),
    ).toBe(false)
  })

  it('제공자 호출은 아직 준비되지 않은 상태다', () => {
    expect(AI_PROVIDER_READY).toEqual({
      autoTranslation: false,
      aiChatbot: false,
    })
  })
})

describe('AI 연동 상태 정규화', () => {
  it('boolean 상태만 받아들이고 나머지 필드는 버린다', () => {
    expect(
      normalizeAiIntegrationStatus({
        autoTranslationConfigured: true,
        aiChatbotConfigured: false,
        provider: 'example',
        detail: 'must-not-pass-through',
      }),
    ).toEqual({
      autoTranslationConfigured: true,
      aiChatbotConfigured: false,
      statusCheckFailed: false,
    })
  })

  it('문자열·숫자·누락 응답은 미연결 폴백으로 본다', () => {
    for (const value of [
      null,
      'ok',
      { autoTranslationConfigured: 'true', aiChatbotConfigured: 1 },
      { autoTranslationConfigured: true },
    ]) {
      expect(normalizeAiIntegrationStatus(value)).toEqual(
        fallbackAiIntegrationStatus(true),
      )
    }
    expect(fallbackAiIntegrationStatus()).toEqual({
      autoTranslationConfigured: false,
      aiChatbotConfigured: false,
      statusCheckFailed: false,
    })
  })
})

describe('AI 기능 상태 판정', () => {
  it('조회 실패·플래그·키·제공자 순서로 막힌 지점을 정한다', () => {
    expect(
      resolveAiFeatureState({
        featureEnabled: false,
        configured: false,
        statusCheckFailed: true,
      }),
    ).toBe('status_unavailable')
    expect(
      resolveAiFeatureState({ featureEnabled: false, configured: true }),
    ).toBe('feature_disabled')
    expect(
      resolveAiFeatureState({ featureEnabled: true, configured: false }),
    ).toBe('not_configured')
    expect(
      resolveAiFeatureState({ featureEnabled: true, configured: true }),
    ).toBe('provider_not_ready')
    expect(
      resolveAiFeatureState({
        featureEnabled: true,
        configured: true,
        providerReady: true,
      }),
    ).toBe('ready')
    expect(isAiFeatureReady('ready')).toBe(true)
    expect(isAiFeatureReady('provider_not_ready')).toBe(false)
  })

  it('두 기능 상태를 각각 판정한다', () => {
    expect(
      aiFeatureStates(
        {
          autoTranslationConfigured: true,
          aiChatbotConfigured: false,
          statusCheckFailed: false,
        },
        { autoTranslation: true, aiChatbot: true },
      ),
    ).toEqual({
      autoTranslation: 'provider_not_ready',
      aiChatbot: 'not_configured',
    })
  })
})

describe('ai-assist Edge Function 로직', () => {
  it('status는 등록 여부 boolean 두 개만 돌려준다', () => {
    const status = aiAssistStatus({
      [AI_TRANSLATION_SECRET_NAME]: 'server-only-value',
      [AI_CHATBOT_SECRET_NAME]: '   ',
    })
    expect(status).toEqual({
      autoTranslationConfigured: true,
      aiChatbotConfigured: false,
    })
    expect(Object.values(status).every((value) => typeof value === 'boolean')).toBe(
      true,
    )
    expect(JSON.stringify(status)).not.toContain('server-only-value')
  })

  it('키가 없으면 translate/chat을 503 not_configured로 막는다', () => {
    expect(aiAssistGate('translate', {})).toEqual({
      ok: false,
      feature: 'autoTranslation',
      status: 503,
      error: 'not_configured',
    })
    expect(aiAssistGate('chat', { [AI_CHATBOT_SECRET_NAME]: '' })).toEqual({
      ok: false,
      feature: 'aiChatbot',
      status: 503,
      error: 'not_configured',
    })
    expect(
      aiAssistGate('translate', { [AI_TRANSLATION_SECRET_NAME]: 'server-only' }),
    ).toEqual({ ok: true, feature: 'autoTranslation' })
  })

  it('알 수 없는 action은 거부한다', () => {
    expect(parseAiAssistAction({ action: 'status' })).toBe('status')
    expect(parseAiAssistAction({ action: 'translate' })).toBe('translate')
    expect(parseAiAssistAction({ action: 'chat' })).toBe('chat')
    expect(parseAiAssistAction({ action: 'delete' })).toBeNull()
    expect(parseAiAssistAction(null)).toBeNull()
  })
})

describe('AI 연동 화면·소스 안전장치', () => {
  it('클라이언트 소스에 서버 키 이름이나 AI 키 환경변수가 없다', () => {
    const forbidden = [
      ['AI', 'TRANSLATION', 'API', 'KEY'].join('_'),
      ['AI', 'CHATBOT', 'API', 'KEY'].join('_'),
      ['OPENAI', 'API', 'KEY'].join('_'),
      ['ANTHROPIC', 'API', 'KEY'].join('_'),
      ['GEMINI', 'API', 'KEY'].join('_'),
      ['DEEPL', 'AUTH', 'KEY'].join('_'),
    ]
    const files = clientSourceFiles(join(process.cwd(), 'src'))
    expect(files.length).toBeGreaterThan(20)
    for (const file of files) {
      const source = readFileSync(file, 'utf8')
      for (const name of forbidden) {
        expect(source, file).not.toContain(name)
      }
      expect(source, file).not.toMatch(
        /VITE_[A-Z0-9_]*(?:AI|TRANSLATION|CHATBOT)[A-Z0-9_]*KEY/,
      )
    }
  })

  it('설정 카드는 키 입력란 없이 상태만 보여준다', () => {
    const card = read('../components/AiIntegrationSettings.tsx')
    const settings = read('../components/OperatorSettings.tsx')
    expect(settings).toContain('<AiIntegrationSettings demo={demo} />')
    expect(card).toContain('fetchAiIntegrationStatus')
    expect(card).toContain("t('aiServerSecretOnly')")
    expect(card).not.toContain('<input')
    expect(card).not.toContain('type="password"')
  })

  it('안내 폼과 게스트 검색의 AI 버튼은 비활성이고 사유를 함께 보여준다', () => {
    const app = read('../App.tsx')
    const guest = read('../components/GuestExtras.tsx')
    expect(app).toContain("t('aiAutoTranslateButton')")
    expect(app).toContain("t('aiAutoTranslateDisabledReason')")
    expect(app).toContain('aria-describedby="auto-translation-disabled-reason"')
    expect(guest).toContain("t('aiAskButton')")
    expect(guest).toContain("t('aiAskDisabledReason')")
    expect(guest).toContain('aria-describedby="ai-ask-disabled-reason"')
    expect(guest).toContain('translations: translations.filter')
  })

  it('api 상태 조회는 실패해도 미연결 폴백을 돌려준다', () => {
    const api = read('./api.ts')
    expect(api).toContain("supabase.functions.invoke('ai-assist'")
    expect(api).toContain("body: { action: 'status' }")
    expect(api).toContain('fallbackAiIntegrationStatus(true)')
    expect(api).toContain('normalizeAiIntegrationStatus(data)')
  })

  it('Edge Function은 boolean status와 503/501 경계를 지킨다', () => {
    const index = read('../../supabase/functions/ai-assist/index.ts')
    expect(index).toContain('aiAssistStatus(secrets)')
    expect(index).toContain('gate.status')
    expect(index).toContain("error: 'not_implemented'")
    expect(index).toContain('501')
  })

  it('연동 문서가 서버 전용 키와 켜는 순서를 기록한다', () => {
    const docs = read('../../docs/ai-integration.md')
    expect(docs).toContain(AI_TRANSLATION_SECRET_NAME)
    expect(docs).toContain(AI_CHATBOT_SECRET_NAME)
    expect(docs).toContain('키 입력란은 클라이언트에 만들지 않는다')
    expect(docs).toContain('503')
    expect(docs).toContain('501')
    expect(docs).toContain('AI_PROVIDER_READY')
    expect(docs.indexOf('제공자 어댑터와 안전장치를 먼저 구현')).toBeLessThan(
      docs.indexOf('서버 시크릿 등록'),
    )
    expect(docs.indexOf('서버 시크릿 등록')).toBeLessThan(
      docs.indexOf('기능 플래그를 마지막에 켠다'),
    )
  })

  it('AI 문구가 4개 언어로 있다', () => {
    const keys = [
      'aiAutoTranslateButton',
      'aiAutoTranslateDisabledReason',
      'aiAskButton',
      'aiAskDisabledReason',
      'aiIntegrationTitle',
      'aiIntegrationIntro',
      'aiAutoTranslation',
      'aiChatbot',
      'aiStatusConfigured',
      'aiStatusNotConfigured',
      'aiStatusCheckFailed',
      'aiServerSecretOnly',
    ] as const
    for (const key of keys) {
      expect(ko[key].trim()).not.toBe('')
      expect(en[key].trim()).not.toBe('')
      expect(ja[key].trim()).not.toBe('')
      expect(zh[key].trim()).not.toBe('')
      expect(en[key]).not.toBe(ko[key])
      expect(ja[key]).not.toBe(ko[key])
      expect(zh[key]).not.toBe(ko[key])
    }
  })
})
