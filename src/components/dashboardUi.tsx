import type { ReactNode } from 'react'

/**
 * 관리자 대시보드 공통 디자인 언어.
 * 미리보기(/master-preview)와 실제 마스터 화면(MasterPanel)이 같은
 * 통계 카드·상태 배지·섹션 카드·라벨-값 정렬을 쓰도록 한곳에 모았다.
 */

import type { Tone } from '../lib/dashboardTone'

export type { Tone }

const TONE_CLASSES: Record<Tone, string> = {
  neutral: 'bg-neutral-100 text-neutral-800 ring-neutral-300',
  info: 'bg-blue-50 text-blue-900 ring-blue-300',
  success: 'bg-emerald-50 text-emerald-900 ring-emerald-300',
  warning: 'bg-amber-50 text-amber-900 ring-amber-300',
  danger: 'bg-red-50 text-red-900 ring-red-300',
}

const TONE_DOT: Record<Tone, string> = {
  neutral: 'bg-neutral-500',
  info: 'bg-blue-600',
  success: 'bg-emerald-600',
  warning: 'bg-amber-500',
  danger: 'bg-red-600',
}

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] font-bold whitespace-nowrap ring-1 ring-inset ${TONE_CLASSES[tone]}`}
    >
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${TONE_DOT[tone]}`} />
      {children}
    </span>
  )
}

export function StatCard({
  label,
  value,
  hint,
  tone = 'neutral',
  onClick,
}: {
  label: string
  value: ReactNode
  hint?: string
  tone?: Tone
  onClick?: () => void
}) {
  const accent =
    tone === 'danger'
      ? 'border-red-300 bg-red-50'
      : tone === 'warning'
        ? 'border-amber-300 bg-amber-50'
        : 'border-neutral-200 bg-white'
  const body = (
    <>
      <p className="text-sm font-bold text-neutral-600">{label}</p>
      <p className="mt-1 text-3xl leading-none font-extrabold tracking-tight text-neutral-950 tabular-nums sm:text-4xl">
        {value}
      </p>
      {hint && <p className="mt-2 text-sm text-neutral-600">{hint}</p>}
    </>
  )
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`rounded-2xl border p-4 text-left shadow-sm transition-colors hover:border-neutral-400 sm:p-5 ${accent}`}
      >
        {body}
      </button>
    )
  }
  return <div className={`rounded-2xl border p-4 shadow-sm sm:p-5 ${accent}`}>{body}</div>
}

export function SectionCard({
  title,
  description,
  action,
  children,
  className = '',
}: {
  title: ReactNode
  description?: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-6 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-extrabold tracking-tight text-neutral-950 sm:text-xl">{title}</h2>
          {description && <p className="mt-1 text-sm leading-relaxed text-neutral-600">{description}</p>}
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  )
}

/** 라벨-값 한 줄. 모바일에서도 라벨 열이 고정돼 눈이 흔들리지 않는다. */
export function FieldRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-baseline gap-3 border-b border-neutral-100 py-2.5 last:border-b-0 sm:grid-cols-[10rem_minmax(0,1fr)]">
      <dt className="text-sm font-bold text-neutral-500">{label}</dt>
      <dd className="min-w-0 text-[15px] font-semibold break-all text-neutral-900">{children}</dd>
    </div>
  )
}

/** 표 머리글(데스크톱). 모바일에서는 행 안 라벨로 대체한다. */
export function TableHead({ columns }: { columns: string[] }) {
  return (
    <div
      aria-hidden="true"
      className="hidden gap-3 border-b-2 border-neutral-200 px-4 pb-2 text-[13px] font-extrabold tracking-wide text-neutral-500 uppercase sm:grid"
      style={{ gridTemplateColumns: 'minmax(0,2fr) minmax(0,0.9fr) minmax(0,0.7fr) minmax(0,0.9fr) minmax(0,0.9fr) minmax(0,1.1fr)' }}
    >
      {columns.map((column) => (
        <span key={column}>{column}</span>
      ))}
    </div>
  )
}

export const OPERATOR_GRID =
  'sm:grid-cols-[minmax(0,2fr)_minmax(0,0.9fr)_minmax(0,0.7fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,1.1fr)]'

export function CellLabel({ children }: { children: ReactNode }) {
  return <span className="mr-2 text-[13px] font-bold text-neutral-500 sm:hidden">{children}</span>
}
