import { friendlyErrorMessage } from '../lib/friendlyError'
import { useEffect, useState, type FormEvent } from 'react'
import {
  fetchOperatorSettings,
  saveOperatorSettings,
  type OperatorSettings as Settings,
} from '../lib/api'
import { validateNotificationEmail } from '../lib/notifications'
import { useI18n, type Locale } from '../lib/i18n'

const DEMO_SETTINGS_KEY = 'stay-concierge-demo-settings'

const errorMessage = friendlyErrorMessage

const LABELS: Record<
  Locale,
  {
    loadFailed: (message: string) => string
    saved: string
    saveFailed: (message: string) => string
    emailRequired: string
    emailInvalid: string
    title: string
    intro: string
    loading: string
    emailPlaceholder: string
    emailOptIn: string
    saving: string
    saveSettings: string
  }
> = {
  ko: {
    loadFailed: (message) =>
      `알림 설정을 불러오지 못했어요. 4주차 마이그레이션 적용 전이면 정상입니다: ${message}`,
    saved: '알림 설정을 저장했어요.',
    saveFailed: (message) => `저장하지 못했어요: ${message}`,
    emailRequired: '알림 받을 이메일을 입력해 주세요.',
    emailInvalid: '이메일 형식이 올바르지 않습니다.',
    title: '알림 설정',
    intro:
      '새 도움 요청이 접수되면 아래 이메일로 알려드립니다. 파일럿은 이메일, 이후 SMS로 전환할 예정이에요. 긴급 상황은 메일만 믿지 마세요.',
    loading: '불러오는 중…',
    emailPlaceholder: '알림 받을 이메일',
    emailOptIn: '이메일 알림 받기',
    saving: '저장 중…',
    saveSettings: '설정 저장',
  },
  en: {
    loadFailed: (message) =>
      `Could not load notification settings. This is expected before the week 4 migration is applied: ${message}`,
    saved: 'Saved your notification settings.',
    saveFailed: (message) => `Could not save: ${message}`,
    emailRequired: 'Please enter the email address for notifications.',
    emailInvalid: 'The email format is not valid.',
    title: 'Notification settings',
    intro:
      'When a new help request arrives, we will notify the email below. The pilot uses email, with a switch to SMS planned later. Do not rely on email alone in an emergency.',
    loading: 'Loading…',
    emailPlaceholder: 'Email for notifications',
    emailOptIn: 'Receive email notifications',
    saving: 'Saving…',
    saveSettings: 'Save settings',
  },
  ja: {
    loadFailed: (message) =>
      `通知設定を読み込めませんでした。4週目のマイグレーション適用前であれば正常です: ${message}`,
    saved: '通知設定を保存しました。',
    saveFailed: (message) => `保存できませんでした: ${message}`,
    emailRequired: '通知を受け取るメールアドレスを入力してください。',
    emailInvalid: 'メールアドレスの形式が正しくありません。',
    title: '通知設定',
    intro:
      '新しいヘルプリクエストが届くと、下のメールアドレスに通知します。パイロットではメール、将来的にSMSへの切り替えを予定しています。緊急時はメールだけに頼らないでください。',
    loading: '読み込んでいます…',
    emailPlaceholder: '通知を受け取るメールアドレス',
    emailOptIn: 'メール通知を受け取る',
    saving: '保存中…',
    saveSettings: '設定を保存',
  },
  zh: {
    loadFailed: (message) =>
      `无法加载通知设置。在应用第4周迁移之前出现此情况属正常：${message}`,
    saved: '已保存通知设置。',
    saveFailed: (message) => `无法保存：${message}`,
    emailRequired: '请输入接收通知的邮箱。',
    emailInvalid: '邮箱格式不正确。',
    title: '通知设置',
    intro:
      '收到新的帮助请求时，我们会通知下方邮箱。试点阶段使用邮件，之后计划切换为短信。紧急情况请勿仅依赖邮件。',
    loading: '加载中…',
    emailPlaceholder: '接收通知的邮箱',
    emailOptIn: '接收邮件通知',
    saving: '保存中…',
    saveSettings: '保存设置',
  },
}

/** 운영자 알림 설정: 새 요청 이메일 받을 주소와 켜기/끄기 */
export default function OperatorSettings({
  userId,
  demo,
}: {
  userId: string
  demo: boolean
}) {
  const { locale } = useI18n()
  const labels = LABELS[locale]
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
          setMessage(labels.loadFailed(errorMessage(e, locale)))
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
      const error = validateNotificationEmail(settings.notificationEmail)
      if (error) {
        setMessage(
          settings.notificationEmail.trim()
            ? labels.emailInvalid
            : labels.emailRequired,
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
      setMessage(labels.saved)
    } catch (err) {
      setMessage(labels.saveFailed(errorMessage(err, locale)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-6 rounded-xl border p-4">
      <h2 className="font-bold">{labels.title}</h2>
      <p className="mt-1 text-sm text-neutral-600">{labels.intro}</p>
      {loading && <p className="mt-3 text-sm text-neutral-600">{labels.loading}</p>}
      <form onSubmit={handleSave} className="mt-3 space-y-3">
        <input
          type="email"
          value={settings.notificationEmail}
          onChange={(e) =>
            setSettings((prev) => ({ ...prev, notificationEmail: e.target.value }))
          }
          placeholder={labels.emailPlaceholder}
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
          {labels.emailOptIn}
        </label>
        <button
          disabled={busy}
          className="rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50"
        >
          {busy ? labels.saving : labels.saveSettings}
        </button>
      </form>
      {message && <p className="mt-3 rounded-lg bg-neutral-100 p-3 text-sm">{message}</p>}
    </section>
  )
}
