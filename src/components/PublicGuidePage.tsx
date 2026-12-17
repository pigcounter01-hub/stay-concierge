import { useEffect, useState } from 'react'
import { fetchPublicGuide, recordSelfHelp, type PublicGuide } from '../lib/api'
import { requestFormUrl, requestTypeForCategory } from '../lib/requests'
import { guideContentUrl, guideUrl, priorityContents } from '../lib/publicGuide'
import { loadDemoGuide } from '../lib/demoGuide'
import { isSupabaseConfigured } from '../lib/supabase'
import { checkoutUrl, feedbackUrl } from '../lib/checkout'
import { LanguageSwitcher, useI18n } from '../lib/i18n'
import { localizedContent } from '../lib/competitor'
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
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <p className="mt-4 rounded-xl bg-neutral-100 p-4 text-sm text-neutral-600 break-words">
        사진을 불러오지 못했어요. 아래 안내를 확인해 주세요.
      </p>
    )
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className={className}
    />
  )
}

/** 대표사진 갤러리: 큰 사진 + 썸네일·이전/다음으로 넘겨보기 */
function CoverGallery({ name, urls }: { name: string; urls: string[] }) {
  const [index, setIndex] = useState(0)
  const [failed, setFailed] = useState<Set<string>>(new Set())
  const visible = urls.filter((url) => !failed.has(url))
  if (visible.length === 0) {
    return urls.length > 0 ? (
      <p className="mt-4 rounded-xl bg-neutral-100 p-4 text-sm text-neutral-600 break-words">
        사진을 불러오지 못했어요. 아래 안내를 확인해 주세요.
      </p>
    ) : null
  }
  const current = visible[Math.min(index, visible.length - 1)]
  return (
    <section aria-label={`${name} 대표 사진`} className="mt-4">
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
              aria-label="이전 사진"
              onClick={() =>
                setIndex((prev) => (prev - 1 + visible.length) % visible.length)
              }
              className="min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold"
            >
              ← 이전
            </button>
            <span className="text-sm text-neutral-600">
              {Math.min(index, visible.length - 1) + 1} / {visible.length}
            </span>
            <button
              type="button"
              aria-label="다음 사진"
              onClick={() => setIndex((prev) => (prev + 1) % visible.length)}
              className="min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold"
            >
              다음 →
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {visible.map((url, i) => (
              <button
                key={url}
                type="button"
                aria-label={`대표 사진 ${i + 1} 보기`}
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

export default function PublicGuidePage({
  slug,
  contentId,
}: {
  slug: string
  contentId?: string
}) {
  const { locale, t } = useI18n()
  const [guide, setGuide] = useState<PublicGuide | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selfHelp, setSelfHelp] = useState<'resolved' | 'unresolved' | ''>('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    const load = isSupabaseConfigured
      ? fetchPublicGuide(slug)
      : Promise.resolve(loadDemoGuide(slug))
    load
      .then((result) => {
        if (!cancelled) setGuide(result)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : '안내를 불러오지 못했어요.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [slug])

  if (loading) {
    return (
      <main className="mx-auto max-w-xl px-4 py-10 sm:px-5">
        <div className="flex justify-end">
          <LanguageSwitcher />
        </div>
        <p className="mt-4 text-sm text-neutral-600">{t('loadingGuide')}</p>
      </main>
    )
  }

  if (error) {
    return (
      <main className="mx-auto max-w-xl px-4 py-10 sm:px-5">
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
      </main>
    )
  }

  if (!guide) {
    return (
      <main className="mx-auto max-w-xl px-4 py-10 sm:px-5">
        <div className="flex justify-end">
          <LanguageSwitcher />
        </div>
        <h1 className="mt-4 text-xl font-bold break-words">{t('guideUnavailable')}</h1>
        <p className="mt-2 text-sm text-neutral-600 break-words">{t('contactOperator')}</p>
      </main>
    )
  }

  const { property, contents, wifi, localPlaces, serviceItems, translations } = guide
  const origin = window.location.origin
  const selected = contentId ? contents.find((c) => c.id === contentId) : undefined
  const selectedText = selected
    ? localizedContent(selected, translations.filter((row) => row.contentId === selected.id), locale)
    : null

  if (contentId) {
    return (
      <main className="mx-auto max-w-xl px-4 py-8 sm:px-5">
        <div className="flex items-center justify-between gap-3">
          <a
            href={guideUrl(origin, slug)}
            aria-label={t('backToGuide')}
            className="inline-flex min-h-11 items-center text-sm underline break-words"
          >
            {locale === 'ko'
              ? `← ${property.name} ${t('backToGuide')}`
              : `← ${t('backToGuide')} · ${property.name}`}
          </a>
          <LanguageSwitcher />
        </div>
        {selected ? (
          <article className="mt-4">
            <p className="text-sm font-semibold text-neutral-500 break-words">
              {selected.category}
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
            {selected.videoUrl && (
              <section className="mt-4">
                <h2 className="text-sm font-semibold break-words">{t('watchVideo')}</h2>
                <video
                  controls
                  playsInline
                  preload="metadata"
                  src={selected.videoUrl}
                  aria-label={t('watchVideo')}
                  className="mt-2 w-full rounded-xl border bg-black"
                />
              </section>
            )}
            <p className="mt-4 leading-relaxed whitespace-pre-wrap break-words">
              {selectedText?.body ?? selected.body}
            </p>
            {selected.linkUrl && (
              <a
                href={selected.linkUrl}
                target="_blank"
                rel="noreferrer"
                aria-label={t('referenceLink')}
                className="mt-4 inline-flex min-h-11 items-center text-sm underline break-words"
              >
                {t('referenceLink')}
              </a>
            )}
            <section className="mt-8 rounded-xl border p-4">
              <h2 className="font-bold break-words">{t('resolvedQuestion')}</h2>
              {selfHelp === 'resolved' ? (
                <p className="mt-2 text-sm text-neutral-700 break-words">
                  {t('resolvedThanks')}
                </p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    onClick={() => {
                      setSelfHelp('resolved')
                      if (isSupabaseConfigured) {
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
                  <a
                    href={requestFormUrl(
                      origin,
                      slug,
                      requestTypeForCategory(selected.category),
                    )}
                    onClick={() => {
                      setSelfHelp('unresolved')
                      if (isSupabaseConfigured) {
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
                </div>
              )}
              <p className="mt-3 text-xs text-neutral-500 break-words">{t('emergency')}</p>
            </section>
          </article>
        ) : (
          <p className="mt-6 rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600 break-words">
            {t('contentUnavailable')}
          </p>
        )}
      </main>
    )
  }

  const priority = priorityContents(contents)

  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold tracking-wide text-neutral-500 break-words">
          Stay Concierge LITE
        </p>
        <LanguageSwitcher />
      </div>
      <h1 className="mt-1 text-3xl font-bold break-words">{property.name}</h1>
      <p className="mt-1 text-sm text-neutral-600 break-words">
        {property.type} {t('livingGuide')}
      </p>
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

      <WifiCard wifi={wifi} />

      <GuideSearch slug={slug} contents={contents} translations={translations} />

      {priority.length > 0 && (
        <section className="mt-6">
          <h2 className="font-bold break-words">{t('frequentGuides')}</h2>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {priority.map((item) => {
              const text = localizedContent(item, translations.filter((row) => row.contentId === item.id), locale)
              return (
                <a
                  key={item.id}
                  href={guideContentUrl(origin, slug, item.id)}
                  aria-label={text.title}
                  className="min-h-11 rounded-xl border p-3 break-words"
                >
                  <span className="text-xs font-semibold text-neutral-500 break-words">
                    {item.category}
                  </span>
                  <span className="mt-1 block font-semibold break-words">{text.title}</span>
                </a>
              )
            })}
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
          </div>
        </section>
      )}

      <section className="mt-8">
        <h2 className="font-bold break-words">{t('allGuides')}</h2>
        {contents.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600 break-words">
            {t('noGuides')}
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {contents.map((item) => {
              const text = localizedContent(item, translations.filter((row) => row.contentId === item.id), locale)
              return (
                <li key={item.id}>
                  <a
                    href={guideContentUrl(origin, slug, item.id)}
                    aria-label={text.title}
                    className="block min-h-11 rounded-xl border p-3 break-words"
                  >
                    <span className="text-xs font-semibold text-neutral-500 break-words">
                      {item.category}
                    </span>
                    <span className="mt-0.5 block font-semibold break-words">
                      {text.title}
                    </span>
                  </a>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <LocalPlacesSection places={localPlaces} />

      <ServiceSection slug={slug} items={serviceItems} />

      <section className="mt-8 grid grid-cols-2 gap-2">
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
      </section>

      <p className="mt-8 rounded-lg bg-red-50 p-3 text-sm text-red-900 break-words">
        {t('emergency')}
      </p>
    </main>
  )
}
