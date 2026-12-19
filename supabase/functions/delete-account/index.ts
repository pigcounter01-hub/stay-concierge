// Stay Concierge LITE 회원 탈퇴 Edge Function
//
// auth 계정 삭제는 service role이 필요해 클라이언트만으로는 할 수 없다.
// 이 함수가 배포되지 않은 환경에서는 탈퇴가 완료되지 않는다 (화면에도 명시).
//
// 순서:
// 1. 호출자 JWT로 본인 확인, 본문의 확인 문구('탈퇴') 검사
// 2. prepare_account_deletion RPC: 마스터/감사 로그 작성자 차단,
//    공개 안내 종료, 삭제할 사진 경로 목록 반환
// 3. storage(request-photos, guide-photos, guide-videos, cleaning-photos) 객체 삭제 — 실패하면 계정은 지우지 않고 중단
//    (숙소는 미발행 상태로 남고, 다시 시도할 수 있다)
// 4. anonymize_account_audit RPC: 감사 로그의 개인 식별 내용 익명화
// 5. auth admin API로 계정 삭제 → profiles 이하 FK cascade로
//    숙소·안내·요청·퇴실·만족도·설정·구독까지 함께 삭제
//
// 필요한 환경변수 (Supabase가 자동 주입):
// - SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
// 배포: supabase functions deploy delete-account (사용자 승인 후 별도 단계)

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

async function rpc<T>(
  supabaseUrl: string,
  serviceRoleKey: string,
  name: string,
  body: Record<string, unknown>,
): Promise<T> {
  const res = await fetch(`${supabaseUrl}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    throw new Error(`RPC ${name} 실패 (${res.status}): ${await res.text()}`)
  }
  return (await res.json()) as T
}

interface PreparedDeletion {
  storage_paths: string[]
  guide_storage_paths?: string[]
  guide_video_storage_paths?: string[]
  cleaning_storage_paths?: string[]
  property_count: number
}

async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: CORS_HEADERS })
  }
  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'POST만 허용합니다.' })
  }

  const supabaseUrl = env('SUPABASE_URL')
  const anonKey = env('SUPABASE_ANON_KEY')
  const serviceRoleKey = env('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(500, { error: '서버 설정이 완료되지 않았습니다.' })
  }

  const authorization = req.headers.get('Authorization') ?? ''
  if (!authorization.startsWith('Bearer ')) {
    return jsonResponse(401, { error: '로그인이 필요합니다.' })
  }

  let confirmation = ''
  try {
    const body = (await req.json()) as { confirmation?: string }
    confirmation = body.confirmation ?? ''
  } catch {
    return jsonResponse(400, { error: '요청 형식이 올바르지 않습니다.' })
  }
  if (confirmation !== '탈퇴') {
    return jsonResponse(400, { error: "확인 문구 '탈퇴'가 필요합니다." })
  }

  // 호출자 본인 확인: JWT가 가리키는 사용자만 탈퇴할 수 있다.
  const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: {
      apikey: anonKey || serviceRoleKey,
      Authorization: authorization,
    },
  })
  if (!userRes.ok) {
    return jsonResponse(401, { error: '로그인 세션이 유효하지 않습니다. 다시 로그인해 주세요.' })
  }
  const user = (await userRes.json()) as { id?: string }
  if (!user.id) {
    return jsonResponse(401, { error: '사용자를 확인할 수 없습니다.' })
  }

  let prepared: PreparedDeletion
  try {
    prepared = await rpc<PreparedDeletion>(
      supabaseUrl,
      serviceRoleKey,
      'prepare_account_deletion',
      { p_user_id: user.id },
    )
  } catch (e) {
    const message = e instanceof Error ? e.message : '탈퇴를 준비하지 못했습니다.'
    const status = message.includes('마스터') || message.includes('감사 로그') ? 403 : 500
    return jsonResponse(status, { error: message })
  }

  // 사진 먼저 삭제. 실패하면 계정은 남기고 중단한다 (재시도 가능).
  // 요청 사진·안내 사진·안내 동영상·청소 사진을 각 버킷에서 지운다.
  const buckets: Array<{ name: string; paths: string[] }> = [
    { name: 'request-photos', paths: prepared.storage_paths ?? [] },
    { name: 'guide-photos', paths: prepared.guide_storage_paths ?? [] },
    { name: 'guide-videos', paths: prepared.guide_video_storage_paths ?? [] },
    { name: 'cleaning-photos', paths: prepared.cleaning_storage_paths ?? [] },
  ]
  let deletedPhotos = 0
  for (const bucket of buckets) {
    for (let i = 0; i < bucket.paths.length; i += 100) {
      const chunk = bucket.paths.slice(i, i + 100)
      const res = await fetch(`${supabaseUrl}/storage/v1/object/${bucket.name}`, {
        method: 'DELETE',
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ prefixes: chunk }),
      })
      if (!res.ok) {
        return jsonResponse(502, {
          error: `사진을 삭제하지 못해 탈퇴를 중단했어요 (${res.status}). 공개 안내는 종료된 상태이며, 다시 시도할 수 있습니다.`,
        })
      }
      deletedPhotos += chunk.length
    }
  }

  // 감사 로그 익명화 후 계정 삭제. 익명화 실패 시에도 계정 삭제는 진행하지
  // 않고 중단해, 개인 식별 내용이 남은 채 계정만 사라지는 일을 막는다.
  try {
    await rpc<number>(supabaseUrl, serviceRoleKey, 'anonymize_account_audit', {
      p_user_id: user.id,
    })
  } catch (e) {
    return jsonResponse(500, {
      error: `감사 로그 익명화에 실패해 탈퇴를 중단했어요: ${e instanceof Error ? e.message : ''}`,
    })
  }

  const deleteRes = await fetch(`${supabaseUrl}/auth/v1/admin/users/${user.id}`, {
    method: 'DELETE',
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
    },
  })
  if (!deleteRes.ok) {
    return jsonResponse(502, {
      error: `계정을 삭제하지 못했어요 (${deleteRes.status}). 사진은 이미 삭제됐을 수 있으니 운영자에게 문의해 주세요.`,
    })
  }

  return jsonResponse(200, {
    ok: true,
    deleted_properties: prepared.property_count,
    deleted_photos: deletedPhotos,
  })
}

// Deno.serve 등록 (배포 환경에서만 실행)
const deno = (globalThis as { Deno?: { serve: (h: typeof handler) => void } }).Deno
deno?.serve(handler)
