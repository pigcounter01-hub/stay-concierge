import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// 청소 완료 알림 마이그레이션(20261219000000) 회귀 방지.
// 실제 DB 검증은 supabase/tests/cleaning_notification_test.sql이 맡고,
// 여기서는 핵심 조각이 빠지지 않았는지 텍스트로 확인한다.

const api = readFileSync(new URL('./api.ts', import.meta.url), 'utf8')
const migration = readFileSync(
  new URL(
    '../../supabase/migrations/20261219000000_cleaning_notification.sql',
    import.meta.url,
  ),
  'utf8',
)

describe('청소 완료 알림 마이그레이션', () => {
  it('알림 로그에 청소 출처와 중복 방지 인덱스를 추가한다', () => {
    expect(migration).toContain('add column if not exists cleaning_job_id')
    expect(migration).toContain('notification_logs_cleaning_unique_idx')
    expect(migration).toContain('(cleaning_job_id is not null)::integer')
  })

  it('완료 제출 시 알림을 기록하고 재제출이면 pending으로 되돌린다', () => {
    expect(migration).toContain("'cleaning_submitted', 'email', 'pending'")
    expect(migration).toContain(
      "where public.notification_logs.status in ('sent', 'failed')",
    )
  })

  it('claim·재발송·조회 정책이 청소 알림을 포함한다', () => {
    expect(migration).toContain("when cl.event_type = 'cleaning_submitted'")
    expect(migration).toContain('left join public.cleaning_jobs cj')
    expect(migration).toContain('where cj.id = cleaning_job_id')
  })

  it('마이그레이션 적용 전에도 알림 목록 조회가 깨지지 않는다', () => {
    expect(api).toContain('NOTIFICATION_LOG_COLUMNS_LEGACY')
    expect(api).toContain('NOTIFICATION_LOG_COLUMNS_LEGACY,')
  })

  it('알림 본문에 담당자 연락처를 넣지 않는다', () => {
    expect(migration).not.toContain('assignee_contact')
  })

  it('claim은 service_role 전용, 재발송은 로그인 사용자만 가능하다', () => {
    expect(migration).toContain(
      'grant execute on function public.claim_pending_notifications(integer) to service_role',
    )
    expect(migration).toContain(
      'grant execute on function public.retry_notification(uuid, text) to authenticated',
    )
  })
})
