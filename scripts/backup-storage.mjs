#!/usr/bin/env node
// Stay Concierge Storage 파일 백업: 네 버킷의 객체를 경로 구조 그대로 내려받는다.
// 사용법:
//   SUPABASE_URL='https://<ref>.supabase.co' SUPABASE_SERVICE_ROLE_KEY='...' \
//     node scripts/backup-storage.mjs <출력폴더> [--dry-run]
// service role 키는 RLS를 우회하므로 백업 실행 환경에만 둔다. 절차는 docs/backup-restore.md.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'

const BUCKETS = ['guide-photos', 'guide-videos', 'request-photos', 'cleaning-photos']
const PAGE_SIZE = 1000

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const outDirArg = args.find((arg) => !arg.startsWith('--'))
const supabaseUrl = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '')
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''

if (!outDirArg || !supabaseUrl || !serviceKey) {
  console.error(
    "사용법: SUPABASE_URL='https://<ref>.supabase.co' SUPABASE_SERVICE_ROLE_KEY='...' " +
      'node scripts/backup-storage.mjs <출력폴더> [--dry-run]',
  )
  process.exit(1)
}
const outDir = resolve(outDirArg)

async function storageFetch(path, init = {}) {
  const response = await fetch(`${supabaseUrl}/storage/v1${path}`, {
    ...init,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      ...(init.headers ?? {}),
    },
  })
  if (!response.ok) {
    throw new Error(`Storage 요청 실패 (${response.status}) ${path}`)
  }
  return response
}

/** 폴더를 재귀 탐색해 객체 경로 목록을 모은다. id가 null인 항목은 폴더다. */
async function listObjects(bucket, prefix, found) {
  let offset = 0
  for (;;) {
    const response = await storageFetch(`/object/list/${bucket}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prefix,
        limit: PAGE_SIZE,
        offset,
        sortBy: { column: 'name', order: 'asc' },
      }),
    })
    const entries = await response.json()
    for (const entry of entries) {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.id === null) {
        await listObjects(bucket, path, found)
      } else {
        found.push({ bucket, path, size: entry.metadata?.size ?? null })
      }
    }
    if (entries.length < PAGE_SIZE) break
    offset += PAGE_SIZE
  }
}

const manifest = []
for (const bucket of BUCKETS) {
  const objects = []
  await listObjects(bucket, '', objects)
  console.log(`${bucket}: 객체 ${objects.length}개`)
  for (const object of objects) {
    manifest.push(object)
    if (dryRun) continue
    const target = resolve(join(outDir, bucket, object.path))
    // 객체 경로가 출력 폴더 밖을 가리키면 중단한다.
    if (!target.startsWith(outDir + sep)) {
      throw new Error(`안전하지 않은 객체 경로입니다: ${bucket}/${object.path}`)
    }
    if (existsSync(target)) continue // 재실행 시 이미 받은 파일은 건너뛴다.
    const response = await storageFetch(
      `/object/${bucket}/${object.path.split('/').map(encodeURIComponent).join('/')}`,
    )
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, Buffer.from(await response.arrayBuffer()))
  }
}

if (!dryRun) {
  mkdirSync(outDir, { recursive: true })
  writeFileSync(
    join(outDir, 'manifest.json'),
    JSON.stringify({ createdAt: new Date().toISOString(), objects: manifest }, null, 2),
  )
  console.log(`백업 완료: ${outDir} (객체 ${manifest.length}개, manifest.json 기록)`)
  console.log('주의: 비공개 사진이 든 폴더입니다. 암호화된 보관소에 두고 Git에 커밋하지 마세요.')
} else {
  console.log(`dry-run: 총 객체 ${manifest.length}개, 내려받지 않았습니다.`)
}
