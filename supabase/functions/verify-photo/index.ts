// Stay Concierge LITE 안내 사진 서버 구조 검사 Edge Function
//
// 클라이언트 재인코딩을 우회해 Storage에 직접 올린 위장 파일을 막는
// 마지막 방어선이다. 앱은 안내 사진 업로드 직후 이 함수를 부르고,
// 통과(ok:true)한 파일만 안내에 연결한다.
//
// 순서:
// 1. 호출자 JWT로 본인 확인
// 2. 본문 {bucket, path} 검사: guide-photos 버킷, 안내 사진 경로 규칙,
//    경로의 owner_id가 호출자 본인인지 확인(남의 파일 삭제 악용 차단)
// 3. service role로 객체를 읽어 구조 검사(logic.ts):
//    헤더 매직바이트, JPEG EOI, PNG IEND, WebP RIFF 크기, 확장자 일치
// 4. 불일치하면 객체를 삭제하고 422를 돌려준다.
//
// 검사 범위는 구조 확인까지다. 실제 디코딩·악성코드 검사는 하지 않는다.
// 필요한 환경변수 (Supabase가 자동 주입):
// - SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
// 배포: supabase functions deploy verify-photo
// 배포 순서: 마이그레이션 → 이 함수 배포 → 앱 배포.
// 함수가 없으면 앱의 안내 사진 업로드가 실패로 막힌다(fail-closed).

import {
  guidePhotoPathMime,
  guidePhotoPathOwner,
  inspectPhotoStructure,
} from './logic.ts'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function env(name: string): string {
  // Deno 런타임 전용. 타입체크 대상(src)이 아니라 배포 시 Deno가 해석한다.
  return (globalThis as { Deno?: { env: { get: (n: string) => string | undefined } } })
    .Deno?.env.get(name) ?? ''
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
    return jsonResponse(405, { ok: false, error: 'POST만 허용합니다.' })
  }

  const supabaseUrl = env('SUPABASE_URL')
  const anonKey = env('SUPABASE_ANON_KEY')
  const serviceRoleKey = env('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(500, { ok: false, error: '서버 설정이 완료되지 않았습니다.' })
  }

  const authorization = req.headers.get('Authorization') ?? ''
  if (!authorization.startsWith('Bearer ')) {
    return jsonResponse(401, { ok: false, error: '로그인이 필요합니다.' })
  }

  let bucket = ''
  let path = ''
  try {
    const body = (await req.json()) as { bucket?: string; path?: string }
    bucket = body.bucket ?? ''
    path = body.path ?? ''
  } catch {
    return jsonResponse(400, { ok: false, error: '요청 형식이 올바르지 않습니다.' })
  }
  if (bucket !== 'guide-photos') {
    return jsonResponse(400, { ok: false, error: '검사할 수 없는 버킷입니다.' })
  }
  const ownerId = guidePhotoPathOwner(path)
  if (!ownerId) {
    return jsonResponse(400, { ok: false, error: '안내 사진 경로 형식이 올바르지 않습니다.' })
  }

  // 호출자 본인 확인: 자기 경로의 파일만 검사·삭제할 수 있다.
  const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: {
      apikey: anonKey,
      Authorization: authorization,
    },
  })
  if (!userRes.ok) {
    return jsonResponse(401, {
      ok: false,
      error: '로그인 세션이 유효하지 않습니다. 다시 로그인해 주세요.',
    })
  }
  const user = (await userRes.json()) as { id?: string }
  if (!user.id || user.id !== ownerId) {
    return jsonResponse(403, { ok: false, error: '본인 사진만 검사할 수 있습니다.' })
  }

  const encodedPath = path.split('/').map(encodeURIComponent).join('/')
  const objectRes = await fetch(
    `${supabaseUrl}/storage/v1/object/guide-photos/${encodedPath}`,
    {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      },
    },
  )
  if (objectRes.status === 404) {
    return jsonResponse(404, { ok: false, error: '사진 파일을 찾을 수 없습니다.' })
  }
  if (!objectRes.ok) {
    return jsonResponse(502, {
      ok: false,
      error: `사진 파일을 읽지 못했습니다 (${objectRes.status}).`,
    })
  }

  const bytes = new Uint8Array(await objectRes.arrayBuffer())
  const declaredMime =
    guidePhotoPathMime(path) ?? objectRes.headers.get('content-type')
  const result = inspectPhotoStructure(bytes, declaredMime)
  if (result.ok) {
    return jsonResponse(200, { ok: true, type: result.type })
  }

  // 구조가 맞지 않는 객체는 남기지 않는다.
  const deleteRes = await fetch(`${supabaseUrl}/storage/v1/object/guide-photos`, {
    method: 'DELETE',
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ prefixes: [path] }),
  })
  return jsonResponse(422, {
    ok: false,
    type: result.type,
    reason: result.reason,
    deleted: deleteRes.ok,
    error: '사진 파일 구조가 올바르지 않아 삭제했습니다.',
  })
}

// Deno.serve 등록 (배포 환경에서만 실행)
const deno = (globalThis as { Deno?: { serve: (h: typeof handler) => void } }).Deno
deno?.serve(handler)
