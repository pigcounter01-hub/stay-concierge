import { friendlyErrorMessage } from '../lib/friendlyError'
import { useEffect, useState, type FormEvent } from 'react'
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
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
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
    let cancelled = false
    fetchOperatorSettings(userId)
      .then((rows) => {
        if (!cancelled) setSettings(rows)
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setMessage(t('opsLoadFailed', { message: errorMessage(e, locale) }))
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // labels는 locale에 따라 바뀌지만 재조회할 필요는 없다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, userId])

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
      {message && <p className="mt-3 rounded-lg bg-neutral-100 p-3 text-sm">{message}</p>}
    </section>
  )
}
