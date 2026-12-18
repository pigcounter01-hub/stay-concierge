import { friendlyErrorMessage } from '../lib/friendlyError'
import Toast from './Toast'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  fetchOperatorSettings,
  saveOperatorSettings,
  type OperatorSettings as Settings,
} from '../lib/api'
import { validateNotificationEmail } from '../lib/notifications'
import { useI18n } from '../lib/i18n'

const DEMO_SETTINGS_KEY = 'stay-concierge-demo-settings'

const errorMessage = friendlyErrorMessage


/** 운영자 알림 설정: 새 요청 이메일 받을 주소와 켜기/끄기 */
export default function OperatorSettings({
  userId,
  demo,
}: {
  userId: string
  demo: boolean
}) {
  const { locale, t } = useI18n()
  const [settings, setSettings] = useState<Settings>({
    notificationEmail: '',
    emailNotificationsEnabled: true,
  })
  const [loading, setLoading] = useState(!demo)
  const [loadFailed, setLoadFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const reload = useCallback(async (showLoading = false) => {
    if (demo) {
      try {
        const saved = JSON.parse(
          localStorage.getItem(DEMO_SETTINGS_KEY) ?? 'null',
        ) as Settings | null
        if (saved) setSettings(saved)
      } catch {
        // 데모 저장값이 깨졌으면 기본값 사용
      }
      return
    }
    if (showLoading) {
      setLoading(true)
      setLoadFailed(false)
    }
    try {
      setSettings(await fetchOperatorSettings(userId))
      setLoadFailed(false)
      setMessage('')
    } catch (e) {
      setLoadFailed(true)
      setMessage(t('opsLoadFailed', { message: errorMessage(e, locale) }))
    } finally {
      setLoading(false)
    }
    // labels는 locale에 따라 바뀌지만 재조회할 필요는 없다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, userId])

  useEffect(() => {
    void reload()
  }, [reload])

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (settings.emailNotificationsEnabled) {
      const error = validateNotificationEmail(settings.notificationEmail, locale)
      if (error) {
        setMessage(
          settings.notificationEmail.trim()
            ? t('opsEmailInvalid')
            : t('opsEmailRequired'),
        )
        return
      }
    }
    setBusy(true)
    setMessage('')
    setLoadFailed(false)
    try {
      const saved = demo
        ? settings
        : await saveOperatorSettings(userId, settings)
      if (demo) localStorage.setItem(DEMO_SETTINGS_KEY, JSON.stringify(saved))
      setSettings(saved)
      setMessage(t('opsSaved'))
    } catch (err) {
      setMessage(t('opsSaveFailed', { message: errorMessage(err, locale) }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-6 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-extrabold tracking-tight text-neutral-950">{t('opsTitle')}</h2>
      <p className="mt-1 text-sm text-neutral-600">{t('opsIntro')}</p>
      {loading && <p className="mt-3 text-sm text-neutral-600">{t('opsLoading')}</p>}
      <form onSubmit={handleSave} className="mt-3 space-y-3">
        <input
          type="email"
          value={settings.notificationEmail}
          onChange={(e) =>
            setSettings((prev) => ({ ...prev, notificationEmail: e.target.value }))
          }
          placeholder={t('opsEmailPlaceholder')}
          className="w-full rounded-lg border p-3"
        />
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={settings.emailNotificationsEnabled}
            onChange={(e) =>
              setSettings((prev) => ({
                ...prev,
                emailNotificationsEnabled: e.target.checked,
              }))
            }
            className="mt-0.5"
          />
          {t('opsEmailOptIn')}
        </label>
        <button
          disabled={busy}
          className="rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50"
        >
          {busy ? t('opsSaving') : t('opsSaveSettings')}
        </button>
      </form>
      {/* 위쪽에만 뜨면 아래 목록에서 누른 결과를 못 봐 하단 토스트로 보여준다 */}
      <Toast message={message} onClose={() => setMessage('')}>
        {loadFailed ? (
          <button
            type="button"
            onClick={() => void reload(true)}
            className="mt-2 min-h-11 rounded-lg border border-white/40 px-3.5 py-2 font-semibold"
          >
            {t('retry')}
          </button>
        ) : undefined}
      </Toast>
    </section>
  )
}
