import { useState, type ReactNode } from 'react'
import { useI18n } from '../lib/i18n'
import { MASTER_MENUS, type MasterMenu } from '../lib/masterDashboard'
import Logo from './Logo'
import { useFocusTrap } from './useFocusTrap'

const MENU_LABEL_KEYS = {
  summary: 'dashMenuSummary',
  operators: 'dashMenuOperators',
  properties: 'dashMenuProperties',
  requests: 'dashMenuRequests',
  community: 'dashMenuCommunity',
  subscriptions: 'dashMenuSubscriptions',
  audit: 'dashMenuAudit',
  errors: 'dashMenuErrors',
} as const

const MENU_ICONS: Record<MasterMenu, string> = {
  summary: 'M4 5a1 1 0 011-1h4v6H5a1 1 0 01-1-1V5zm11-1h4a1 1 0 011 1v4h-6V5a1 1 0 011-1zM4 14h5v6H5a1 1 0 01-1-1v-5zm10 0h6v5a1 1 0 01-1 1h-5v-6z',
  operators:
    'M8 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zm8.5 0a3 3 0 10-2.4-5.9M2.5 20c.6-3 2.8-4.5 5.5-4.5S12.9 17 13.5 20M15.5 15.7c2.4.2 4.4 1.6 5 4.3',
  properties: 'M4 21V5a2 2 0 012-2h8a2 2 0 012 2v16M2 21h20M16 9h3a1 1 0 011 1v11M8 7h2m-2 4h2m-2 4h2m4-8h0m0 4h0m0 4h0',
  requests: 'M21 12a8 8 0 01-8 8H4l-1 1V12a8 8 0 018-8h2a8 8 0 018 8zM8 11h8M8 15h5',
  community:
    'M8 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zm8.5 0a3 3 0 10-2.4-5.9M2.5 20c.6-3 2.8-4.5 5.5-4.5S12.9 17 13.5 20M15.5 15.7c2.4.2 4.4 1.6 5 4.3',
  subscriptions: 'M3 8a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8zm0 3h18M7 15h4',
  audit: 'M6 3h9l4 4v14a1 1 0 01-1 1H6a1 1 0 01-1-1V4a1 1 0 011-1zm8 0v5h5M9 13h6M9 17h6',
  errors: 'M12 3L2.5 20h19L12 3zm0 7v4m0 3.5h0',
}

/**
 * 관리자 대시보드 공통 껍데기: 왼쪽 사이드바 메뉴 + 오른쪽 내용.
 * 모바일에서는 햄버거 버튼으로 여는 드로어로 바뀐다.
 * 미리보기와 실제 마스터 화면이 같은 구조를 쓴다.
 */
export default function MasterShell({
  menu,
  onMenu,
  counts,
  newCounts,
  title,
  children,
}: {
  menu: MasterMenu
  onMenu: (menu: MasterMenu) => void
  counts?: Partial<Record<MasterMenu, number>>
  /** 확인 전 새 항목 수. 있으면 메뉴 색이 바뀌고, 열면 원래색으로 돌아간다. */
  newCounts?: Partial<Record<MasterMenu, number>>
  title: string
  children: ReactNode
}) {
  const { t } = useI18n()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const drawerRef = useFocusTrap<HTMLDivElement>(drawerOpen, () =>
    setDrawerOpen(false),
  )

  function select(next: MasterMenu) {
    onMenu(next)
    setDrawerOpen(false)
  }

  const nav = (
    <nav aria-label={title} className="flex flex-col gap-1 p-3">
      {MASTER_MENUS.map((item) => {
        const active = menu === item
        const count = counts?.[item]
        const newCount = newCounts?.[item] ?? 0
        const hasNew = newCount > 0 && !active
        return (
          <button
            key={item}
            type="button"
            onClick={() => select(item)}
            aria-current={active ? 'page' : undefined}
            aria-label={
              hasNew
                ? `${t(MENU_LABEL_KEYS[item])} · ${t('newAlertAria', { count: newCount })}`
                : undefined
            }
            className={`flex min-h-11 items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-[15px] font-bold transition-colors ${
              active
                ? 'bg-neutral-900 text-white shadow-sm'
                : hasNew
                  ? 'bg-amber-100 text-amber-950 ring-1 ring-amber-300 hover:bg-amber-200'
                  : 'text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950'
            }`}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-5 w-5 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d={MENU_ICONS[item]} />
            </svg>
            <span className="min-w-0 flex-1 truncate">{t(MENU_LABEL_KEYS[item])}</span>
            {hasNew && (
              <span className="shrink-0 rounded-full bg-red-600 px-2 py-0.5 text-[13px] font-extrabold text-white tabular-nums">
                {t('newAlertBadge', { count: newCount })}
              </span>
            )}
            {typeof count === 'number' && count > 0 && (
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[13px] font-extrabold tabular-nums ${
                  active ? 'bg-white/20 text-white' : 'bg-neutral-100 text-neutral-700'
                }`}
              >
                {count}
              </span>
            )}
          </button>
        )
      })}
    </nav>
  )

  return (
    <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start lg:gap-6">
      {/* 데스크톱 사이드바 */}
      <aside className="sticky top-6 hidden rounded-2xl border border-neutral-200 bg-white shadow-sm lg:block">
        <div className="border-b border-neutral-100 px-5 pt-5 pb-4">
          <Logo size="sm" />
          <p className="mt-2 text-sm font-extrabold tracking-tight text-neutral-950">{title}</p>
        </div>
        {nav}
      </aside>

      <div className="min-w-0">
        {/* 모바일 상단 바 */}
        <div className="mb-4 flex items-center gap-3 lg:hidden">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label={t('dashMenuOpen')}
            aria-expanded={drawerOpen}
            className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-neutral-300 bg-white shadow-sm"
          >
            {Object.values(newCounts ?? {}).some((n) => (n ?? 0) > 0) && (
              <span aria-hidden="true" className="absolute -top-1 -right-1 h-3 w-3 rounded-full bg-red-600 ring-2 ring-white" />
            )}
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-6 w-6 text-neutral-900"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
          <p className="min-w-0 truncate text-lg font-extrabold tracking-tight text-neutral-950">
            {t(MENU_LABEL_KEYS[menu])}
          </p>
        </div>

        {children}
      </div>

      {/* 모바일 드로어 */}
      {drawerOpen && (
        <div ref={drawerRef} tabIndex={-1} className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label={title}>
          <button
            type="button"
            aria-label={t('dashMenuClose')}
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 h-full w-full bg-black/40"
          />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] overflow-y-auto bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-neutral-100 px-5 py-4">
              <div>
                <Logo size="sm" />
                <p className="mt-1 text-sm font-extrabold tracking-tight text-neutral-950">{title}</p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label={t('dashMenuClose')}
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-neutral-300 bg-white"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="h-5 w-5 text-neutral-900"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                >
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            {nav}
          </aside>
        </div>
      )}
    </div>
  )
}
