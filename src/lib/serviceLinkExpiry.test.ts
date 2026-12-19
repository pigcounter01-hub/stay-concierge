import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// 부가서비스 확인 링크 만료·폐기(20261219020000) 회귀 방지.
// 실제 DB 검증은 supabase/tests/service_request_link_expiry_test.sql이 맡고,
// 여기서는 핵심 조각이 빠지지 않았는지 텍스트로 확인한다.

const migration = readFileSync(
  new URL(
    '../../supabase/migrations/20261219020000_service_request_link_expiry.sql',
    import.meta.url,
  ),
  'utf8',
)
const api = readFileSync(new URL('./api.ts', import.meta.url), 'utf8')
const operatorExtras = readFileSync(
  new URL('../components/OperatorExtras.tsx', import.meta.url),
  'utf8',
)

describe('부가서비스 확인 링크 만료·폐기 마이그레이션', () => {
  it('도움 요청과 같은 30일 만료·폐기 컬럼을 추가한다', () => {
    expect(migration).toContain('add column if not exists expires_at')
    expect(migration).toContain('add column if not exists revoked_at')
    expect(migration).toContain("created_at + interval '30 days'")
    expect(migration).toContain("set default (now() + interval '30 days')")
  })

  it('조회는 폐기·만료되지 않은 링크만 허용한다', () => {
    expect(migration).toContain('and s.revoked_at is null')
    expect(migration).toContain('and s.expires_at > now()')
  })

  it('폐기는 본인 숙소 신청만, 로그인 사용자만 가능하다', () => {
    expect(migration).toContain('create or replace function public.revoke_service_request')
    expect(migration).toContain('p.owner_id = auth.uid()')
    expect(migration).toContain(
      'revoke execute on function public.revoke_service_request(uuid) from public, anon',
    )
    expect(migration).toContain(
      'grant execute on function public.revoke_service_request(uuid) to authenticated',
    )
  })

  it('앱이 만료·폐기 상태와 폐기 버튼을 연결한다', () => {
    expect(api).toContain('revoke_service_request')
    expect(api).toContain('SERVICE_REQUEST_COLUMNS_LEGACY')
    expect(operatorExtras).toContain('revokeServiceRequest(request.id)')
    expect(operatorExtras).toContain("t('opxRevokeServiceLink')")
  })
})
