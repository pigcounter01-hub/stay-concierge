import type { ReactNode } from 'react'
import { useI18n } from '../lib/i18n'
import { OPERATOR_MENUS, type OperatorMenu } from '../lib/operatorMenu'
import Logo from './Logo'

export { OPERATOR_MENUS, type OperatorMenu }

export const OPERATOR_MENU_LABEL_KEYS = {
  summary: 'opMenuSummary',
  properties: 'opMenuProperties',
  requests: 'opMenuRequests',
  community: 'opMenuCommunity',
  checkout: 'opMenuCheckout',
  cleaning: 'opMenuCleaning',
  extras: 'opMenuExtras',
  settings: 'opMenuSettings',
} as const

const MENU_ICONS: Record<OperatorMenu, string> = {
  summary:
    'M4 5a1 1 0 011-1h4v6H5a1 1 0 01-1-1V5zm11-1h4a1 1 0 011 1v4h-6V5a1 1 0 011-1zM4 14h5v6H5a1 1 0 01-1-1v-5zm10 0h6v5a1 1 0 01-1 1h-5v-6z',
  properties:
    'M4 21V5a2 2 0 012-2h8a2 2 0 012 2v16M2 21h20M16 9h3a1 1 0 011 1v11M8 7h2m-2 4h2m-2 4h2',
  requests: 'M21 12a8 8 0 01-8 8H4l-1 1V12a8 8 0 018-8h2a8 8 0 018 8zM8 11h8M8 15h5',
  community:
    'M8 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zm8.5 0a3 3 0 10-2.4-5.9M2.5 20c.6-3 2.8-4.5 5.5-4.5S12.9 17 13.5 20M15.5 15.7c2.4.2 4.4 1.6 5 4.3',
  checkout: 'M9 12l2 2 4-4m5 2a9 9 0 11-18 0 9 9 0 0118 0z',
  cleaning:
    'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15zM5 15l.6 1.6L7.2 17.2l-1.6.6L5 19.4l-.6-1.6L2.8 17.2l1.6-.6L5 15z',
  extras:
    'M12 21s-7-5.3-7-11a7 7 0 1114 0c0 5.7-7 11-7 11zm0-8.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
  settings:
    'M12 15a3 3 0 100-6 3 3 0 000 6zm7.4 3a8.2 8.2 0 01-1.7 1L16 21.5a8.4 8.4 0 01-2.5.5L12.6 19a7 7 0 01-1.2 0L10.5 22a8.4 8.4 0 01-2.5-.5L6.3 19a8.2 8.2 0 01-1.7-1L2.5 16.5a8.4 8.4 0 01-.5-2.5L5 13.1a7 7 0 010-2.2L2 10a8.4 8.4 0 01.5-2.5L4.6 6a8.2 8.2 0 011.7-1L8 2.5a8.4 8.4 0 012.5-.5L11.4 5a7 7 0 011.2 0l.9-3a8.4 8.4 0 012.5.5L17.7 5a8.2 8.2 0 011.7 1l2.1 1.5a8.4 8.4 0 01.5 2.5l-3 .9a7 7 0 010 2.2l3 .9a8.4 8.4 0 01-.5 2.5L19.4 18z',
}

function MenuIcon({ menu, className }: { menu: OperatorMenu; className: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={MENU_ICONS[menu]} />
    </svg>
  )
}

/**
 * 운영자 대시보드 껍데기.
 * 데스크톱은 왼쪽 사이드바, 모바일은 하단 탭으로 메뉴를 오간다.
 * 배지는 미처리 건수처럼 주의가 필요한 숫자만 표시한다.
 */
export default function OperatorShell({
  menu,
  onMenu,
  counts,
  newCounts,
  title,
  children,
}: {
  menu: OperatorMenu
  onMenu: (menu: OperatorMenu) => void
  counts?: Partial<Record<OperatorMenu, number>>
  /** 확인 전 새 항목 수. 있으면 메뉴 색이 바뀌고, 열면 원래색으로 돌아간다. */
  newCounts?: Partial<Record<OperatorMenu, number>>
  title: string
  children: ReactNode
}) {
  const { t } = useI18n()

  return (
    <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start lg:gap-6">
      <aside className="sticky top-6 hidden rounded-2xl border border-neutral-200 bg-white shadow-sm lg:block">
        <div className="border-b border-neutral-100 px-5 pt-5 pb-4">
          <Logo size="sm" />
          <p className="mt-2 text-sm font-extrabold tracking-tight text-neutral-950">
            {t('opShellTitle')}
          </p>
        </div>
        <nav aria-label={title} className="flex flex-col gap-1 p-3">
          {OPERATOR_MENUS.map((item) => {
            const active = menu === item
            const count = counts?.[item]
            const newCount = newCounts?.[item] ?? 0
            const hasNew = newCount > 0 && !active
            return (
              <button
                key={item}
                type="button"
                onClick={() => onMenu(item)}
                aria-current={active ? 'page' : undefined}
                aria-label={
                  hasNew
                    ? `${t(OPERATOR_MENU_LABEL_KEYS[item])} · ${t('newAlertAria', { count: newCount })}`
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
                <MenuIcon menu={item} className="h-5 w-5 shrink-0" />
                <span className="min-w-0 flex-1 leading-snug">{t(OPERATOR_MENU_LABEL_KEYS[item])}</span>
                {hasNew && (
                  <span className="shrink-0 rounded-full bg-red-600 px-2 py-0.5 text-[13px] font-extrabold text-white tabular-nums">
                    {t('newAlertBadge', { count: newCount })}
                  </span>
                )}
                {typeof count === 'number' && count > 0 && (
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[13px] font-extrabold tabular-nums ${
                      active ? 'bg-red-500 text-white' : 'bg-red-50 text-red-800'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            )
          })}
        </nav>
      </aside>

      <div className="min-w-0 pb-24 lg:pb-0">{children}</div>

      {/* 모바일 하단 탭 */}
      <nav
        aria-label={title}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-neutral-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        <div className="mx-auto grid max-w-xl grid-cols-8">
          {OPERATOR_MENUS.map((item) => {
            const active = menu === item
            const count = counts?.[item]
            const newCount = newCounts?.[item] ?? 0
            const hasNew = newCount > 0 && !active
            return (
              <button
                key={item}
                type="button"
                onClick={() => onMenu(item)}
                aria-current={active ? 'page' : undefined}
                aria-label={
                  hasNew
                    ? `${t(OPERATOR_MENU_LABEL_KEYS[item])} · ${t('newAlertAria', { count: newCount })}`
                    : undefined
                }
                className={`relative flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[10px] font-bold transition-colors ${
                  active
                    ? 'text-neutral-950'
                    : hasNew
                      ? 'bg-amber-100 text-amber-950'
                      : 'text-neutral-500'
                }`}
              >
                <span className="relative">
                  <MenuIcon menu={item} className="h-6 w-6" />
                  {hasNew ? (
                    <span className="absolute -top-1.5 -right-3.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-extrabold text-white tabular-nums">
                      {t('newAlertBadge', { count: newCount > 99 ? '99+' : newCount })}
                    </span>
                  ) : (
                    typeof count === 'number' &&
                    count > 0 && (
                      <span className="absolute -top-1.5 -right-2.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-extrabold text-white tabular-nums">
                        {count > 99 ? '99+' : count}
                      </span>
                    )
                  )}
                </span>
                <span className="w-full text-center leading-tight break-keep">
                  {t(OPERATOR_MENU_LABEL_KEYS[item])}
                </span>
                {active && (
                  <span aria-hidden="true" className="absolute inset-x-3 top-0 h-0.5 rounded-full bg-neutral-900" />
                )}
              </button>
            )
          })}
        </div>
      </nav>
    </div>
  )
}
