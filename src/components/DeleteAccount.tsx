import { friendlyErrorMessage } from '../lib/friendlyError'
import { useState, type FormEvent } from 'react'
import { DELETE_CONFIRMATION_TEXT, validateDeleteConfirmation } from '../lib/auth'
import {
  DEMO_ACCESS_KEY,
  DEMO_CONTENTS_KEY,
  DEMO_PROPERTIES_KEY,
} from '../lib/demoGuide'
import { DEMO_REQUESTS_KEY } from '../lib/demoRequests'
import { DEMO_CHECKOUT_KEY, DEMO_FEEDBACK_KEY } from '../lib/demoCheckout'
import type { Role } from '../lib/master'
import { supabase } from '../lib/supabase'
import { useI18n } from '../lib/i18n'
import PasswordInput from './PasswordInput'


/**
 * 회원 탈퇴: 비밀번호 재확인과 '탈퇴' 입력 후 서버 함수(delete-account)가
 * 숙소·안내·요청·사진·설정·구독·프로필과 auth 계정을 삭제한다.
 * auth 계정 삭제는 service role이 필요해 클라이언트만으로는 할 수 없으므로,
 * Edge Function이 배포되지 않은 환경에서는 완료되지 않음을 화면에 명시한다.
 * 마스터 계정은 감사 로그 작성 이력 보호를 위해 탈퇴할 수 없다.
 */
export default function DeleteAccount({
  email,
  demo,
  role,
  onDeleted,
}: {
  email: string
  demo: boolean
  role: Role | null
  onDeleted: () => void
}) {
  const { locale, t } = useI18n()
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleDelete(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const confirmError = validateDeleteConfirmation(confirmation)
    if (confirmError) {
      setMessage(t('delConfirmError', { text: DELETE_CONFIRMATION_TEXT }))
      return
    }
    if (demo) {
      // 데모 모드에는 서버 계정이 없어 브라우저에 저장된 데모 데이터만 지운다.
      for (const key of [
        DEMO_PROPERTIES_KEY,
        DEMO_CONTENTS_KEY,
        DEMO_ACCESS_KEY,
        DEMO_REQUESTS_KEY,
        DEMO_CHECKOUT_KEY,
        DEMO_FEEDBACK_KEY,
        'stay-concierge-demo-settings',
        'stay-concierge-onboarding-dismissed',
      ]) {
        localStorage.removeItem(key)
      }
      onDeleted()
      return
    }
    if (!supabase) {
      setMessage(t('delSupabaseNotConnected'))
      return
    }
    if (!password) {
      setMessage(t('delPasswordRequired'))
      return
    }
    setBusy(true)
    setMessage('')
    try {
      // 비밀번호 재확인: 틀리면 탈퇴를 진행하지 않는다.
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      })
      if (signInError) {
        setMessage(t('delPasswordMismatch'))
        return
      }
      const { error } = await supabase.functions.invoke('delete-account', {
        body: { confirmation: DELETE_CONFIRMATION_TEXT },
      })
      if (error) {
        setMessage(t('delDeleteFailedWithHint', { message: friendlyErrorMessage(error, locale) }))
        return
      }
      onDeleted()
    } catch (err) {
      setMessage(
        t('delDeleteFailed', { message: friendlyErrorMessage(err, locale) }),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-6 rounded-xl border border-red-200 p-4">
      <h2 className="font-bold text-red-800">{t('delTitle')}</h2>
      {role === 'master' ? (
        <p className="mt-1 text-sm text-neutral-600">{t('delMasterNotice')}</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-neutral-600">{t('delWarning')}</p>
          <p className="mt-1 text-sm text-neutral-600">
            {t('delServerFunctionNotice')}
          </p>
          {!open ? (
            <button
              onClick={() => setOpen(true)}
              className="mt-3 rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700"
            >
              {t('delDeleteButton')}
            </button>
          ) : (
            <form onSubmit={handleDelete} className="mt-3 space-y-3">
              {!demo && (
                <PasswordInput
                  value={password}
                  autoComplete="current-password"
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t('delPasswordPlaceholder')}
                  className="w-full rounded-lg border p-3"
                />
              )}
              <input
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
                placeholder={t('delConfirmationPlaceholder', { text: DELETE_CONFIRMATION_TEXT })}
                aria-label={t('delConfirmationPlaceholder', { text: DELETE_CONFIRMATION_TEXT })}
                className="w-full rounded-lg border p-3"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  disabled={busy}
                  className="rounded-lg bg-red-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
                >
                  {busy ? t('delDeleting') : t('delDeleteAll')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false)
                    setPassword('')
                    setConfirmation('')
                    setMessage('')
                  }}
                  className="rounded-lg border px-4 py-2"
                >
                  {t('delCancel')}
                </button>
              </div>
            </form>
          )}
          {message && (
            <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">{message}</p>
          )}
        </>
      )}
    </section>
  )
}
