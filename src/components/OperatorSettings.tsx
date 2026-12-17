import { useEffect, useState, type FormEvent } from 'react'
import {
  fetchOperatorSettings,
  saveOperatorSettings,
  type OperatorSettings as Settings,
} from '../lib/api'
import { validateNotificationEmail } from '../lib/notifications'

const DEMO_SETTINGS_KEY = 'stay-concierge-demo-settings'

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : '알 수 없는 오류가 발생했어요.'
}

/** 운영자 알림 설정: 새 요청 이메일 받을 주소와 켜기/끄기 */
export default function OperatorSettings({
  userId,
  demo,
}: {
  userId: string
  demo: boolean
}) {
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
          setMessage(
            `알림 설정을 불러오지 못했어요. 4주차 마이그레이션 적용 전이면 정상입니다: ${errorMessage(e)}`,
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [demo, userId])

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (settings.emailNotificationsEnabled) {
      const error = validateNotificationEmail(settings.notificationEmail)
      if (error) {
        setMessage(error)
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
      setMessage('알림 설정을 저장했어요.')
    } catch (err) {
      setMessage(`저장하지 못했어요: ${errorMessage(err)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-6 rounded-xl border p-4">
      <h2 className="font-bold">알림 설정</h2>
      <p className="mt-1 text-sm text-neutral-600">
        새 도움 요청이 접수되면 아래 이메일로 알려드립니다. 파일럿은 이메일,
        이후 SMS로 전환할 예정이에요. 긴급 상황은 메일만 믿지 마세요.
      </p>
      {loading && <p className="mt-3 text-sm text-neutral-600">불러오는 중…</p>}
      <form onSubmit={handleSave} className="mt-3 space-y-3">
        <input
          type="email"
          value={settings.notificationEmail}
          onChange={(e) =>
            setSettings((prev) => ({ ...prev, notificationEmail: e.target.value }))
          }
          placeholder="알림 받을 이메일"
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
          이메일 알림 받기
        </label>
        <button
          disabled={busy}
          className="rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50"
        >
          {busy ? '저장 중…' : '설정 저장'}
        </button>
      </form>
      {message && <p className="mt-3 rounded-lg bg-neutral-100 p-3 text-sm">{message}</p>}
    </section>
  )
}
