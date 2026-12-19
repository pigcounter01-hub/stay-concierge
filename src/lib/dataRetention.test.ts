import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// 데이터 보존 자동 정리 마이그레이션(20261219010000) 회귀 방지.
// 실제 DB 검증은 supabase/tests/data_retention_test.sql이 맡고,
// 여기서는 핵심 조각이 빠지지 않았는지 텍스트로 확인한다.

const migration = readFileSync(
  new URL(
    '../../supabase/migrations/20261219010000_data_retention.sql',
    import.meta.url,
  ),
  'utf8',
)
const sqlTest = readFileSync(
  new URL('../../supabase/tests/data_retention_test.sql', import.meta.url),
  'utf8',
)

describe('데이터 보존 자동 정리 마이그레이션', () => {
  it('보존 기간이 수동 정리 기준과 같다', () => {
    expect(migration).toContain(
      "delete from public.error_logs\n  where created_at < now() - interval '90 days'",
    )
    expect(migration).toContain(
      "delete from public.audit_logs\n  where created_at < now() - interval '365 days'",
    )
    expect(migration).toContain("where status = 'sent'")
    expect(migration).toContain('delete from public.reservation_guide_attempts')
    expect(migration).toContain('delete from public.cleaning_access_attempts')
  })

  it('업무 데이터는 자동 삭제하지 않는다', () => {
    for (const table of [
      'guest_requests',
      'attachments',
      'checkout_reports',
      'feedback',
      'service_requests',
      'reservations',
      'cleaning_jobs',
      'properties',
    ]) {
      expect(migration).not.toContain(`delete from public.${table}`)
    }
  })

  it('pg_cron 작업으로 매일 새벽 실행하고 재적용해도 중복되지 않는다', () => {
    expect(migration).toContain('create extension if not exists pg_cron')
    expect(migration).toContain("cron.unschedule('stay-concierge-data-retention')")
    expect(migration).toContain("'20 18 * * *'")
    expect(migration).toContain("'select public.purge_expired_logs()'")
  })

  it('앱 역할에는 실행 권한을 주지 않는다', () => {
    expect(migration).toContain(
      'revoke all on function public.purge_expired_logs() from public, anon, authenticated',
    )
    expect(migration).not.toContain(
      'grant execute on function public.purge_expired_logs()',
    )
  })

  it('검증 SQL이 대기·실패 알림 보존과 권한 차단을 확인한다', () => {
    expect(sqlTest).toContain('retention_failed_old')
    expect(sqlTest).toContain('retention_pending_old')
    expect(sqlTest).toContain('insufficient_privilege')
    expect(sqlTest).toContain('rollback;')
  })
})
