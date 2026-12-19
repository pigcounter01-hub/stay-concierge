import { useCallback, useEffect, useState } from 'react'
import {
  masterListAdmins,
  masterListMigrations,
  masterMarkMigration,
  masterSetAdminExpiry,
} from '../lib/api'
import {
  adminExpiryState,
  migrationNeedsAttention,
  type AdminAccount,
  type MigrationStatus,
} from '../lib/adminOps'
import { formatDateTime } from '../lib/format'
import { friendlyErrorMessage } from '../lib/friendlyError'
import { useI18n } from '../lib/i18n'
import { Badge, SectionCard } from './dashboardUi'

export function AdminAccountsPanel({ reason }: { reason: string }) {
  const { locale, t } = useI18n()
  const [admins, setAdmins] = useState<AdminAccount[]>([])
  const [dates, setDates] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const rows = await masterListAdmins()
      setAdmins(rows)
      setDates(Object.fromEntries(rows.map((r) => [r.id, r.expiresAt?.slice(0, 10) ?? ''])))
    } catch {
      setAdmins([])
    }
  }, [])
  useEffect(() => { void load() }, [load])

  async function save(admin: AdminAccount, clear: boolean) {
    if (reason.trim().length < 2) { setMessage(t('opsAdminReasonRequired')); return }
    setBusy(true)
    try {
      const date = dates[admin.id]
      await masterSetAdminExpiry({
        adminId: admin.id,
        expiresAt: clear || !date ? null : new Date(`${date}T23:59:59`).toISOString(),
        reason: reason.trim(),
      })
      setMessage(t('opsAdminExpirySaved'))
      await load()
    } catch (e) {
      setMessage(t('opsAdminExpiryFailed', { message: friendlyErrorMessage(e, locale) }))
    } finally { setBusy(false) }
  }

  if (admins.length === 0) return null
  return (
    <SectionCard title={t('opsAdminsTitle')}>
      <p className="text-sm text-neutral-600">{t('opsAdminsHint')}</p>
      {message && <p role="status" className="mt-2 text-sm font-semibold">{message}</p>}
      <ul className="mt-3 divide-y divide-neutral-200">
        {admins.map((admin) => (
          <li key={admin.id} className="py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-extrabold">{admin.email || admin.displayName || admin.id}</span>
              {adminExpiryState(admin.expiresAt) === 'soon' && <Badge tone="warning">{t('opsAdminExpiringSoon')}</Badge>}
              {!admin.expiresAt && <Badge tone="neutral">{t('opsAdminNoExpiry')}</Badge>}
            </div>
            <p className="mt-1 text-sm text-neutral-600">
              {t('opsAdminLastLogin')}: {admin.lastSignInAt ? formatDateTime(admin.lastSignInAt, locale) : t('opsAdminNeverLogin')}
              {admin.expiresAt ? ` · ${t('opsAdminExpiry')}: ${formatDateTime(admin.expiresAt, locale)}` : ''}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input type="date" aria-label={t('opsAdminExpiry')} value={dates[admin.id] ?? ''}
                onChange={(e) => setDates((prev) => ({ ...prev, [admin.id]: e.target.value }))}
                className="min-h-11 rounded-lg border border-neutral-300 px-3 py-2 text-[15px]" />
              <button type="button" disabled={busy} onClick={() => void save(admin, false)}
                className="min-h-11 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{t('opsAdminSaveExpiry')}</button>
              <button type="button" disabled={busy} onClick={() => void save(admin, true)}
                className="min-h-11 rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-bold disabled:opacity-50">{t('opsAdminClearExpiry')}</button>
            </div>
          </li>
        ))}
      </ul>
    </SectionCard>
  )
}

export function MigrationStatusPanel({ reason }: { reason: string }) {
  const { locale, t } = useI18n()
  const [rows, setRows] = useState<MigrationStatus[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try { setRows(await masterListMigrations()) } catch { setRows([]) }
  }, [])
  useEffect(() => { void load() }, [load])

  async function mark(row: MigrationStatus, status: MigrationStatus['status']) {
    if (reason.trim().length < 2) { setMessage(t('opsAdminReasonRequired')); return }
    setBusy(true)
    try {
      await masterMarkMigration({ version: row.version, status, errorMessage: status === 'failed' ? row.errorMessage : '', reason: reason.trim() })
      setMessage(t('opsMigrationSaved'))
      await load()
    } catch (e) {
      setMessage(t('opsMigrationSaveFailed', { message: friendlyErrorMessage(e, locale) }))
    } finally { setBusy(false) }
  }

  if (rows.length === 0) return null
  const attention = migrationNeedsAttention(rows)
  const label = (status: MigrationStatus['status']) =>
    status === 'applied' ? t('opsMigrationApplied') : status === 'failed' ? t('opsMigrationFailed') : t('opsMigrationPending')
  return (
    <SectionCard title={<span className="flex flex-wrap items-center gap-2">{t('opsMigrationsTitle')}{attention.length > 0 && <Badge tone="danger">{attention.length}</Badge>}</span>}>
      <p className="text-sm text-neutral-600">{t('opsMigrationsHint')}</p>
      {message && <p role="status" className="mt-2 text-sm font-semibold">{message}</p>}
      <ul className="mt-3 divide-y divide-neutral-200">
        {rows.map((row) => (
          <li key={row.version} className="py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-bold">{row.version}</span>
              <span className="min-w-0 flex-1 truncate text-sm">{row.description}</span>
              <Badge tone={row.status === 'applied' ? 'success' : row.status === 'failed' ? 'danger' : 'warning'}>{label(row.status)}</Badge>
            </div>
            {row.status !== 'applied' && (
              <>
                {row.errorMessage && <p className="mt-1 text-sm break-words text-red-800">{row.errorMessage}</p>}
                <p className="mt-1 text-sm text-neutral-600">{t('opsMigrationRerunGuide', { version: row.version })}</p>
                <button type="button" disabled={busy} onClick={() => void mark(row, 'applied')}
                  className="mt-2 min-h-11 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{t('opsMigrationMarkApplied')}</button>
              </>
            )}
            {row.status === 'applied' && (
              <button type="button" disabled={busy} onClick={() => void mark(row, 'failed')}
                className="mt-2 min-h-11 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-bold disabled:opacity-50">{t('opsMigrationMarkFailed')}</button>
            )}
          </li>
        ))}
      </ul>
    </SectionCard>
  )
}
