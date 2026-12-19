// Stay Concierge LITE 자동 번역·AI 챗봇 연동 지점 Edge Function
//
// 현재 단계에서는 외부 AI 제공자를 호출하지 않는다.
// - { action: 'status' }: 서버 시크릿 등록 여부 boolean 두 개만 반환
// - { action: 'translate' | 'chat' }: 해당 키가 없으면 503 not_configured
// - 키가 있어도 제공자 어댑터가 아직 없으므로 501 not_implemented
//   (키 등록만으로 과금 호출이 시작되거나 가짜 성공 응답이 나가지 않게 한다)
//
// 필요한 서버 시크릿 이름 (값은 Supabase Edge Function secrets에만 등록):
// - AI_TRANSLATION_API_KEY
// - AI_CHATBOT_API_KEY
// 클라이언트에는 키 입력란과 키 문자열을 두지 않는다.
// 배포: supabase functions deploy ai-assist
// 연동 순서와 후속 조건: docs/ai-integration.md

import {
  AI_CHATBOT_SECRET_NAME,
  AI_TRANSLATION_SECRET_NAME,
  aiAssistGate,
  aiAssistStatus,
  parseAiAssistAction,
} from './logic.ts'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function env(name: string): string | undefined {
  // Deno 런타임 전용. 타입체크 대상(src)이 아니라 배포 시 Deno가 해석한다.
  return (globalThis as { Deno?: { env: { get: (n: string) => string | undefined } } })
    .Deno?.env.get(name)
}

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}

async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: CORS_HEADERS })
  }
  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'method_not_allowed' })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return jsonResponse(400, { error: 'invalid_request' })
  }

  const action = parseAiAssistAction(body)
  if (!action) {
    return jsonResponse(400, { error: 'invalid_request' })
  }

  const secrets = {
    [AI_TRANSLATION_SECRET_NAME]: env(AI_TRANSLATION_SECRET_NAME),
    [AI_CHATBOT_SECRET_NAME]: env(AI_CHATBOT_SECRET_NAME),
  }

  if (action === 'status') {
    // boolean 두 개만 반환한다. 키 값은 응답에 포함하지 않는다.
    return jsonResponse(200, { ...aiAssistStatus(secrets) })
  }

  const gate = aiAssistGate(action, secrets)
  if (!gate.ok) {
    return jsonResponse(gate.status, {
      error: gate.error,
      feature: gate.feature,
    })
  }

  // 후속 단계에서 제공자 어댑터, 인증·속도 제한, 비용 상한을 함께 붙인다.
  return jsonResponse(501, {
    error: 'not_implemented',
    feature: gate.feature,
  })
}

// Deno.serve 등록 (배포 환경에서만 실행)
const deno = (globalThis as { Deno?: { serve: (h: typeof handler) => void } }).Deno
deno?.serve(handler)
