import { useEffect, useRef, useState } from 'react'
import { fetchPublicGuide, recordSelfHelp, type PublicGuide } from '../lib/api'
import { requestFormUrl, requestTypeForCategory } from '../lib/requests'
import {
  filterContentsByCategory,
  guideCategories,
  guideContentUrl,
  guideUrl,
  priorityContents,
  quickLinksFor,
} from '../lib/publicGuide'
import { loadDemoGuide, loadSampleGuide } from '../lib/demoGuide'
import { isSupabaseConfigured } from '../lib/supabase'
import { checkoutUrl, feedbackUrl } from '../lib/checkout'
import { appRootUrl } from '../lib/basePath'
import { LanguageSwitcher, useI18n } from '../lib/i18n'
import Logo from './Logo'
import { localizedContent } from '../lib/competitor'
import { safeExternalUrl, safeImageUrl, safeMailtoHref } from '../lib/security'
import { hasPublicBasics } from '../lib/propertyBasics'
import { guideCategoryLabel } from '../lib/categories'
import { withLoadTimeout } from '../lib/loadTimeout'
import { LoadingSpinner } from './ListNotice'
import EmergencyBanner from './EmergencyBanner'
import { shareTrackingLabel } from '../lib/adminOps'
import {
  GuideSearch,
  LocalPlacesSection,
  ServiceSection,
  WifiCard,
} from './GuestExtras'

function GuideImage({
  src,
  alt,
  className,
}: {
  src: string
  alt: string
  className: string
}) {
  const { t } = useI18n()
  const [failed, setFailed] = useState(false)
  const safeSrc = safeImageUrl(src)
  if (failed || !safeSrc) {
    return (
      <p className="mt-4 rounded-xl bg-neutral-100 p-4 text-sm text-neutral-700 break-words">
        {t('photoLoadFailed')}
      </p>
    )
  }
  return (
    <img
      src={safeSrc}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={className}
    />
  )
}

function GuideVideo({ src }: { src: string }) {
  const { t } = useI18n()
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <p className="mt-2 rounded-xl bg-neutral-100 p-4 text-sm text-neutral-700 break-words">
        {t('videoLoadFailed')}
      </p>
    )
  }
  return (
    <video
      controls
      playsInline
      preload="metadata"
      src={src}
      aria-label={t('watchVideo')}
      onError={() => setFailed(true)}
      className="mt-2 w-full rounded-xl border bg-black"
    />
  )
}

/** 대표사진 갤러리: 큰 사진 + 썸네일·이전/다음으로 넘겨보기 */
function CoverGallery({ name, urls }: { name: string; urls: string[] }) {
  const { t } = useI18n()
  const [index, setIndex] = useState(0)
  const [failed, setFailed] = useState<Set<string>>(new Set())
  const visible = urls
    .map((url) => safeImageUrl(url))
    .filter((url): url is string => Boolean(url) && !failed.has(url as string))
  if (visible.length === 0) {
    return urls.length > 0 ? (
      <p className="mt-4 rounded-xl bg-neutral-100 p-4 text-sm text-neutral-700 break-words">
        {t('photoLoadFailed')}
      </p>
    ) : null
  }
  const current = visible[Math.min(index, visible.length - 1)]
  return (
    <section aria-label={`${name} ${t('coverPhotos')}`} className="mt-4">
      <img
        key={current}
        src={current}
        alt={name}
        onError={() =>
          setFailed((prev) => new Set(prev).add(current))
        }
        className="aspect-[4/3] w-full rounded-xl border object-cover"
      />
      {visible.length > 1 && (
        <>
          <div className="mt-2 flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label={t('prevPhoto')}
              onClick={() =>
                setIndex((prev) => (prev - 1 + visible.length) % visible.length)
              }
              className="min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold"
            >
              ← {t('prev')}
            </button>
            <span className="text-sm text-neutral-600">
              {Math.min(index, visible.length - 1) + 1} / {visible.length}
            </span>
            <button
              type="button"
              aria-label={t('nextPhoto')}
              onClick={() => setIndex((prev) => (prev + 1) % visible.length)}
              className="min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold"
            >
              {t('next')} →
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {visible.map((url, i) => (
              <button
                key={url}
                type="button"
                aria-label={`${t('coverPhotos')} ${i + 1} ${t('viewPhoto')}`}
                aria-pressed={url === current}
                onClick={() => setIndex(i)}
                className={`min-h-11 overflow-hidden rounded-lg border ${
                  url === current ? 'border-neutral-900' : ''
                }`}
              >
                <img
                  src={url}
                  alt=""
                  loading="lazy"
                  onError={() => setFailed((prev) => new Set(prev).add(url))}
                  className="h-14 w-14 object-cover"
                />
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  )
}

function GuideWatermark({ name, shareCode }: { name: string; shareCode?: string }) {
  const { t } = useI18n()
  const label = shareTrackingLabel(name, shareCode)
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      <span className="absolute top-1/3 left-1/2 -translate-x-1/2 -rotate-12 text-2xl font-extrabold whitespace-nowrap text-neutral-900/5 select-none">
        {t('guideWatermark', { label })}
      </span>
      <span className="absolute right-3 bottom-24 text-[11px] font-semibold text-neutral-400 select-none">
        {label}
      </span>
    </div>
  )
}

export default function PublicGuidePage({
  slug,
  contentId,
  sample = false,
}: {
  slug: string
  contentId?: string
  sample?: boolean
}) {
  const { locale, t } = useI18n()
  const [guide, setGuide] = useState<PublicGuide | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [selfHelp, setSelfHelp] = useState<'resolved' | 'unresolved' | ''>('')
  const [category, setCategory] = useState('')
  // 샘플은 /g/sample/... 로 이탈하지 않고 같은 화면 안에서 상세를 연다.
  // 언어 상태가 그대로 유지되고, 돌아올 때 스크롤 위치를 복원한다.
  const [sampleContentId, setSampleContentId] = useState<string | null>(null)
  const sampleScrollY = useRef(0)
  const effectiveContentId = sample ? (sampleContentId ?? undefined) : contentId

  function openSampleContent(id: string) {
    sampleScrollY.current = window.scrollY
    setSelfHelp('')
    setSampleContentId(id)
    window.scrollTo({ top: 0 })
  }
  function closeSampleContent() {
    setSampleContentId(null)
    requestAnimationFrame(() => window.scrollTo({ top: sampleScrollY.current }))
  }

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(false)
    const load = sample
      ? Promise.resolve(loadSampleGuide())
      : isSupabaseConfigured
        ? fetchPublicGuide(slug)
        : Promise.resolve(loadDemoGuide(slug))
    withLoadTimeout(load)
      .then((result) => {
        if (!cancelled) setGuide(result)
      })
      .catch(() => {
        if (!cancelled) setError(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [slug, sample])

  useEffect(() => {
    if (!guide) return
    const previous = document.title
    document.title = `${guide.property.name} · Stay Concierge`
    return () => {
      document.title = previous
    }
  }, [guide])

  if (loading) {
    return (
      <main className="mx-auto max-w-xl px-4 pt-10 pb-36 sm:px-5">
        <div className="flex justify-end">
          <LanguageSwitcher />
        </div>
        <LoadingSpinner label={t('loadingGuide')} />
        <EmergencyBanner />
      </main>
    )
  }

  if (error) {
    return (
      <main className="mx-auto max-w-xl px-4 pt-10 pb-36 sm:px-5">
        <div className="flex justify-end">
          <LanguageSwitcher />
        </div>
        <h1 className="mt-4 text-xl font-bold break-words">{t('guideLoadFailed')}</h1>
        <p className="mt-2 text-sm text-neutral-600 break-words">{t('networkRetry')}</p>
        <button
          onClick={() => window.location.reload()}
          aria-label={t('retry')}
          className="mt-4 min-h-11 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white"
        >
          {t('retry')}
        </button>
        <EmergencyBanner />
      </main>
    )
  }

  if (!guide) {
    return (
      <main className="mx-auto max-w-xl px-4 pt-10 pb-36 sm:px-5">
        <div className="flex justify-end">
          <LanguageSwitcher />
        </div>
        <h1 className="mt-4 text-xl font-bold break-words">{t('guideUnavailable')}</h1>
        <p className="mt-2 text-sm text-neutral-600 break-words">{t('contactOperator')}</p>
        <EmergencyBanner />
      </main>
    )
  }

  const { property, contents, wifi, localPlaces, serviceItems, translations } = guide
  const origin = window.location.origin
  const selected = effectiveContentId ? contents.find((c) => c.id === effectiveContentId) : undefined
  const selectedText = selected
    ? localizedContent(selected, translations.filter((row) => row.contentId === selected.id), locale)
    : null

  if (effectiveContentId) {
    return (
      <main className="relative mx-auto max-w-xl px-4 pt-8 pb-36 sm:px-5">
        <GuideWatermark name={property.name} shareCode={property.shareCode} />
        <div className="flex items-center justify-between gap-3">
          {sample ? (
            <button
              type="button"
              onClick={closeSampleContent}
              aria-label={t('backToGuide')}
              className="inline-flex min-h-11 items-center text-sm underline break-words"
            >
              {locale === 'ko'
                ? `← ${property.name} ${t('backToGuide')}`
                : `← ${t('backToGuide')} · ${property.name}`}
            </button>
          ) : (
            <a
              href={guideUrl(origin, slug)}
              aria-label={t('backToGuide')}
              className="inline-flex min-h-11 items-center text-sm underline break-words"
            >
              {locale === 'ko'
                ? `← ${property.name} ${t('backToGuide')}`
                : `← ${t('backToGuide')} · ${property.name}`}
            </a>
          )}
          <LanguageSwitcher />
        </div>
        {sample && (
          <p role="note" className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 break-words">
            {t('sampleNotice')}
          </p>
        )}
        {selected ? (
          <article className="mt-4">
            <p className="text-sm font-semibold text-neutral-500 break-words">
              {guideCategoryLabel(selected.category, t)}
            </p>
            <h1 className="mt-1 text-2xl font-bold break-words">
              {selectedText?.title ?? selected.title}
            </h1>
            {selected.productName && (
              <p className="mt-1 text-sm text-neutral-600 break-words">
                {t('product')}: {selected.productName}
              </p>
            )}
            {selected.imageUrl && (
              <GuideImage
                key={selected.imageUrl}
                src={selected.imageUrl}
                alt={selectedText?.title ?? selected.title}
                className="mt-4 w-full rounded-xl border object-cover"
              />
            )}
            {safeExternalUrl(selected.videoUrl)?.startsWith('https://') && (
              <section className="mt-4">
                <h2 className="text-sm font-semibold break-words">{t('watchVideo')}</h2>
                <GuideVideo
                  key={selected.videoUrl}
                  src={safeExternalUrl(selected.videoUrl) ?? ''}
                />
              </section>
            )}
            <p className="mt-4 leading-relaxed whitespace-pre-wrap break-words">
              {selectedText?.body ?? selected.body}
            </p>
            {safeExternalUrl(selected.linkUrl) && (
              <a
                href={safeExternalUrl(selected.linkUrl) ?? undefined}
                target="_blank"
                rel="noreferrer"
                aria-label={t('referenceLink')}
                className="mt-4 inline-flex min-h-11 items-center text-sm underline break-words"
              >
                {t('referenceLink')}
              </a>
            )}
            <section className="mt-8 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
              <h2 className="text-lg font-extrabold tracking-tight text-neutral-950 break-words">{t('resolvedQuestion')}</h2>
              {selfHelp === 'resolved' ? (
                <p className="mt-2 text-sm text-neutral-700 break-words">
                  {t('resolvedThanks')}
                </p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    onClick={() => {
                      setSelfHelp('resolved')
                      if (isSupabaseConfigured && !sample) {
                        void recordSelfHelp({
                          slug,
                          contentId: selected.id,
                          result: 'resolved',
                        }).catch(() => undefined)
                      }
                    }}
                    aria-label={t('resolved')}
                    className="min-h-11 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white break-words"
                  >
                    {t('resolved')}
                  </button>
                  {sample ? (
                    <span className="inline-flex min-h-11 items-center rounded-lg border border-dashed px-4 py-2 font-semibold text-neutral-600 break-words" aria-disabled="true">
                      {t('sampleActionDisabled')}
                    </span>
                  ) : (
                  <a
                    href={requestFormUrl(
                      origin,
                      slug,
                      requestTypeForCategory(selected.category),
                    )}
                    onClick={() => {
                      setSelfHelp('unresolved')
                      if (isSupabaseConfigured && !sample) {
                        void recordSelfHelp({
                          slug,
                          contentId: selected.id,
                          result: 'unresolved',
                        }).catch(() => undefined)
                      }
                    }}
                    aria-label={t('unresolvedRequest')}
                    className="inline-flex min-h-11 items-center rounded-lg border px-4 py-2 font-semibold break-words"
                  >
                    {t('unresolvedRequest')}
                  </a>
                  )}
                </div>
              )}
            </section>
          </article>
        ) : guide.contentsLoadFailed ? (
          <div className="mt-6 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
            <p className="break-words">{t('guidePartialNotice')}</p>
            <button
              onClick={() => window.location.reload()}
              aria-label={t('retry')}
              className="mt-3 min-h-11 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white"
            >
              {t('retry')}
            </button>
          </div>
        ) : (
          <p className="mt-6 rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600 break-words">
            {t('contentUnavailable')}
          </p>
        )}
        <EmergencyBanner />
      </main>
    )
  }

  const priority = priorityContents(contents)

  return (
    <main className="relative mx-auto max-w-xl px-4 pt-8 pb-36 sm:px-5">
        <GuideWatermark name={property.name} shareCode={property.shareCode} />
      <div className="flex items-center justify-between gap-3">
<Logo size="sm" />
        <LanguageSwitcher />
      </div>
      <h1 className="mt-1 text-3xl font-bold break-words">{property.name}</h1>
      <p className="mt-1 text-sm text-neutral-600 break-words">
        {property.type} {t('livingGuide')}
      </p>
      {sample && (
        <div role="note" className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4">
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
            {t('sampleBadge')}
          </span>
          <p className="mt-2 text-sm text-amber-900 break-words">{t('sampleNotice')}</p>
          <a
            href={appRootUrl(origin)}
            className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold underline break-words"
          >
            {t('backToLogin')}
          </a>
        </div>
      )}
      {guide.contentsLoadFailed && (
        <div role="status" className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
          <p className="break-words">{t('guidePartialNotice')}</p>
          <button
            onClick={() => window.location.reload()}
            aria-label={t('retry')}
            className="mt-3 min-h-11 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white"
          >
            {t('retry')}
          </button>
        </div>
      )}
      <nav aria-label={t('quickLinks')} className="mt-4">
        <ul className="flex flex-wrap gap-2">
          {quickLinksFor({
            hasWifi: Boolean(wifi.ssid.trim()),
            hasPriority: priority.length > 0,
            hasContents: contents.length > 0,
            hasPlaces: localPlaces.length > 0,
            hasServices: true,
          }).map((link) => (
            <li key={link.id}>
              <a
                href={`#${link.anchor}`}
                className="inline-flex min-h-11 items-center rounded-full border px-3 py-2 text-sm font-semibold break-words"
              >
                {link.id === 'wifi'
                  ? t('wifi')
                  : link.id === 'frequent'
                    ? t('frequentGuides')
                    : link.id === 'allGuides'
                      ? t('allGuides')
                      : link.id === 'nearby'
                        ? t('nearbyPlaces')
                        : link.id === 'services'
                          ? t('services')
                          : t('checkout')}
              </a>
            </li>
          ))}
          {!sample && (
            <li>
              <a
                href={requestFormUrl(origin, slug)}
                className="inline-flex min-h-11 items-center rounded-full bg-neutral-900 px-3 py-2 text-sm font-semibold text-white break-words"
              >
                {t('helpRequest')}
              </a>
            </li>
          )}
        </ul>
      </nav>
      <CoverGallery
        name={property.name}
        urls={
          property.coverImageUrls?.length
            ? property.coverImageUrls
            : property.coverImageUrl
              ? [property.coverImageUrl]
              : []
        }
      />

      {hasPublicBasics(property.basics) && (
        <section
          aria-label={t('publicBasicsTitle')}
          className="mt-6 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm"
        >
          <h2 className="text-lg font-extrabold tracking-tight text-neutral-950 break-words">
            {t('publicBasicsTitle')}
          </h2>
          <dl className="mt-3 space-y-2 text-[15px] leading-relaxed">
            {(property.basics.checkInTime || property.basics.checkOutTime) && (
              <div className="flex flex-wrap gap-x-2">
                <dt className="font-bold text-neutral-950">{t('checkInTime')} / {t('checkOutTime')}</dt>
                <dd className="text-neutral-700">
                  {t('publicCheckInOut', {
                    checkIn: property.basics.checkInTime || '—',
                    checkOut: property.basics.checkOutTime || '—',
                  })}
                </dd>
              </div>
            )}
            {property.basics.maxGuests && (
              <div className="flex flex-wrap gap-x-2">
                <dt className="font-bold text-neutral-950">{t('maxGuests')}</dt>
                <dd className="text-neutral-700">
                  {t('publicMaxGuests', { count: property.basics.maxGuests })}
                </dd>
              </div>
            )}
            {property.basics.address && (
              <div className="flex flex-wrap gap-x-2">
                <dt className="font-bold text-neutral-950">{t('publicAddressLabel')}</dt>
                <dd className="text-neutral-700 break-words">{property.basics.address}</dd>
              </div>
            )}
            {property.basics.operatorName && (
              <div className="flex flex-wrap gap-x-2">
                <dt className="font-bold text-neutral-950">{t('publicOperator')}</dt>
                <dd className="text-neutral-700 break-words">{property.basics.operatorName}</dd>
              </div>
            )}
            {property.basics.operatorPhone && (
              <div className="flex flex-wrap items-center gap-x-2">
                <dt className="font-bold text-neutral-950">{t('publicPhone')}</dt>
                <dd>
                  <a
                    href={`tel:${property.basics.operatorPhone.replace(/[^+\d]/g, '')}`}
                    className="inline-flex min-h-11 items-center font-semibold text-blue-900 underline underline-offset-4"
                  >
                    {property.basics.operatorPhone}
                  </a>
                </dd>
              </div>
            )}
            {property.basics.operatorEmail && (
              <div className="flex flex-wrap items-center gap-x-2">
                <dt className="font-bold text-neutral-950">{t('publicEmail')}</dt>
                <dd className="min-w-0">
                  {safeMailtoHref(property.basics.operatorEmail) ? (
                    <a
                      href={safeMailtoHref(property.basics.operatorEmail) ?? undefined}
                      className="inline-flex min-h-11 items-center font-semibold break-all text-blue-900 underline underline-offset-4"
                    >
                      {property.basics.operatorEmail}
                    </a>
                  ) : (
                    <span className="inline-flex min-h-11 items-center font-semibold break-all">
                      {property.basics.operatorEmail}
                    </span>
                  )}
                </dd>
              </div>
            )}
          </dl>
        </section>
      )}

      <WifiCard wifi={wifi} />

      <GuideSearch slug={slug} contents={contents} translations={translations} sample={sample} onSelectSample={sample ? openSampleContent : undefined} />

      {priority.length > 0 && (
        <section id="frequent-guides" className="mt-6 scroll-mt-4">
          <h2 className="text-lg font-extrabold tracking-tight text-neutral-950 break-words">{t('frequentGuides')}</h2>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {priority.map((item) => {
              const text = localizedContent(item, translations.filter((row) => row.contentId === item.id), locale)
              return (
                <a
                  key={item.id}
                  href={sample ? '#sample-guide' : guideContentUrl(origin, slug, item.id)}
                  onClick={sample ? (e) => { e.preventDefault(); openSampleContent(item.id) } : undefined}
                  aria-label={text.title}
                  className="min-h-11 rounded-xl border p-3 break-words"
                >
                  <span className="text-xs font-semibold text-neutral-500 break-words">
                    {guideCategoryLabel(item.category, t)}
                  </span>
                  <span className="mt-1 block font-semibold break-words">{text.title}</span>
                </a>
              )
            })}
            {sample ? (
              <div className="min-h-11 rounded-xl border border-dashed p-3 break-words" aria-disabled="true">
                <span className="text-xs font-semibold text-neutral-600 break-words">{t('helpRequest')}</span>
                <span className="mt-1 block font-semibold break-words">{t('requestOperator')}</span>
                <span className="mt-1 block text-xs text-neutral-600 break-words">{t('sampleActionDisabled')}</span>
              </div>
            ) : (
            <a
              href={requestFormUrl(origin, slug)}
              aria-label={t('requestOperator')}
              className="min-h-11 rounded-xl border p-3 break-words"
            >
              <span className="text-xs font-semibold text-neutral-500 break-words">
                {t('helpRequest')}
              </span>
              <span className="mt-1 block font-semibold break-words">{t('requestOperator')}</span>
              <span className="mt-1 block text-xs text-neutral-600 break-words">
                {t('requestHint')}
              </span>
            </a>
            )}
          </div>
        </section>
      )}

      <section id="all-guides" className="mt-8 scroll-mt-4">
        <h2 className="text-lg font-extrabold tracking-tight text-neutral-950 break-words">{t('allGuides')}</h2>
        {guideCategories(contents).length > 1 && (
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={t('guideCategoryFilter')}>
            {['', ...guideCategories(contents)].map((c) => (
              <button
                key={c || 'all'}
                type="button"
                onClick={() => setCategory(c)}
                aria-pressed={category === c}
                className={`min-h-11 rounded-full border px-3 py-2 text-sm font-semibold break-words ${
                  category === c ? 'bg-neutral-900 text-white' : ''
                }`}
              >
                {c ? guideCategoryLabel(c, t) : t('allCategories')}
              </button>
            ))}
          </div>
        )}
        {contents.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600 break-words">
            {t('noGuides')}
          </p>
        ) : (
          filterContentsByCategory(contents, category).length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed p-6 text-center text-sm text-neutral-700 break-words">
              {t('noGuidesInCategory')}
            </p>
          ) : (
          <ul className="mt-3 space-y-2">
            {filterContentsByCategory(contents, category).map((item) => {
              const text = localizedContent(item, translations.filter((row) => row.contentId === item.id), locale)
              return (
                <li key={item.id}>
                  <a
                    href={sample ? '#sample-guide' : guideContentUrl(origin, slug, item.id)}
                    onClick={sample ? (e) => { e.preventDefault(); openSampleContent(item.id) } : undefined}
                    aria-label={text.title}
                    className="block min-h-11 rounded-xl border p-3 break-words"
                  >
                    <span className="text-xs font-semibold text-neutral-500 break-words">
                      {guideCategoryLabel(item.category, t)}
                    </span>
                    <span className="mt-0.5 block font-semibold break-words">
                      {text.title}
                    </span>
                  </a>
                </li>
              )
            })}
          </ul>
          )
        )}
      </section>

      <LocalPlacesSection places={localPlaces} />

      <ServiceSection slug={slug} items={serviceItems} sample={sample} />

      <section id="checkout-feedback" className="mt-8 grid scroll-mt-4 grid-cols-2 gap-2">
        {sample ? (
          <>
            <div className="min-h-11 rounded-xl border border-dashed p-3 break-words" aria-disabled="true">
              <span className="text-xs font-semibold text-neutral-600 break-words">{t('checkout')}</span>
              <span className="mt-1 block font-semibold break-words">{t('checkoutAction')}</span>
              <span className="mt-1 block text-xs text-neutral-600 break-words">{t('sampleActionDisabled')}</span>
            </div>
            <div className="min-h-11 rounded-xl border border-dashed p-3 break-words" aria-disabled="true">
              <span className="text-xs font-semibold text-neutral-600 break-words">{t('feedback')}</span>
              <span className="mt-1 block font-semibold break-words">{t('feedbackAction')}</span>
              <span className="mt-1 block text-xs text-neutral-600 break-words">{t('sampleActionDisabled')}</span>
            </div>
          </>
        ) : (
          <>
        <a
          href={checkoutUrl(origin, slug)}
          aria-label={t('checkoutAction')}
          className="min-h-11 rounded-xl border p-3 break-words"
        >
          <span className="text-xs font-semibold text-neutral-500 break-words">
            {t('checkout')}
          </span>
          <span className="mt-1 block font-semibold break-words">{t('checkoutAction')}</span>
          <span className="mt-1 block text-xs text-neutral-600 break-words">
            {t('checkoutHint')}
          </span>
        </a>
        <a
          href={feedbackUrl(origin, slug)}
          aria-label={t('feedbackAction')}
          className="min-h-11 rounded-xl border p-3 break-words"
        >
          <span className="text-xs font-semibold text-neutral-500 break-words">
            {t('feedback')}
          </span>
          <span className="mt-1 block font-semibold break-words">{t('feedbackAction')}</span>
          <span className="mt-1 block text-xs text-neutral-600 break-words">
            {t('feedbackHint')}
          </span>
        </a>
          </>
        )}
      </section>

      {property.basics.operatorPhone && (
      <div className="mt-8 rounded-lg bg-red-50 p-3 text-sm text-red-900">
          <a
            href={`tel:${property.basics.operatorPhone.replace(/[^+\d]/g, '')}`}
            className="mt-1 inline-flex min-h-11 items-center font-bold underline underline-offset-4"
          >
            {t('publicOperator')} {property.basics.operatorPhone}
          </a>
      </div>
      )}
      <EmergencyBanner />
    </main>
  )
}
