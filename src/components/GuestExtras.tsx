import { friendlyErrorMessage } from '../lib/friendlyError'
import { useEffect, useMemo, useState, type FormEvent, useRef } from 'react'
import {
  fetchPublicGuide,
  fetchServiceRequestStatus,
  submitServiceRequest,
  type ContentTranslation,
  type LocalPlace,
  type PublicGuide,
  type ServiceItem,
  type ServiceRequestStatusView,
  type WifiInfo,
} from '../lib/api'
import {
  localizedContent,
  mapLinks,
  searchContents,
  servicePriceLabel,
  wifiQrPayload,
  type WifiSecurity,
} from '../lib/competitor'
import { loadDemoGuide } from '../lib/demoGuide'
import { SAMPLE_SERVICE_ITEMS } from '../lib/boardFeatures'
import { formatDateTime } from '../lib/format'
import { LanguageSwitcher, useI18n } from '../lib/i18n'
import type { MessageKey } from '../lib/i18nCore'
import type { ContentItem } from '../lib/properties'
import { guideContentUrl, guideUrl, myServiceUrl, servicesUrl } from '../lib/publicGuide'
import { isTokenFormat, requestFormUrl } from '../lib/requests'
import { isSupabaseConfigured } from '../lib/supabase'
import QrCode from './QrCode'
import { guideCategoryLabel, placeCategoryLabel } from '../lib/categories'
import { withLoadTimeout } from '../lib/loadTimeout'
import { LoadingSpinner } from './ListNotice'

const errorMessage = friendlyErrorMessage

/** 클립보드 복사 버튼. 실패하면 선택해 복사할 수 있게 값을 그대로 보여준다. */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const { t } = useI18n()
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setState('copied')
    } catch {
      // 복사 실패를 무반응으로 두지 않는다. 값은 화면에 보이므로 직접 복사할 수 있다.
      setState('failed')
    }
    window.setTimeout(() => setState('idle'), 3000)
  }
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={`${label} ${t('copy')}`}
        className="min-h-11 shrink-0 rounded-lg border px-3 py-2 text-sm font-semibold break-words"
      >
        {state === 'copied' ? t('copied') : t('copy')}
      </button>
      {state === 'failed' && (
        <span role="alert" className="text-sm font-semibold text-red-800 break-words">
          {t('copyFailed')}
        </span>
      )}
    </span>
  )
}

/** 와이파이 카드: QR 스캔 연결 + 이름·비밀번호 복사. SSID가 없으면 렌더링하지 않는다. */
export function WifiCard({ wifi }: { wifi: WifiInfo }) {
  const { t } = useI18n()
  if (!wifi.ssid.trim()) return null
  const security: WifiSecurity =
    wifi.security === 'WEP' || wifi.security === 'nopass' ? wifi.security : 'WPA'
  const payload = wifiQrPayload(wifi.ssid, wifi.password, security)
  return (
    <section id="wifi" className="mt-6 scroll-mt-4 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-extrabold tracking-tight text-neutral-950 break-words">{t('wifi')}</h2>
      <div className="mt-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="min-w-0 text-sm break-words">
            <span className="text-neutral-500">{t('wifiName')}</span>
            <span className="block font-semibold break-all">{wifi.ssid}</span>
          </p>
          <CopyButton value={wifi.ssid} label={t('wifiName')} />
        </div>
        {wifi.password && (
          <div className="flex items-center justify-between gap-2">
            <p className="min-w-0 text-sm break-words">
              <span className="text-neutral-500">{t('wifiPassword')}</span>
              <span className="block font-semibold break-all">{wifi.password}</span>
            </p>
            <CopyButton value={wifi.password} label={t('wifiPassword')} />
          </div>
        )}
      </div>
      <div className="mt-3">
        <QrCode url={payload} label={`${wifi.ssid} ${t('wifi')}`} fileName="wifi-qr.png" />
      </div>
      <p className="mt-2 text-xs text-neutral-500 break-words">{t('scanWifiQr')}</p>
    </section>
  )
}

/** 주변 장소: 카테고리 필터 + 카카오/네이버/구글 지도 링크. */
export function LocalPlacesSection({ places }: { places: LocalPlace[] }) {
  const { t } = useI18n()
  const [category, setCategory] = useState('')
  const categories = useMemo(
    () => [...new Set(places.map((p) => p.category).filter(Boolean))],
    [places],
  )
  if (places.length === 0) return null
  const visible = category ? places.filter((p) => p.category === category) : places
  return (
    <section id="nearby-places" className="mt-8 scroll-mt-4">
      <h2 className="text-lg font-extrabold tracking-tight text-neutral-950 break-words">{t('nearbyPlaces')}</h2>
      {categories.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setCategory('')}
            aria-pressed={category === ''}
            className={`min-h-11 rounded-full border px-3 py-2 text-sm font-semibold break-words ${
              category === '' ? 'bg-neutral-900 text-white' : ''
            }`}
          >
            {t('allCategories')}
          </button>
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              aria-pressed={category === c}
              className={`min-h-11 rounded-full border px-3 py-2 text-sm font-semibold break-words ${
                category === c ? 'bg-neutral-900 text-white' : ''
              }`}
            >
              {placeCategoryLabel(c, t)}
            </button>
          ))}
        </div>
      )}
      <ul className="mt-3 space-y-2">
        {visible.map((place) => {
          const links = mapLinks(place.mapQuery || place.name)
          const distance =
            place.distanceText ||
            (place.walkMinutes !== null ? t('walkMinutes', { minutes: place.walkMinutes }) : '')
          return (
            <li key={place.id} className="rounded-xl border p-3">
              <div className="flex flex-wrap items-center gap-2">
                {place.category && (
                  <span className="text-xs font-semibold text-neutral-500 break-words">
                    {placeCategoryLabel(place.category, t)}
                  </span>
                )}
                <span className="font-semibold break-words">{place.name}</span>
                {distance && (
                  <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs break-words">
                    {distance}
                  </span>
                )}
              </div>
              {place.description && (
                <p className="mt-1 text-sm whitespace-pre-wrap break-words text-neutral-700">
                  {place.description}
                </p>
              )}
              <div className="mt-2 flex flex-wrap gap-2 text-sm">
                {(
                  [
                    ['kakao', links.kakao],
                    ['naver', links.naver],
                    ['google', links.google],
                  ] as const
                ).map(([key, href]) => (
                  <a
                    key={key}
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`${place.name} ${t(key === 'kakao' ? 'mapKakao' : key === 'naver' ? 'mapNaver' : 'mapGoogle')}`}
                    className="inline-flex min-h-11 items-center rounded-lg border px-3 py-2 font-semibold break-words"
                  >
                    {t(key === 'kakao' ? 'mapKakao' : key === 'naver' ? 'mapNaver' : 'mapGoogle')}
                  </a>
                ))}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** 안내 검색: 질문을 적으면 관련 안내를 점수순으로 보여주고, 없으면 도움 요청으로 잇는다. */
export function GuideSearch({
  slug,
  contents,
  translations,
  sample = false,
  onSelectSample,
}: {
  slug: string
  contents: ContentItem[]
  translations: ContentTranslation[]
  sample?: boolean
  /** 샘플에서는 /g/sample/... 로 이탈하지 않고 같은 화면 상세를 연다. */
  onSelectSample?: (contentId: string) => void
}) {
  const { locale, t } = useI18n()
  const [query, setQuery] = useState('')
  const trimmed = query.trim()
  const searchableContents = useMemo(
    () =>
      contents.map((item) => ({
        ...item,
        translations: translations.filter((row) => row.contentId === item.id),
      })),
    [contents, translations],
  )
  const results = useMemo(
    () =>
      trimmed ? searchContents(searchableContents, trimmed).slice(0, 5) : [],
    [searchableContents, trimmed],
  )
  if (contents.length === 0) return null
  const origin = window.location.origin
  return (
    <section className="mt-6 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-extrabold tracking-tight text-neutral-950 break-words">{t('guideSearch')}</h2>
      <div className="mt-3 flex gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('guideSearchPlaceholder')}
          aria-label={t('guideSearch')}
          className="min-h-11 min-w-0 flex-1 rounded-lg border p-3"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="min-h-11 shrink-0 rounded-lg border px-3 py-2 text-sm font-semibold break-words"
          >
            {t('clearSearch')}
          </button>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled
          aria-describedby="ai-ask-disabled-reason"
          className="min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
        >
          {t('aiAskButton')}
        </button>
        <p
          id="ai-ask-disabled-reason"
          className="min-w-0 flex-1 text-sm text-neutral-600 break-words"
        >
          {t('aiAskDisabledReason')}
        </p>
      </div>
      {trimmed && results.length > 0 && (
        <ul className="mt-3 space-y-2">
          {results.map((item) => {
            const localized = localizedContent(
              item,
              translations.filter((row) => row.contentId === item.id),
              locale,
            )
            return (
              <li key={item.id}>
                <a
                  href={sample ? '#sample-guide' : guideContentUrl(origin, slug, item.id)}
                  onClick={sample && onSelectSample ? (e) => { e.preventDefault(); onSelectSample(item.id) } : undefined}
                  aria-label={localized.title}
                  className="block min-h-11 rounded-xl border p-3 break-words"
                >
                  <span className="text-xs font-semibold text-neutral-500 break-words">
                    {guideCategoryLabel(item.category, t)}
                  </span>
                  <span className="mt-0.5 block font-semibold break-words">
                    {localized.title}
                  </span>
                </a>
              </li>
            )
          })}
        </ul>
      )}
      {trimmed && results.length === 0 && (
        <div className="mt-3">
          <p className="text-sm text-neutral-600 break-words">{t('guideSearchNoResult')}</p>
          {sample ? (
            <p className="mt-2 text-sm font-semibold text-neutral-600 break-words">
              {t('sampleActionDisabled')}
            </p>
          ) : (
          <a
            href={requestFormUrl(origin, slug)}
            aria-label={t('requestOperator')}
            className="mt-2 inline-flex min-h-11 items-center rounded-lg border px-4 py-2 font-semibold break-words"
          >
            {t('requestOperator')}
          </a>
          )}
        </div>
      )}
    </section>
  )
}

/** 등록된 서비스가 없을 때 보여주는 샘플 목록. 신청 대상이 아니다. */
const SAMPLE_SERVICE_LABEL_KEYS: { name: MessageKey; description: MessageKey }[] = [
  { name: 'sampleService1Name', description: 'sampleService1Desc' },
  { name: 'sampleService2Name', description: 'sampleService2Desc' },
  { name: 'sampleService3Name', description: 'sampleService3Desc' },
  { name: 'sampleService4Name', description: 'sampleService4Desc' },
  { name: 'sampleService5Name', description: 'sampleService5Desc' },
]

export function SampleServiceList() {
  const { locale, t } = useI18n()
  return (
    <ul className="mt-3 divide-y rounded-xl border" aria-label={t('sampleLabel')}>
      {SAMPLE_SERVICE_ITEMS.map((sample, index) => (
        <li key={sample.name} className="p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
              {t('sampleLabel')}
            </span>
            <span className="font-semibold break-words">{t(SAMPLE_SERVICE_LABEL_KEYS[index].name)}</span>
            <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold break-words">
              {servicePriceLabel(sample.priceKrw, locale)}
            </span>
            <span className="text-xs text-neutral-700 break-words">{t('sampleNotRequestable')}</span>
          </div>
          <p className="mt-1 text-sm break-words text-neutral-600">
            {t(SAMPLE_SERVICE_LABEL_KEYS[index].description)}
          </p>
        </li>
      ))}
    </ul>
  )
}

/** 부가서비스 목록(공개 안내 안 섹션용). 신청은 services 페이지에서 받는다. */
export function ServiceSection({
  slug,
  items,
  sample = false,
}: {
  slug: string
  items: ServiceItem[]
  sample?: boolean
}) {
  const { locale, t } = useI18n()
  if (items.length === 0) {
    return (
      <section id="services" className="mt-8 scroll-mt-4">
        <h2 className="text-lg font-extrabold tracking-tight text-neutral-950 break-words">{t('services')}</h2>
        <p className="mt-1 text-sm text-neutral-600 break-words">
          {t('noServicesSampleIntro')}
        </p>
        <SampleServiceList />
      </section>
    )
  }
  return (
    <section id="services" className="mt-8 scroll-mt-4">
      <h2 className="text-lg font-extrabold tracking-tight text-neutral-950 break-words">{t('services')}</h2>
      <ul className="mt-3 divide-y rounded-xl border">
        {items.map((item) => (
          <li key={item.id} className="p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold break-words">{item.name}</span>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold break-words">
                {servicePriceLabel(item.priceKrw, locale)}
              </span>
            </div>
            {item.description && (
              <p className="mt-1 text-sm whitespace-pre-wrap break-words text-neutral-700">
                {item.description}
              </p>
            )}
            {item.paymentGuide && (
              <p className="mt-1 text-sm whitespace-pre-wrap break-words text-neutral-600">
                {item.paymentGuide}
              </p>
            )}
          </li>
        ))}
      </ul>
      {sample ? (
        <p className="mt-3 text-sm font-semibold text-neutral-600 break-words">
          {t('sampleActionDisabled')}
        </p>
      ) : (
      <a
        href={servicesUrl(window.location.origin, slug)}
        aria-label={t('servicesAction')}
        className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white break-words"
      >
        {t('servicesAction')}
      </a>
      )}
    </section>
  )
}

function usePublicGuide(slug: string) {
  const { locale } = useI18n()
  const [guide, setGuide] = useState<PublicGuide | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    const load = isSupabaseConfigured
      ? fetchPublicGuide(slug)
      : Promise.resolve(loadDemoGuide(slug))
    withLoadTimeout(load)
      .then((result) => {
        if (!cancelled) setGuide(result)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(errorMessage(e, locale))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [locale, slug])
  return { guide, loading, error }
}

/** 부가서비스 신청 페이지 (/g/:slug/services) */
export function ServicesPage({ slug }: { slug: string }) {
  const { locale, t } = useI18n()
  const labels = {
    title: t('servicePageTitle'),
    intro: t('servicePageIntro'),
    empty: t('servicePageEmpty'),
    demo: t('servicePageDemo'),
    guestName: t('serviceGuestName'),
    note: t('serviceNote'),
    submit: t('serviceSubmit'),
    submitting: t('serviceSubmitting'),
    done: t('serviceDone'),
    doneHint: t('serviceDoneHint'),
    myService: t('serviceMyRequest'),
    pickService: t('servicePick'),
  }
  const { guide, loading, error } = usePublicGuide(slug)
  const [serviceItemId, setServiceItemId] = useState('')
  const [guestName, setGuestName] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const guestNameRef = useRef<HTMLInputElement>(null)
  const [doneUrl, setDoneUrl] = useState('')
  const [idempotencyKey] = useState(() => crypto.randomUUID())

  const items = guide?.serviceItems ?? []
  const selectedId = serviceItemId || items[0]?.id || ''

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy || !selectedId) return
    if (!guestName.trim()) {
      setMessage(t('serviceGuestNameRequired'))
      guestNameRef.current?.focus()
      return
    }
    setBusy(true)
    setMessage('')
    try {
      const submitted = await submitServiceRequest({
        slug,
        serviceItemId: selectedId,
        guestLabel: guestName.trim(),
        note: note.trim(),
        idempotencyKey,
      })
      setDoneUrl(
        submitted.token
          ? myServiceUrl(window.location.origin, slug, submitted.token)
          : '',
      )
      if (!submitted.token) setMessage(labels.done)
    } catch (err) {
      setMessage(errorMessage(err, locale))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-5">
      <div className="flex items-center justify-between gap-3">
        <a
          href={guideUrl(window.location.origin, slug)}
          className="inline-flex min-h-11 items-center text-sm underline break-words"
        >
          ← {t('backToGuide')}
        </a>
        <LanguageSwitcher />
      </div>
      <h1 className="mt-2 text-2xl font-bold break-words">
        {guide ? `${guide.property.name} · ` : ''}
        {labels.title}
      </h1>
      <p className="mt-2 text-sm text-neutral-600 break-words">{labels.intro}</p>

      {loading && <LoadingSpinner label={t('loadingGuide')} />}
      {error && (
        <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-900 break-words">
          {error}
        </p>
      )}
      {!loading && !error && !guide && (
        <p className="mt-4 rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600 break-words">
          {t('guideUnavailable')}
        </p>
      )}
      {!isSupabaseConfigured && (
        <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 break-words">
          {labels.demo}
        </p>
      )}

      {doneUrl ? (
        <section className="mt-6 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-extrabold tracking-tight text-neutral-950 break-words">{labels.done}</h2>
          <p className="mt-2 text-sm text-neutral-600 break-words">{labels.doneHint}</p>
          <p className="mt-1 text-sm text-neutral-600 break-words">{t('serviceLinkValidHint')}</p>
          <p className="mt-3 rounded-lg bg-neutral-100 p-3 text-sm break-all">{doneUrl}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <CopyButton value={doneUrl} label={labels.myService} />
            <a
              href={doneUrl}
              className="inline-flex min-h-11 items-center rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white break-words"
            >
              {labels.myService}
            </a>
          </div>
        </section>
      ) : (
        guide &&
        (items.length === 0 ? (
          <div className="mt-6">
            <p className="rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600 break-words">
              {labels.empty}
            </p>
            <SampleServiceList />
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-3">
            <fieldset className="divide-y rounded-xl border">
              <legend className="text-sm font-semibold break-words">
                {labels.pickService}
              </legend>
              {items.map((item) => (
                <label
                  key={item.id}
                  className={`flex min-h-11 cursor-pointer items-start gap-2 p-3 ${
                    selectedId === item.id ? 'bg-neutral-50 outline outline-1 outline-neutral-900' : ''
                  }`}
                >
                  <input
                    type="radio"
                    name="service"
                    checked={selectedId === item.id}
                    onChange={() => setServiceItemId(item.id)}
                    className="mt-1"
                  />
                  <span className="min-w-0">
                    <span className="font-semibold break-words">{item.name}</span>
                    <span className="ml-2 rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold break-words">
                      {servicePriceLabel(item.priceKrw, locale)}
                    </span>
                    {item.description && (
                      <span className="mt-1 block text-sm whitespace-pre-wrap break-words text-neutral-700">
                        {item.description}
                      </span>
                    )}
                    {item.paymentGuide && (
                      <span className="mt-1 block text-sm whitespace-pre-wrap break-words text-neutral-600">
                        {item.paymentGuide}
                      </span>
                    )}
                  </span>
                </label>
              ))}
            </fieldset>
            <input
              ref={guestNameRef}
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              placeholder={labels.guestName}
              aria-label={labels.guestName}
              className="min-h-11 w-full rounded-lg border p-3"
            />
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={labels.note}
              aria-label={labels.note}
              rows={3}
              className="w-full rounded-lg border p-3"
            />
            {message && (
              <p className="rounded-lg bg-neutral-100 p-3 text-sm break-words">{message}</p>
            )}
            <button
              disabled={busy || !isSupabaseConfigured}
              className="min-h-11 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50 break-words"
            >
              {busy ? labels.submitting : labels.submit}
            </button>
          </form>
        ))
      )}
    </main>
  )
}

/** 부가서비스 신청 확인 페이지 (/g/:slug/my-service#토큰) */
export function MyServicePage({ slug }: { slug: string }) {
  const { locale, t } = useI18n()
  const token = window.location.hash.replace(/^#/, '')
  const [status, setStatus] = useState<ServiceRequestStatusView | null>(null)
  const [loading, setLoading] = useState(
    () => isTokenFormat(token) && isSupabaseConfigured,
  )
  const [error, setError] = useState(() =>
    !isTokenFormat(token)
      ? t('serviceLinkInvalid')
      : !isSupabaseConfigured
        ? t('servicePageDemo')
        : '',
  )

  useEffect(() => {
    let cancelled = false
    if (!isTokenFormat(token) || !isSupabaseConfigured) return
    withLoadTimeout(fetchServiceRequestStatus(slug, token))
      .then((result) => {
        if (cancelled) return
        if (!result) {
          setError(t('serviceNotFound'))
        } else {
          setStatus(result)
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(errorMessage(e, locale))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [locale, slug, t, token])

  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-5">
      <div className="flex items-center justify-between gap-3">
        <a
          href={guideUrl(window.location.origin, slug)}
          className="inline-flex min-h-11 items-center text-sm underline break-words"
        >
          ← {t('backToGuide')}
        </a>
        <LanguageSwitcher />
      </div>
      <h1 className="mt-2 text-2xl font-bold break-words">
        {t('myServiceTitle')}
      </h1>
      {loading && <LoadingSpinner label={t('loadingGuide')} />}
      {error && (
        <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-900 break-words">
          {error}
        </p>
      )}
      {status && (
        <section className="mt-4 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-neutral-900 px-3 py-1 text-sm font-semibold text-white break-words">
              {t(status.status === 'pending' ? 'serviceStatusPending' : status.status === 'approved' ? 'serviceStatusApproved' : status.status === 'rejected' ? 'serviceStatusRejected' : 'serviceStatusCancelled')}
            </span>
            {status.serviceName && (
              <span className="font-semibold break-words">{status.serviceName}</span>
            )}
          </div>
          {status.propertyName && (
            <p className="mt-2 text-sm text-neutral-600 break-words">{status.propertyName}</p>
          )}
          <p className="mt-1 text-sm font-semibold break-words">
            {servicePriceLabel(status.priceKrw, locale)}
          </p>
          {status.paymentGuide && (
            <p className="mt-2 rounded-lg bg-neutral-100 p-3 text-sm whitespace-pre-wrap break-words">
              {status.paymentGuide}
            </p>
          )}
          {status.note && (
            <p className="mt-2 whitespace-pre-wrap break-words">{status.note}</p>
          )}
          {status.createdAt && (
            <p className="mt-3 text-xs text-neutral-600 break-words">
              {formatDateTime(status.createdAt, locale)}
            </p>
          )}
          {status.expiresAt && (
            <p className="mt-1 text-xs text-neutral-600 break-words">
              {t('serviceLinkExpiresAt', {
                dateTime: formatDateTime(status.expiresAt, locale),
              })}
            </p>
          )}
        </section>
      )}
    </main>
  )
}
