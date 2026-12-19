import { useEffect, useState } from 'react'
import { fetchAiIntegrationStatus } from '../lib/api'
import {
  aiFeatureStates,
  fallbackAiIntegrationStatus,
  type AiFeatureKey,
  type AiIntegrationStatus,
} from '../lib/aiFeatures'
import { isFeatureEnabled } from '../lib/features'
import { useI18n } from '../lib/i18n'
import type { MessageKey } from '../lib/i18nCore'

const FEATURE_ROWS: Array<{
  key: AiFeatureKey
  labelKey: MessageKey
  configured: (status: AiIntegrationStatus) => boolean
}> = [
  {
    key: 'autoTranslation',
    labelKey: 'aiAutoTranslation',
    configured: (status) => status.autoTranslationConfigured,
  },
  {
    key: 'aiChatbot',
    labelKey: 'aiChatbot',
    configured: (status) => status.aiChatbotConfigured,
  },
]

/**
 * 자동 번역·AI 챗봇 서버 연동 상태 카드.
 * 키 입력란은 두지 않는다. 서버 boolean 상태와 기능 플래그만 보여준다.
 */
export default function AiIntegrationSettings({ demo }: { demo: boolean }) {
  const { t } = useI18n()
  const [fetchedStatus, setFetchedStatus] =
    useState<AiIntegrationStatus | null>(null)

  useEffect(() => {
    if (demo) return
    let cancelled = false
    void fetchAiIntegrationStatus().then((nextStatus) => {
      if (!cancelled) setFetchedStatus(nextStatus)
    })
    return () => {
      cancelled = true
    }
  }, [demo])

  const status = demo
    ? fallbackAiIntegrationStatus()
    : (fetchedStatus ?? fallbackAiIntegrationStatus())
  const loading = !demo && fetchedStatus === null

  const states = aiFeatureStates(status)

  return (
    <div className="mt-4 rounded-xl border border-neutral-200 bg-neutral-50 p-4">
      <h3 className="text-sm font-extrabold text-neutral-950">
        {t('aiIntegrationTitle')}
      </h3>
      <p className="mt-1 text-sm leading-relaxed text-neutral-600">
        {t('aiIntegrationIntro')}
      </p>
      <ul className="mt-3 space-y-2">
        {FEATURE_ROWS.map((row) => {
          const featureEnabled = isFeatureEnabled(row.key)
          const state = states[row.key]
          return (
            <li
              key={row.key}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-200 bg-white px-3 py-2"
            >
              <span className="min-w-24 text-sm font-semibold text-neutral-900">
                {t(row.labelKey)}
              </span>
              {loading ? (
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold text-neutral-700">
                  {t('aiStatusLoading')}
                </span>
              ) : demo ? (
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold text-neutral-700">
                  {t('aiStatusDemo')}
                </span>
              ) : status.statusCheckFailed ? (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                  {t('aiStatusCheckFailed')}
                </span>
              ) : (
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                    row.configured(status)
                      ? 'bg-emerald-100 text-emerald-900'
                      : 'bg-neutral-100 text-neutral-700'
                  }`}
                >
                  {row.configured(status)
                    ? t('aiStatusConfigured')
                    : t('aiStatusNotConfigured')}
                </span>
              )}
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold text-neutral-700">
                {featureEnabled ? t('aiFeatureOn') : t('aiFeatureOff')}
              </span>
              {!loading && !demo && state === 'provider_not_ready' && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                  {t('aiProviderNotReady')}
                </span>
              )}
              {!loading && !demo && state === 'ready' && (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-900">
                  {t('aiReady')}
                </span>
              )}
            </li>
          )
        })}
      </ul>
      <p className="mt-3 text-sm leading-relaxed text-neutral-600">
        {t('aiServerSecretOnly')}
      </p>
    </div>
  )
}
