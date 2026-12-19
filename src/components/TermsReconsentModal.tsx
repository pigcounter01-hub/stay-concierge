import { useState } from 'react'
import { PRIVACY_VERSION, TERMS_VERSION } from '../lib/auth'
import { PRIVACY_SECTIONS, TERMS_SECTIONS } from '../lib/legal'
import { acceptTerms } from '../lib/api'
import { friendlyErrorMessage } from '../lib/friendlyError'
import { useI18n } from '../lib/i18n'
import { useFocusTrap } from './useFocusTrap'

/**
 * 약관 버전이 바뀐 뒤 로그인하면 다시 동의를 받는 모달.
 * 동의하면 accept_terms RPC로 현재 버전을 기록한다.
 * 동의하지 않으려면 로그아웃할 수 있다.
 */
export default function TermsReconsentModal({
  onDone,
  onLogout,
}: {
  onDone: () => void
  onLogout: () => void
}) {
  const { locale, t } = useI18n()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const trapRef = useFocusTrap<HTMLDivElement>(true, () => undefined)

  async function handleAgree() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await acceptTerms({
        termsVersion: TERMS_VERSION,
        privacyVersion: PRIVACY_VERSION,
      })
      onDone()
    } catch (e) {
      setError(
        t('edgeTermsReconsentFailed', {
          message: friendlyErrorMessage(e, locale),
        }),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-5">
      <div
        ref={trapRef}
        tabIndex={-1}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="terms-reconsent-title"
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl"
      >
        <h2 id="terms-reconsent-title" className="text-lg font-extrabold">
          {t('edgeTermsReconsentTitle')}
        </h2>
        <p className="mt-2 text-sm leading-relaxed break-words text-neutral-700">
          {t('edgeTermsReconsentBody')}
        </p>
        <p className="mt-2 text-xs text-neutral-500">
          {t('versionLabel', { version: TERMS_VERSION })} ·{' '}
          {t('legalDraftNotice')} {t('legalKoreanOriginal')}
        </p>

        <div className="mt-4 max-h-72 space-y-4 overflow-y-auto rounded-xl border border-neutral-200 p-4 text-sm">
          <h3 className="font-extrabold">{t('termsTitle')}</h3>
          {TERMS_SECTIONS.map((section) => (
            <section key={section.title}>
              <h4 className="font-bold">{section.title}</h4>
              {section.body.map((paragraph) => (
                <p key={paragraph} className="mt-1 break-words text-neutral-700">
                  {paragraph}
                </p>
              ))}
            </section>
          ))}
          <h3 className="font-extrabold">{t('privacyTitle')}</h3>
          {PRIVACY_SECTIONS.map((section) => (
            <section key={section.title}>
              <h4 className="font-bold">{section.title}</h4>
              {section.body.map((paragraph) => (
                <p key={paragraph} className="mt-1 break-words text-neutral-700">
                  {paragraph}
                </p>
              ))}
            </section>
          ))}
        </div>

        {error && (
          <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm break-words text-red-800">
            {error}
          </p>
        )}
        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => void handleAgree()}
            disabled={busy}
            className="min-h-11 w-full rounded-lg bg-neutral-900 p-3 font-bold text-white disabled:opacity-50"
          >
            {busy ? t('processing') : t('edgeTermsReconsentAgree')}
          </button>
          <button
            type="button"
            onClick={onLogout}
            disabled={busy}
            className="min-h-11 w-full rounded-lg border p-3 font-semibold disabled:opacity-50"
          >
            {t('logout')}
          </button>
        </div>
      </div>
    </div>
  )
}
