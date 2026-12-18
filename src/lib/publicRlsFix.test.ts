import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// 운영 DB 버그 회귀 방지: 공개 정책이 anon 권한 없는 owner_id를 직접
// 참조하면 게스트 공개 안내가 401로 깨지고, submit_guest_request에
// #variable_conflict가 없으면 도움 요청이 42702로 깨진다.
// 마이그레이션 텍스트를 검사해 두 수정이 되돌려지지 않게 한다.

const migration = readFileSync(
  new URL(
    '../../supabase/migrations/20261218030000_public_rls_and_request_fix.sql',
    import.meta.url,
  ),
  'utf8',
)
const originalRequests = readFileSync(
  new URL(
    '../../supabase/migrations/20261217003000_week3_requests.sql',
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

/** submit_guest_request 함수 정의 전체를 잘라낸다. */
function submitGuestRequest(sql: string): string {
  const start = sql.indexOf(
    'create or replace function public.submit_guest_request(',
  )
  expect(start).toBeGreaterThanOrEqual(0)
  const end = sql.indexOf('\n$$;', start)
  return sql.slice(start, end + '\n$$;'.length)
}

const PUBLIC_POLICIES = [
  'properties_select_published_public',
  'content_items_select_public',
  'local_places_select_public',
  'service_items_select_public',
  'content_translations_select_public',
]

describe('공개 안내 RLS 수정 마이그레이션', () => {
  it('security definer 헬퍼가 발행·활성·미정지를 판정한다', () => {
    const start = migration.indexOf(
      'create or replace function public.is_property_publicly_visible(',
    )
    expect(start).toBeGreaterThanOrEqual(0)
    const helper = migration.slice(start, migration.indexOf('$$;', start))
    expect(helper).toContain('security definer')
    expect(helper).toContain('set search_path = public')
    expect(helper).toContain('p.published = true')
    expect(helper).toContain('p.is_active = true')
    expect(helper).toContain('pr.suspended_at is null')
    expect(migration).toContain(
      'revoke execute on function public.is_property_publicly_visible(uuid) from public;',
    )
    expect(migration).toMatch(
      /grant execute on function public\.is_property_publicly_visible\(uuid\)\s+to anon, authenticated;/,
    )
  })

  it('공개 정책 5개가 헬퍼만 쓰고 owner_id를 직접 참조하지 않는다', () => {
    for (const name of PUBLIC_POLICIES) {
      const block = policyBlock(migration, name)
      expect(block, name).toContain('public.is_property_publicly_visible(')
      expect(block, name).not.toContain('owner_id')
      expect(block, name).not.toContain('is_operator_suspended')
      expect(block, name).not.toContain('from public.properties')
      // 재실행 안전: drop 후 create
      expect(migration, name).toContain(`drop policy if exists ${name} on`)
    }
  })

  it('각 공개 정책의 기존 공개 조건을 유지한다', () => {
    expect(policyBlock(migration, 'content_items_select_public')).toContain(
      "visibility = 'public'",
    )
    expect(policyBlock(migration, 'content_items_select_public')).toContain(
      'reviewed_at is not null',
    )
    expect(policyBlock(migration, 'local_places_select_public')).toContain(
      'is_visible = true',
    )
    expect(policyBlock(migration, 'service_items_select_public')).toContain(
      'is_active = true',
    )
    const translations = policyBlock(
      migration,
      'content_translations_select_public',
    )
    expect(translations).toContain("c.visibility = 'public'")
    expect(translations).toContain('c.reviewed_at is not null')
  })

  it('owner_id를 anon에 grant하지 않는다', () => {
    expect(migration).not.toMatch(/grant[^;]*owner_id[^;]*to anon/)
    expect(migration).toContain(
      'revoke select (owner_id) on public.properties from anon;',
    )
  })

  it('트랜잭션으로 묶여 있다', () => {
    expect(migration).toMatch(/^begin;$/m)
    expect(migration.trimEnd()).toMatch(/commit;$/)
  })
})

describe('도움 요청 ambiguous 수정', () => {
  it('#variable_conflict use_column이 본문 첫 줄에 있다', () => {
    const fn = submitGuestRequest(migration)
    expect(fn).toContain('as $$\n#variable_conflict use_column\ndeclare')
    // 충돌 지점이던 on conflict 대상은 그대로 유지한다
    expect(fn).toContain('on conflict (request_id, event_type, channel) do nothing;')
  })

  it('지시문 한 줄 외에는 20261217003000 원본 본문과 동일하다', () => {
    const fixed = submitGuestRequest(migration).replace(
      '#variable_conflict use_column\n',
      '',
    )
    expect(fixed).toBe(submitGuestRequest(originalRequests))
  })

  it('실행 권한을 anon·authenticated에 다시 명시한다', () => {
    expect(migration).toMatch(
      /grant execute on function public\.submit_guest_request\(text, text, text, text\)\s+to anon, authenticated;/,
    )
  })
})
