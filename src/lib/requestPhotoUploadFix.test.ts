import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// 운영 DB 버그 회귀 방지: request-photos insert 정책이 anon 권한 없는
// attachments/guest_requests를 직접 참조하면 게스트 요청 사진 업로드가
// "permission denied for table attachments"로 깨진다.
// 마이그레이션 텍스트를 검사해 security definer 헬퍼 방식이 유지되게 한다.

const migration = readFileSync(
  new URL(
    '../../supabase/migrations/20261218040000_request_photo_upload_fix.sql',
    import.meta.url,
  ),
  'utf8',
)

/** create policy <name> ... ; 블록을 잘라낸다. */
function policyBlock(sql: string, name: string): string {
  const start = sql.indexOf(`create policy ${name}`)
  expect(start, name).toBeGreaterThanOrEqual(0)
  const end = sql.indexOf(';', start)
  return sql.slice(start, end)
}

/** 함수 정의 본문($$ ... $$)을 잘라낸다. */
function functionBlock(sql: string, name: string): string {
  const start = sql.indexOf(`create or replace function public.${name}(`)
  expect(start, name).toBeGreaterThanOrEqual(0)
  const end = sql.indexOf('$$;', start)
  return sql.slice(start, end)
}

describe('요청 사진 업로드 수정 마이그레이션', () => {
  it('업로드 헬퍼가 발급 경로·미업로드·요청 유효성을 판정한다', () => {
    const helper = functionBlock(migration, 'is_request_photo_upload_path')
    expect(helper).toContain('security definer')
    expect(helper).toContain('set search_path = public')
    expect(helper).toContain('a.storage_path = p_name')
    expect(helper).toContain('a.uploaded_at is null')
    expect(helper).toContain('r.revoked_at is null')
    expect(helper).toContain('r.expires_at > now()')
    expect(migration).toContain(
      'revoke execute on function public.is_request_photo_upload_path(text) from public;',
    )
    expect(migration).toMatch(
      /grant execute on function public\.is_request_photo_upload_path\(text\)\s+to anon, authenticated;/,
    )
  })

  it('조회 헬퍼가 관리자 MFA·운영자 본인 기준을 유지한다', () => {
    const helper = functionBlock(migration, 'can_view_request_photo')
    expect(helper).toContain('security definer')
    expect(helper).toContain('set search_path = public')
    expect(helper).toContain('public.is_master_aal2()')
    expect(helper).toContain('p.owner_id = auth.uid()')
    expect(migration).toMatch(
      /grant execute on function public\.can_view_request_photo\(text\)\s+to authenticated;/,
    )
  })

  it('버킷 정책은 헬퍼만 쓰고 요청 테이블을 직접 참조하지 않는다', () => {
    const upload = policyBlock(
      migration,
      'request_photos_anon_upload_issued_path',
    )
    expect(upload).toContain('public.is_request_photo_upload_path(name)')
    expect(upload).not.toContain('public.attachments')
    expect(upload).not.toContain('public.guest_requests')
    expect(migration).toContain(
      'drop policy if exists request_photos_anon_upload_issued_path on storage.objects;',
    )

    const select = policyBlock(
      migration,
      'request_photos_select_owner_or_master',
    )
    expect(select).toContain('public.can_view_request_photo(name)')
    expect(select).not.toContain('public.attachments')
    expect(select).not.toContain('owner_id')
    expect(migration).toContain(
      'drop policy if exists request_photos_select_owner_or_master on storage.objects;',
    )
  })

  it('요청 테이블을 anon에 grant하지 않는다', () => {
    expect(migration).not.toMatch(/grant[^;]*on public\.attachments[^;]*to anon/)
    expect(migration).not.toMatch(
      /grant[^;]*on public\.guest_requests[^;]*to anon/,
    )
    expect(migration).toContain('revoke all on public.attachments from anon;')
    expect(migration).toContain('revoke all on public.guest_requests from anon;')
  })

  it('트랜잭션으로 묶여 있다', () => {
    expect(migration).toMatch(/^begin;$/m)
    expect(migration.trimEnd()).toMatch(/commit;$/)
  })
})
