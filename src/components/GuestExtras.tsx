import { friendlyErrorMessage } from '../lib/friendlyError'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  fetchPublicGuide,
  fetchServiceRequestStatus,
  submitServiceRequest,
  SERVICE_REQUEST_STATUS_LABELS,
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
import { LanguageSwitcher, useI18n, type Locale } from '../lib/i18n'
import type { ContentItem } from '../lib/properties'
import { guideContentUrl, guideUrl, myServiceUrl, servicesUrl } from '../lib/publicGuide'
import { isTokenFormat, requestFormUrl } from '../lib/requests'
import { isSupabaseConfigured } from '../lib/supabase'
import QrCode from './QrCode'

const errorMessage = friendlyErrorMessage

/** 클립보드 복사 버튼. 실패하면 선택해 복사할 수 있게 값을 그대로 보여준다. */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }
  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={`${label} ${t('copy')}`}
      className="min-h-11 shrink-0 rounded-lg border px-3 py-2 text-sm font-semibold break-words"
    >
      {copied ? t('copied') : t('copy')}
    </button>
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
    <section id="wifi" className="mt-6 scroll-mt-4 rounded-xl border p-4">
      <h2 className="font-bold break-words">{t('wifi')}</h2>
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

const MAP_LABELS: Record<Locale, { kakao: string; naver: string; google: string }> = {
  ko: { kakao: '카카오맵', naver: '네이버지도', google: '구글지도' },
  en: { kakao: 'KakaoMap', naver: 'Naver Map', google: 'Google Maps' },
  ja: { kakao: 'KakaoMap', naver: 'Naver Map', google: 'Google Maps' },
  zh: { kakao: 'KakaoMap', naver: 'Naver Map', google: 'Google Maps' },
}

/** 주변 장소: 카테고리 필터 + 카카오/네이버/구글 지도 링크. */
export function LocalPlacesSection({ places }: { places: LocalPlace[] }) {
  const { locale, t } = useI18n()
  const [category, setCategory] = useState('')
  const categories = useMemo(
    () => [...new Set(places.map((p) => p.category).filter(Boolean))],
    [places],
  )
  if (places.length === 0) return null
  const visible = category ? places.filter((p) => p.category === category) : places
  const mapLabels = MAP_LABELS[locale]
  return (
    <section id="nearby-places" className="mt-8 scroll-mt-4">
      <h2 className="font-bold break-words">{t('nearbyPlaces')}</h2>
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
              {c}
            </button>
          ))}
        </div>
      )}
      <ul className="mt-3 space-y-2">
        {visible.map((place) => {
          const links = mapLinks(place.mapQuery || place.name)
          const distance =
            place.distanceText ||
            (place.walkMinutes !== null ? `도보 ${place.walkMinutes}분` : '')
          return (
            <li key={place.id} className="rounded-xl border p-3">
              <div className="flex flex-wrap items-center gap-2">
                {place.category && (
                  <span className="text-xs font-semibold text-neutral-500 break-words">
                    {place.category}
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
                    aria-label={`${place.name} ${mapLabels[key]}`}
                    className="inline-flex min-h-11 items-center rounded-lg border px-3 py-2 font-semibold break-words"
                  >
                    {mapLabels[key]}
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
}: {
  slug: string
  contents: ContentItem[]
  translations: ContentTranslation[]
  sample?: boolean
}) {
  const { locale, t } = useI18n()
  const [query, setQuery] = useState('')
  const trimmed = query.trim()
  const results = useMemo(
    () => (trimmed ? searchContents(contents, trimmed).slice(0, 5) : []),
    [contents, trimmed],
  )
  if (contents.length === 0) return null
  const origin = window.location.origin
  return (
    <section className="mt-6 rounded-xl border p-4">
      <h2 className="font-bold break-words">{t('guideSearch')}</h2>
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t('guideSearchPlaceholder')}
        aria-label={t('guideSearch')}
        className="mt-3 min-h-11 w-full rounded-lg border p-3"
      />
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
                  href={guideContentUrl(origin, slug, item.id)}
                  aria-label={localized.title}
                  className="block min-h-11 rounded-xl border p-3 break-words"
                >
                  <span className="text-xs font-semibold text-neutral-500 break-words">
                    {item.category}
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
export function SampleServiceList() {
  const { locale } = useI18n()
  const sampleLabel =
    locale === 'ko' ? '샘플' : locale === 'ja' ? 'サンプル' : locale === 'zh' ? '示例' : 'Sample'
  const notAvailable =
    locale === 'ko'
      ? '예시라 신청할 수 없어요'
      : locale === 'ja'
        ? '例のため申込できません'
        : locale === 'zh'
          ? '仅为示例，无法申请'
          : 'Example only — not available to request'
  return (
    <ul className="mt-3 divide-y rounded-xl border" aria-label={sampleLabel}>
      {SAMPLE_SERVICE_ITEMS.map((sample) => (
        <li key={sample.name} className="p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
              {sampleLabel}
            </span>
            <span className="font-semibold break-words">{sample.name}</span>
            <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold break-words">
              {servicePriceLabel(sample.priceKrw)}
            </span>
            <span className="text-xs text-neutral-700 break-words">{notAvailable}</span>
          </div>
          <p className="mt-1 text-sm break-words text-neutral-600">
            {sample.description}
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
        <h2 className="font-bold break-words">{t('services')}</h2>
        <p className="mt-1 text-sm text-neutral-600 break-words">
          {locale === 'ko'
            ? '아직 등록된 부가서비스가 없어요. 아래는 어떤 서비스를 제공할 수 있는지 보여주는 샘플입니다.'
            : 'No extra services are registered yet. The samples below show what could be offered.'}
        </p>
        <SampleServiceList />
      </section>
    )
  }
  return (
    <section id="services" className="mt-8 scroll-mt-4">
      <h2 className="font-bold break-words">{t('services')}</h2>
      <ul className="mt-3 divide-y rounded-xl border">
        {items.map((item) => (
          <li key={item.id} className="p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold break-words">{item.name}</span>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold break-words">
                {servicePriceLabel(item.priceKrw)}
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

const SERVICE_PAGE_LABELS: Record<
  Locale,
  {
    title: string
    intro: string
    empty: string
    demo: string
    guestName: string
    note: string
    submit: string
    submitting: string
    done: string
    doneHint: string
    myService: string
    pickService: string
  }
> = {
  ko: {
    title: '부가서비스 신청',
    intro: '신청하면 운영자가 확인 후 승인·거절을 알려드려요. 결제 안내가 필요하면 운영자가 따로 연락합니다.',
    empty: '지금 신청할 수 있는 부가서비스가 없어요.',
    demo: '데모 모드에서는 부가서비스 신청을 접수할 수 없어요.',
    guestName: '이름 또는 이메일',
    note: '희망 일시·요청 사항 (선택)',
    submit: '신청하기',
    submitting: '신청 중…',
    done: '신청이 접수됐어요',
    doneHint: '아래 비공개 링크에서 승인 여부를 확인할 수 있어요. 링크를 잃어버리면 다시 받을 수 없으니 저장해 주세요.',
    myService: '내 신청 확인하기',
    pickService: '서비스 선택',
  },
  en: {
    title: 'Request an extra service',
    intro: 'The host will review your request and let you know. Payment details, if any, are arranged separately.',
    empty: 'No extra services are available right now.',
    demo: 'Service requests are not available in demo mode.',
    guestName: 'Name or email',
    note: 'Preferred time and notes (optional)',
    submit: 'Send request',
    submitting: 'Sending…',
    done: 'Your request has been received',
    doneHint: 'Use the private link below to check approval. Save it — it cannot be reissued.',
    myService: 'Check my request',
    pickService: 'Choose a service',
  },
  ja: {
    title: '追加サービス申込',
    intro: 'ホストが確認して承認・却下をお知らせします。支払いが必要な場合は別途ご連絡します。',
    empty: '現在申し込める追加サービスがありません。',
    demo: 'デモモードでは申込を受け付けられません。',
    guestName: '名前またはメール',
    note: '希望日時・要望（任意）',
    submit: '申し込む',
    submitting: '申込中…',
    done: '申込を受け付けました',
    doneHint: '下の非公開リンクで承認状況を確認できます。再発行できないので保存してください。',
    myService: '申込を確認する',
    pickService: 'サービスを選択',
  },
  zh: {
    title: '申请附加服务',
    intro: '房东确认后会告知批准或拒绝。如需付款，房东会另行联系。',
    empty: '目前没有可申请的附加服务。',
    demo: '演示模式下无法受理申请。',
    guestName: '姓名或邮箱',
    note: '期望时间·备注（可选）',
    submit: '提交申请',
    submitting: '提交中…',
    done: '申请已受理',
    doneHint: '可通过下方私密链接查看批准情况。链接无法重新发放，请保存好。',
    myService: '查看我的申请',
    pickService: '选择服务',
  },
}

function usePublicGuide(slug: string) {
  const [guide, setGuide] = useState<PublicGuide | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    const load = isSupabaseConfigured
      ? fetchPublicGuide(slug)
      : Promise.resolve(loadDemoGuide(slug))
    load
      .then((result) => {
        if (!cancelled) setGuide(result)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(errorMessage(e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [slug])
  return { guide, loading, error }
}

/** 부가서비스 신청 페이지 (/g/:slug/services) */
export function ServicesPage({ slug }: { slug: string }) {
  const { locale, t } = useI18n()
  const labels = SERVICE_PAGE_LABELS[locale]
  const { guide, loading, error } = usePublicGuide(slug)
  const [serviceItemId, setServiceItemId] = useState('')
  const [guestName, setGuestName] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [doneUrl, setDoneUrl] = useState('')
  const [idempotencyKey] = useState(() => crypto.randomUUID())

  const items = guide?.serviceItems ?? []
  const selectedId = serviceItemId || items[0]?.id || ''

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy || !selectedId) return
    if (!guestName.trim()) {
      setMessage(
        locale === 'ko' ? '이름 또는 이메일을 입력해 주세요.' : 'Please enter your name or email.',
      )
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
      setMessage(errorMessage(err))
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

      {loading && <p className="mt-4 text-sm text-neutral-600">{t('loadingGuide')}</p>}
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
        <section className="mt-6 rounded-xl border p-4">
          <h2 className="font-bold break-words">{labels.done}</h2>
          <p className="mt-2 text-sm text-neutral-600 break-words">{labels.doneHint}</p>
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
                      {servicePriceLabel(item.priceKrw)}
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
      ? locale === 'ko'
        ? '확인 링크가 올바르지 않아요. 신청할 때 받은 링크 전체를 열어 주세요.'
        : 'This link is not valid. Please open the full link you received.'
      : !isSupabaseConfigured
        ? SERVICE_PAGE_LABELS[locale].demo
        : '',
  )

  useEffect(() => {
    let cancelled = false
    if (!isTokenFormat(token) || !isSupabaseConfigured) return
    fetchServiceRequestStatus(slug, token)
      .then((result) => {
        if (cancelled) return
        if (!result) {
          setError(
            locale === 'ko'
              ? '신청을 찾을 수 없어요. 링크가 만료됐거나 폐기됐을 수 있습니다.'
              : 'Request not found. The link may have expired.',
          )
        } else {
          setStatus(result)
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(errorMessage(e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [locale, slug, token])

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
        {locale === 'ko' ? '내 부가서비스 신청' : 'My service request'}
      </h1>
      {loading && <p className="mt-4 text-sm text-neutral-600">{t('loadingGuide')}</p>}
      {error && (
        <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-900 break-words">
          {error}
        </p>
      )}
      {status && (
        <section className="mt-4 rounded-xl border p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-neutral-900 px-3 py-1 text-sm font-semibold text-white break-words">
              {SERVICE_REQUEST_STATUS_LABELS[status.status]}
            </span>
            {status.serviceName && (
              <span className="font-semibold break-words">{status.serviceName}</span>
            )}
          </div>
          {status.propertyName && (
            <p className="mt-2 text-sm text-neutral-600 break-words">{status.propertyName}</p>
          )}
          <p className="mt-1 text-sm font-semibold break-words">
            {servicePriceLabel(status.priceKrw)}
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
            <p className="mt-3 text-xs text-neutral-500 break-words">
              {formatDateTime(status.createdAt, locale)}
            </p>
          )}
        </section>
      )}
    </main>
  )
}
