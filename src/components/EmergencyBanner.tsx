import { useI18n } from '../lib/i18n'

/**
 * 게스트 화면 하단 고정 119 안내.
 * 스크롤 위치와 무관하게 항상 보이게 fixed로 두고, 본문 쪽에는
 * 가려지지 않도록 아래 여백(pb-32 등)을 준다.
 */
export default function EmergencyBanner() {
  const { t } = useI18n()
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-red-200 bg-red-50/95 shadow-[0_-2px_12px_rgba(0,0,0,0.08)] backdrop-blur">
      <div className="mx-auto flex max-w-xl items-center gap-3 px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:px-5">
        <p className="min-w-0 flex-1 text-sm leading-snug font-semibold break-words text-red-900">
          <span className="font-extrabold">{t('edgeEmergencyTitle')}</span>{' '}
          {t('emergency')}
        </p>
        <a
          href="tel:119"
          aria-label={t('edgeEmergencyCall119')}
          className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-red-700 px-4 py-2 font-extrabold whitespace-nowrap text-white"
        >
          {t('edgeEmergencyCall119')}
        </a>
      </div>
    </div>
  )
}
