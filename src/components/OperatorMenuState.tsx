import { Component, type ReactNode } from 'react'
import { useI18n } from '../lib/i18n'

/**
 * 운영자 메뉴의 빈 상태·로딩·오류 화면 모음.
 * 어떤 메뉴·상태에서도 빈 페이지가 되지 않게 본문 대신 보여준다.
 */

export function BackToSummaryButton({ onClick }: { onClick: () => void }) {
  const { t } = useI18n()
  return (
    <button
      type="button"
      onClick={onClick}
      className="mb-4 inline-flex min-h-11 items-center rounded-lg border border-neutral-300 bg-white px-3.5 py-2 text-sm font-bold text-neutral-800 shadow-sm hover:bg-neutral-100"
    >
      {t('opBackToSummary')}
    </button>
  )
}

/** 숙소 0개일 때: 등록 안내 + 내 숙소 메뉴로 가는 버튼 */
export function NoPropertyNotice({
  menuLabel,
  onRegister,
}: {
  menuLabel: string
  onRegister?: () => void
}) {
  const { t } = useI18n()
  return (
    <section className="rounded-2xl border border-dashed border-neutral-300 bg-white px-5 py-10 text-center shadow-sm">
      <h2 className="text-lg font-extrabold tracking-tight text-neutral-950 break-words">
        {t('opNoPropertyTitle')}
      </h2>
      <p className="mx-auto mt-2 max-w-md text-[15px] leading-relaxed text-neutral-600 break-words">
        {t('opNoPropertyBody', { menu: menuLabel })}
      </p>
      {onRegister && (
        <button
          type="button"
          onClick={onRegister}
          className="mt-5 min-h-11 rounded-lg bg-neutral-900 px-5 py-2.5 font-semibold text-white"
        >
          {t('opGoRegisterProperty')}
        </button>
      )}
    </section>
  )
}

/** 불러오기 실패: 오류 문구 + 재시도 버튼 */
export function MenuLoadError({
  detail,
  onRetry,
}: {
  detail?: string
  onRetry: () => void
}) {
  const { t } = useI18n()
  return (
    <section
      role="alert"
      className="rounded-2xl border border-red-200 bg-red-50 px-5 py-8 text-center shadow-sm"
    >
      <h2 className="text-lg font-extrabold tracking-tight text-red-950 break-words">
        {t('opLoadErrorTitle')}
      </h2>
      <p className="mx-auto mt-2 max-w-md text-[15px] leading-relaxed text-red-900 break-words">
        {t('opLoadErrorBody')}
      </p>
      {detail && (
        <p className="mx-auto mt-2 max-w-md text-sm text-red-800 break-words">{detail}</p>
      )}
      <button
        type="button"
        onClick={onRetry}
        className="mt-5 min-h-11 rounded-lg bg-neutral-900 px-5 py-2.5 font-semibold text-white"
      >
        {t('retry')}
      </button>
    </section>
  )
}

/** 메뉴 영역 로딩: 사이드바·상단 메뉴 바는 그대로 두고 본문 자리에만 표시 */
export function MenuLoading() {
  const { t } = useI18n()
  return (
    <div aria-busy="true" className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
      <div className="h-6 w-40 animate-pulse rounded bg-neutral-200" />
      <div className="mt-4 h-24 animate-pulse rounded-xl bg-neutral-100" />
      <p className="mt-3 text-sm font-semibold text-neutral-700">{t('loading')}</p>
    </div>
  )
}

/**
 * lazy 청크 로드 실패 등 메뉴 본문 렌더 오류를 잡아
 * 빈 화면 대신 새로고침 안내를 보여준다. 메뉴를 바꾸면 오류가 풀린다.
 */
export class MenuErrorBoundary extends Component<
  {
    resetKey: string
    title: string
    body: string
    reloadLabel: string
    children: ReactNode
  },
  { hasError: boolean; resetKey: string }
> {
  state = { hasError: false, resetKey: this.props.resetKey }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  static getDerivedStateFromProps(
    props: { resetKey: string },
    state: { hasError: boolean; resetKey: string },
  ) {
    if (props.resetKey !== state.resetKey) {
      return { hasError: false, resetKey: props.resetKey }
    }
    return null
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return (
      <section
        role="alert"
        className="rounded-2xl border border-red-200 bg-red-50 px-5 py-8 text-center shadow-sm"
      >
        <h2 className="text-lg font-extrabold tracking-tight text-red-950 break-words">
          {this.props.title}
        </h2>
        <p className="mx-auto mt-2 max-w-md text-[15px] leading-relaxed text-red-900 break-words">
          {this.props.body}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-5 min-h-11 rounded-lg bg-neutral-900 px-5 py-2.5 font-semibold text-white"
        >
          {this.props.reloadLabel}
        </button>
      </section>
    )
  }
}
