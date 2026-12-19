import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  adminExpiryState,
  migrationNeedsAttention,
  shareTrackingLabel,
} from './adminOps'

const now = new Date('2026-12-19T12:00:00Z')

describe('admin expiry', () => {
  it('classifies expiry states', () => {
    expect(adminExpiryState(null, now)).toBe('none')
    expect(adminExpiryState('2026-12-18T00:00:00Z', now)).toBe('expired')
    expect(adminExpiryState('2026-12-22T00:00:00Z', now)).toBe('soon')
    expect(adminExpiryState('2027-06-01T00:00:00Z', now)).toBe('active')
  })
})

describe('qr sharing', () => {
  it('builds watermark tracking label', () => {
    expect(shareTrackingLabel('한강스테이', 'ab12cd34')).toBe('한강스테이 · AB12CD34')
    expect(shareTrackingLabel('한강스테이')).toBe('한강스테이')
  })
})

describe('migration status', () => {
  it('lists rows needing attention', () => {
    const rows = [
      { version: '1', description: '', status: 'applied' as const, errorMessage: '', appliedAt: null, updatedAt: '' },
      { version: '2', description: '', status: 'failed' as const, errorMessage: 'x', appliedAt: null, updatedAt: '' },
    ]
    expect(migrationNeedsAttention(rows).map((r) => r.version)).toEqual(['2'])
  })

  it('migration enforces expiry, qr reissue and status table', () => {
    const sql = readFileSync(
      new URL('../../supabase/migrations/20261219100000_admin_expiry_qr_migration_status.sql', import.meta.url),
      'utf8',
    )
    expect(sql).toContain('master_expires_at')
    expect(sql).toContain('master_auto_revoke')
    expect(sql).toContain('expire_masters')
    expect(sql).toContain("guide_visibility = 'public'")
    expect(sql).toContain('reissue_property_qr')
    expect(sql).toContain('migration_status')
    expect(sql).toContain('master_list_migrations')
  })
})
