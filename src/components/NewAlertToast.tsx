import { useEffect, useState } from 'react'
import { useI18n } from '../lib/i18n'
import { notifyBrowser, type NewAlertEvent } from './useNewAlerts'

/**
 * 새 알림 알람: 토스트로 알리고, 브라우저 알림 권한이 허용돼 있으면 함께 보낸다.
 * 권한 요청은 버튼을 눌렀을 때만 한다.
 */
export default function NewAlertToast<S extends string>({
  alert,
  menuLabel,
  onOpen,
  onDismiss,
}: {
  alert: NewAlertEvent<S> | null
  menuLabel: (section: S) => string
  onOpen: (section: S) => void
  onDismiss: () => void
}) {
  const { t } = useI18n()
  const [permission, setPermission] = useState<string>(() =>
    'Notification' in window ? Notification.permission : 'unsupported',
  )

  useEffect(() => {
    if (!alert) return
    notifyBrowser(
      t('newAlertAria', { count: alert.count }),
      t('newAlertToast', { menu: menuLabel(alert.section), count: alert.count }),
    )
    const timer = window.setTimeout(onDismiss, 12000)
    return () => window.clearTimeout(timer)
    // alert.key가 바뀔 때만 다시 알린다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alert?.key])

  if (!alert) return null
  return (
    <div
      role="alert"
      onClick={() => {
        onOpen(alert.section)
        onDismiss()
      }}
      className="fixed inset-x-4 bottom-24 z-50 flex cursor-pointer items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm font-semibold text-amber-950 shadow-xl sm:left-auto sm:right-6 sm:max-w-sm lg:bottom-4"
    >
      <div className="min-w-0 flex-1 break-words">
        <p>{t('newAlertToast', { menu: menuLabel(alert.section), count: alert.count })}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onOpen(alert.section)
              onDismiss()
            }}
            className="min-h-11 rounded-lg bg-neutral-900 px-3 py-1.5 text-sm font-bold text-white"
          >
            {t('newAlertOpen')}
          </button>
          {permission === 'default' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                void Notification.requestPermission().then(setPermission)
              }}
              className="min-h-11 rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-sm font-bold text-amber-950"
            >
              {t('browserNotifyEnable')}
            </button>
          )}
          {permission === 'denied' && (
            <span className="block w-full text-sm font-semibold text-amber-900">
              {t('browserNotifyDenied')}
            </span>
          )}
          {permission === 'unsupported' && (
            <span className="block w-full text-sm font-semibold text-amber-900">
              {t('browserNotifyUnsupported')}
            </span>
          )}
          {permission === 'granted' && (
            <span className="inline-flex min-h-11 items-center text-sm font-semibold text-amber-900">
              {t('browserNotifyOn')}
            </span>
          )}
        </div>
      </div>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onDismiss() }}
        aria-label={t('close')}
        className="min-h-11 shrink-0 rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-sm font-semibold"
      >
        {t('close')}
      </button>
    </div>
  )
}
