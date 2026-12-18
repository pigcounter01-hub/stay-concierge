import { useEffect, type ReactNode } from 'react'
import { useI18n } from '../lib/i18n'

/**
 * 화면 어디에서 눌렀든 결과가 보이게 하는 하단 고정 알림.
 * 페이지 위쪽에만 뜨는 메시지는 목록 아래에서 누르면 안 보인다.
 * 재시도 버튼 같은 액션이 있으면 자동으로 사라지지 않는다.
 */
export default function Toast({
  message,
  onClose,
  children,
}: {
  message: string
  onClose: () => void
  children?: ReactNode
}) {
  const { t } = useI18n()
  const hasAction = Boolean(children)

  useEffect(() => {
    if (!message || hasAction) return
    const timer = window.setTimeout(onClose, 8000)
    return () => window.clearTimeout(timer)
  }, [message, hasAction, onClose])

  if (!message) return null
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-4 bottom-24 z-50 lg:bottom-4 flex items-start gap-3 rounded-xl bg-neutral-900 p-4 text-sm font-semibold text-white shadow-xl sm:left-auto sm:right-6 sm:max-w-sm"
    >
      <div className="min-w-0 flex-1 break-words">
        <p>{message}</p>
        {children}
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label={t('close')}
        className="min-h-11 shrink-0 rounded-lg border border-white/40 px-3 py-1.5 text-sm font-semibold"
      >
        {t('close')}
      </button>
    </div>
  )
}
