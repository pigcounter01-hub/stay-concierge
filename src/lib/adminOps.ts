export interface AdminAccount {
  id: string
  email: string
  displayName: string
  createdAt: string
  expiresAt: string | null
  lastSignInAt: string | null
}

export interface MigrationStatus {
  version: string
  description: string
  status: 'pending' | 'applied' | 'failed'
  errorMessage: string
  appliedAt: string | null
  updatedAt: string
}

export function adminExpiryState(
  expiresAt: string | null,
  now = new Date(),
): 'none' | 'active' | 'soon' | 'expired' {
  if (!expiresAt) return 'none'
  const at = new Date(expiresAt).getTime()
  if (Number.isNaN(at)) return 'none'
  if (at <= now.getTime()) return 'expired'
  if (at - now.getTime() <= 7 * 24 * 60 * 60 * 1000) return 'soon'
  return 'active'
}

/** 공유 추적 코드: 숙소명 워터마크와 함께 표시해 캡처 출처를 남긴다. */
export function shareTrackingLabel(name: string, shareCode?: string): string {
  const code = (shareCode ?? '').trim().toUpperCase()
  return code ? `${name} · ${code}` : name
}

export function migrationNeedsAttention(rows: MigrationStatus[]): MigrationStatus[] {
  return rows.filter((row) => row.status !== 'applied')
}
