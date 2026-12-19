import { useState } from 'react'
import { useI18n } from '../lib/i18n'
import {
  BRANCH_ALL,
  BRANCH_UNASSIGNED,
  sortBranches,
  type Branch,
  type BranchFilter,
} from '../lib/branches'
import type { Property } from '../lib/properties'
import { SectionCard } from './dashboardUi'

const chipClass = (active: boolean) =>
  `min-h-11 shrink-0 rounded-full px-3 py-1.5 text-sm font-bold ${
    active
      ? 'bg-neutral-900 text-white'
      : 'border border-neutral-300 bg-white text-neutral-700'
  }`

/** 지점 필터 칩. 숙소·도움 요청·청소 메뉴에서 같은 필터를 쓴다. */
export function BranchFilterBar({
  branches,
  properties,
  value,
  onChange,
}: {
  branches: Branch[]
  properties: Property[]
  value: BranchFilter
  onChange: (filter: BranchFilter) => void
}) {
  const { t } = useI18n()
  if (branches.length === 0) return null
  const unassigned = properties.filter((p) => !p.branchId).length
  return (
    <div
      className="mb-4 flex gap-2 overflow-x-auto pb-1"
      role="group"
      aria-label={t('brnTitle')}
    >
      <button
        type="button"
        aria-pressed={value === BRANCH_ALL}
        onClick={() => onChange(BRANCH_ALL)}
        className={chipClass(value === BRANCH_ALL)}
      >
        {t('brnAll')} · {properties.length}
      </button>
      {sortBranches(branches).map((branch) => (
        <button
          key={branch.id}
          type="button"
          aria-pressed={value === branch.id}
          onClick={() => onChange(branch.id)}
          className={chipClass(value === branch.id)}
        >
          {branch.name} ·{' '}
          {properties.filter((p) => p.branchId === branch.id).length}
        </button>
      ))}
      {unassigned > 0 && (
        <button
          type="button"
          aria-pressed={value === BRANCH_UNASSIGNED}
          onClick={() => onChange(BRANCH_UNASSIGNED)}
          className={chipClass(value === BRANCH_UNASSIGNED)}
        >
          {t('brnUnassigned')} · {unassigned}
        </button>
      )}
    </div>
  )
}

/** 지점 생성·이름 변경·순서·삭제 관리 카드(내 숙소 메뉴). */
export default function BranchManager({
  branches,
  properties,
  busy,
  onCreate,
  onRename,
  onMove,
  onDelete,
}: {
  branches: Branch[]
  properties: Property[]
  busy: boolean
  onCreate: (name: string) => Promise<boolean>
  onRename: (branch: Branch, name: string) => Promise<boolean>
  onMove: (branch: Branch, direction: -1 | 1) => void
  onDelete: (branch: Branch) => void
}) {
  const { t } = useI18n()
  const [newName, setNewName] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const sorted = sortBranches(branches)

  return (
    <SectionCard title={t('brnTitle')}>
      <p className="text-sm leading-relaxed text-neutral-600">{t('brnIntro')}</p>
      <ul className="mt-3 space-y-2">
        {sorted.map((branch, index) => (
          <li
            key={branch.id}
            className="flex flex-wrap items-center gap-2 rounded-xl border border-neutral-200 px-3 py-2"
          >
            {editingId === branch.id ? (
              <>
                <input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  aria-label={t('brnFieldBranch')}
                  className="min-h-11 min-w-0 flex-1 rounded-lg border p-2"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    void onRename(branch, editName).then((ok) => {
                      if (ok) setEditingId(null)
                    })
                  }}
                  className="min-h-11 rounded-lg bg-neutral-900 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {t('saveChanges')}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="min-h-11 rounded-lg border px-3 py-1.5 text-sm"
                >
                  {t('cancel')}
                </button>
              </>
            ) : (
              <>
                <span className="min-w-0 flex-1">
                  <span className="font-bold break-words">{branch.name}</span>
                  {branch.isDefault && (
                    <span className="ml-2 rounded-full bg-neutral-900 px-2 py-0.5 text-xs font-semibold text-white">
                      {t('brnDefaultBadge')}
                    </span>
                  )}
                  <span className="ml-2 text-sm text-neutral-600">
                    {t('brnPropertyCount', {
                      count: properties.filter((p) => p.branchId === branch.id)
                        .length,
                    })}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={busy || index === 0}
                  onClick={() => onMove(branch, -1)}
                  aria-label={`${branch.name} ${t('brnMoveUp')}`}
                  className="min-h-11 rounded-lg border px-2 py-1.5 text-sm disabled:opacity-40"
                >
                  ↑
                </button>
                <button
                  type="button"
                  disabled={busy || index === sorted.length - 1}
                  onClick={() => onMove(branch, 1)}
                  aria-label={`${branch.name} ${t('brnMoveDown')}`}
                  className="min-h-11 rounded-lg border px-2 py-1.5 text-sm disabled:opacity-40"
                >
                  ↓
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setEditingId(branch.id)
                    setEditName(branch.name)
                  }}
                  className="min-h-11 rounded-lg border px-3 py-1.5 text-sm disabled:opacity-50"
                >
                  {t('brnRename')}
                </button>
                <button
                  type="button"
                  disabled={busy || branch.isDefault}
                  title={branch.isDefault ? t('brnDeleteDefaultBlocked') : undefined}
                  onClick={() => onDelete(branch)}
                  className="min-h-11 rounded-lg border px-3 py-1.5 text-sm text-red-700 disabled:opacity-40"
                >
                  {t('brnDelete')}
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void onCreate(newName).then((ok) => {
            if (ok) setNewName('')
          })
        }}
      >
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder={t('brnNamePlaceholder')}
          aria-label={t('brnFieldBranch')}
          className="min-h-11 min-w-0 flex-1 rounded-lg border p-3"
        />
        <button
          type="submit"
          disabled={busy}
          className="min-h-11 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50"
        >
          + {t('brnAdd')}
        </button>
      </form>
    </SectionCard>
  )
}
