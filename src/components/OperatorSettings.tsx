import { friendlyErrorMessage } from '../lib/friendlyError'
import Toast from './Toast'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  exportMyData,
  fetchNotificationDeliveryStatus,
  fetchOperatorSettings,
  saveOperatorSettings,
  type OperatorSettings as Settings,
} from '../lib/api'
import {
  summarizeNotificationDelivery,
  validateNotificationEmail,
  type NotificationDeliverySummary,
} from '../lib/notifications'
import { formatDateTime } from '../lib/format'
import { useI18n } from '../lib/i18n'
import ListTruncatedNotice from './ListNotice'
import { LIST_LIMIT } from '../lib/listLimit'
import { exportFileName } from '../lib/edgeCases'
import { supabase } from '../lib/supabase'
import AiIntegrationSettings from './AiIntegrationSettings'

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
  const [delivery, setDelivery] = useState<NotificationDeliverySummary | null>(null)
  const [scheduled, setScheduled] = useState<{ due: number; failed: number } | null>(null)
  const [deliveryFailed, setDeliveryFailed] = useState(false)
  const [deliveryLogCount, setDeliveryLogCount] = useState(0)
  const [exporting, setExporting] = useState(false)
  const [signingOutOthers, setSigningOutOthers] = useState(false)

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
    // 발송 연결 상태는 설정 조회와 따로 불러 실패해도 설정을 막지 않는다.
    void fetchNotificationDeliveryStatus()
      .then((status) => {
        setDelivery(summarizeNotificationDelivery(status.logs, Date.now()))
        setDeliveryLogCount(status.logs.length)
        setScheduled({ due: status.scheduledDuePending, failed: status.scheduledFailed })
        setDeliveryFailed(false)
      })
      .catch(() => setDeliveryFailed(true))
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

  async function handleExport() {
    if (exporting || demo) return
    setExporting(true)
    setMessage('')
    setLoadFailed(false)
    try {
      const data = await exportMyData()
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = exportFileName()
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      setMessage(t('edgeExportDone'))
    } catch (err) {
      setMessage(
        t('edgeExportFailed', { message: errorMessage(err, locale) }),
      )
    } finally {
      setExporting(false)
    }
  }

  async function handleSignOutOthers() {
    if (signingOutOthers || demo || !supabase) return
    setSigningOutOthers(true)
    setMessage('')
    const { error } = await supabase.auth.signOut({ scope: 'others' })
    setSigningOutOthers(false)
    setMessage(
      error
        ? t('sessionSignOutOthersFailed', { message: errorMessage(error, locale) })
        : t('sessionSignOutOthersDone'),
    )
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
          aria-label={t('opsEmailPlaceholder')}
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
      {!demo && (
        <div className="mt-4 rounded-xl border border-neutral-200 bg-neutral-50 p-4">
          <h3 className="text-sm font-extrabold text-neutral-950">
            {t('opsDeliveryTitle')}
          </h3>
          <ListTruncatedNotice count={deliveryLogCount} limit={LIST_LIMIT} />
          {deliveryFailed ? (
            <p className="mt-1 text-sm text-neutral-600">{t('opsDeliveryLoadFailed')}</p>
          ) : delivery ? (
            <>
              <p
                className={`mt-1 text-sm ${
                  delivery.state === 'stalled' || delivery.state === 'failing'
                    ? 'font-semibold text-amber-800'
                    : 'text-neutral-600'
                }`}
              >
                {delivery.state === 'connected'
                  ? t('opsDeliveryConnected', {
                      time: delivery.lastSentAt
                        ? formatDateTime(delivery.lastSentAt, locale)
                        : '',
                    })
                  : delivery.state === 'stalled'
                    ? t('opsDeliveryStalled', { count: delivery.pendingCount })
                    : delivery.state === 'failing'
                      ? t('opsDeliveryFailing', { count: delivery.failedCount })
                      : t('opsDeliveryUnknown')}
              </p>
              <p className="mt-1 text-sm text-neutral-600">
                {t('opsDeliveryCounts', {
                  pending: delivery.pendingCount,
                  failed: delivery.failedCount,
                  sent: delivery.sentCount,
                })}
              </p>
              {scheduled && (
                <p className="mt-1 text-sm text-neutral-600">
                  {t('opsDeliveryScheduled', {
                    due: scheduled.due,
                    failed: scheduled.failed,
                  })}
                </p>
              )}
            </>
          ) : (
            <p className="mt-1 text-sm text-neutral-600">{t('opsLoading')}</p>
          )}
        </div>
      )}
      <AiIntegrationSettings demo={demo} />
      <div className="mt-4 rounded-xl border border-neutral-200 bg-neutral-50 p-4">
        <h3 className="text-sm font-extrabold text-neutral-950">
          {t('edgeExportTitle')}
        </h3>
        <p className="mt-1 text-sm break-words text-neutral-600">
          {demo ? t('edgeExportDemo') : t('edgeExportHint')}
        </p>
        <button
          type="button"
          onClick={() => void handleExport()}
          disabled={exporting || demo}
          className="mt-3 min-h-11 rounded-lg border px-4 py-2 font-semibold disabled:opacity-50"
        >
          {exporting ? t('edgeExporting') : t('edgeExportButton')}
        </button>
      </div>
      {!demo && (
        <div className="mt-4 rounded-xl border border-neutral-200 bg-neutral-50 p-4">
          <h3 className="text-sm font-extrabold text-neutral-950">
            {t('sessionPolicyTitle')}
          </h3>
          <p className="mt-1 text-sm leading-relaxed text-neutral-600">
            {t('sessionPolicyBody')}
          </p>
          <button
            type="button"
            onClick={() => void handleSignOutOthers()}
            disabled={signingOutOthers}
            className="mt-3 min-h-11 rounded-lg border px-4 py-2 font-semibold disabled:opacity-50"
          >
            {t('sessionSignOutOthers')}
          </button>
        </div>
      )}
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
