import { friendlyErrorMessage } from '../lib/friendlyError'
import { LogoSymbol } from './Logo'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  fetchCheckoutGuide,
  fetchPublicGuide,
  submitCheckoutReport,
  submitFeedback,
  type PublicGuide,
} from '../lib/api'
import { loadGuideWithFallback } from '../lib/formUx'
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_CATEGORY_LABEL_KEYS,
  feedbackUrl,
  localizedCheckoutItem,
  reviewGuideForScore,
  validateCheckoutReport,
  validateFeedback,
  type FeedbackCategoryKey,
} from '../lib/checkout'
import { createDemoCheckoutReport, createDemoFeedback } from '../lib/demoCheckout'
import { guideUrl } from '../lib/publicGuide'
import { isSupabaseConfigured } from '../lib/supabase'
import { loadDemoGuide } from '../lib/demoGuide'
import { LanguageSwitcher, useI18n } from '../lib/i18n'
import { safeExternalUrl } from '../lib/security'
import { withLoadTimeout } from '../lib/loadTimeout'
import { LoadingSpinner } from './ListNotice'


function useGuide(slug: string) {
  const { locale } = useI18n()
  const [guide, setGuide] = useState<PublicGuide | null>(null)
  const [partial, setPartial] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    // 퇴실·만족도는 숙소 기본 정보만으로 동작한다.
    // 안내 본문 조회 실패가 제출까지 막지 않게 부분 허용한다.
    const load = isSupabaseConfigured
      ? loadGuideWithFallback(
          () => fetchPublicGuide(slug),
          () => fetchCheckoutGuide(slug),
        )
      : Promise.resolve({ guide: loadDemoGuide(slug), partial: false })
    withLoadTimeout(load)
      .then((result) => {
        if (cancelled) return
        setGuide(result.guide)
        setPartial(result.partial)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(friendlyErrorMessage(e, locale))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // locale 변경만으로 가이드를 다시 불러오지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug])

  return { guide, partial, loading, error }
}

function GuideShell({
  slug,
  loading,
  error,
  guide,
  partial,
  children,
}: {
  slug: string
  loading: boolean
  error: string
  guide: PublicGuide | null
  partial?: boolean
  children: (guide: PublicGuide) => React.ReactNode
}) {
  const { t } = useI18n()
  const origin = window.location.origin
  if (loading) {
    return (
      <main className="mx-auto max-w-xl px-4 py-10 sm:px-5">
        <div className="flex justify-end">
          <LanguageSwitcher />
        </div>
        <LoadingSpinner label={t('loadingGuide')} />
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
  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-5">
      <div className="flex items-center justify-between gap-3">
        <a
          href={guideUrl(origin, slug)}
          aria-label={t('backToGuide')}
          className="inline-flex min-h-11 items-center text-sm underline break-words"
        >
          <LogoSymbol className="mr-2 h-6 w-auto shrink-0 text-black" />
          {`← ${t('backToGuide')} · ${guide.property.name}`}
        </a>
        <LanguageSwitcher />
      </div>
      {partial && (
        <p
          role="status"
          className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 break-words"
        >
          {t('guidePartialNotice')}
        </p>
      )}
      {children(guide)}
    </main>
  )
}

/** 후기 안내: 점수와 무관하게 항상 같은 문구와 링크를 보여준다. */
export function ReviewGuideBox({
  score,
  reviewUrl,
}: {
  score: number | null
  reviewUrl: string
}) {
  const { locale, t } = useI18n()
  // 언어 안에서는 점수와 무관하게 동일한 문구를 유지한다.
  const guide = reviewGuideForScore(score, locale)
  const title = guide.title
  const body = guide.body
  return (
    <section className="mt-6 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-extrabold tracking-tight text-neutral-950 break-words">{title}</h2>
      <p className="mt-1 text-sm text-neutral-700 break-words">{body}</p>
      {safeExternalUrl(reviewUrl) ? (
        <a
          href={safeExternalUrl(reviewUrl) ?? undefined}
          target="_blank"
          rel="noreferrer"
          aria-label={t('openReviewPage')}
          className="mt-3 inline-flex min-h-11 items-center rounded-lg border px-4 py-2 font-semibold break-words"
        >
          {t('openReviewPage')}
        </a>
      ) : (
        <p className="mt-2 text-sm text-neutral-600 break-words">
          {t('reviewOnPlatform')}
        </p>
      )}
    </section>
  )
}

export function CheckoutPage({ slug }: { slug: string }) {
  const { locale, t } = useI18n()
  const { guide, partial, loading, error } = useGuide(slug)
  const [checked, setChecked] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [done, setDone] = useState(false)
  // 중복 제출 방지 키: 화면을 여는 동안 한 번만 만든다.
  const idempotencyKey = useRef(crypto.randomUUID())

  async function handleSubmit(e: FormEvent, current: PublicGuide) {
    e.preventDefault()
    if (busy) return
    const validation = validateCheckoutReport(
      { checkedItems: checked, note, allowedItems: current.property.checkoutItems },
      locale,
    )
    if (validation) {
      setMessage(validation)
      return
    }
    setBusy(true)
    setMessage('')
    try {
      if (isSupabaseConfigured) {
        await submitCheckoutReport({
          slug,
          checkedItems: checked,
          note: note.trim(),
          idempotencyKey: idempotencyKey.current,
        })
      } else {
        createDemoCheckoutReport({
          propertyId: current.property.id,
          checkedItems: checked,
          note: note.trim(),
        })
      }
      setDone(true)
    } catch (err) {
      // 입력값은 그대로 두고 오류만 알린다.
      setMessage(
        t('checkoutSendFailed', { error: friendlyErrorMessage(err, locale) }),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <GuideShell slug={slug} loading={loading} error={error} guide={guide} partial={partial}>
      {(current) => (
        <>
          <h1 className="mt-4 text-2xl font-bold break-words">
            {`${current.property.name} · ${t('checkoutTitle')}`}
          </h1>
          {done ? (
            <>
              <p className="mt-4 rounded-xl bg-neutral-100 p-4 text-sm break-words">
                {t('checkoutDoneNotice')}
              </p>
              <a
                href={feedbackUrl(window.location.origin, slug)}
                aria-label={t('feedbackAction')}
                className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white break-words"
              >
                {t('feedbackAction')}
              </a>
              <ReviewGuideBox score={null} reviewUrl={current.property.reviewUrl} />
            </>
          ) : (
            <form
              onSubmit={(e) => void handleSubmit(e, current)}
              className="mt-5 space-y-4 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm"
              aria-label={t('writeCheckoutReport')}
            >
              <div className="border-b pb-3">
                <p className="text-xs font-semibold text-neutral-500 break-words">
                  {t('writeCheckoutHeading')}
                </p>
                <label className="mt-2 block">
                  <span className="text-sm font-bold break-words">
                    {t('postTitle')}
                  </span>
                  <input
                    readOnly
                    value={t('checkoutReportTitle', { name: current.property.name })}
                    aria-label={t('postTitle')}
                    className="mt-1 min-h-11 w-full rounded-lg border bg-neutral-50 p-3 font-semibold"
                  />
                </label>
                <p className="mt-2 text-xs text-neutral-500 break-words">
                  {current.property.name} ·{' '}
                  {t('authorGuest')}
                </p>
              </div>
              <fieldset>
                <legend className="font-bold break-words">
                  {t('checkBeforeCheckout')}
                </legend>
                <div className="mt-3 space-y-2">
                  {current.property.checkoutItems.map((item) => (
                    <label
                      key={item}
                      className="flex min-h-11 items-start gap-2 rounded-xl border p-3 text-sm"
                    >
                      <input
                        type="checkbox"
                        aria-label={localizedCheckoutItem(item, locale)}
                        checked={checked.includes(item)}
                        onChange={(e) =>
                          setChecked((prev) =>
                            e.target.checked
                              ? [...prev, item]
                              : prev.filter((x) => x !== item),
                          )
                        }
                        className="mt-0.5"
                      />
                      <span className="break-words">{localizedCheckoutItem(item, locale)}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="block">
                <span className="text-sm font-bold break-words">
                  {t('postDetails')}
                </span>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('noteForHost')}
                aria-label={t('noteForHost')}
                rows={5}
                maxLength={500}
                className="mt-1 w-full rounded-lg border p-3"
              />
              </label>
              <p className="text-xs text-neutral-500 break-words">
                {t('checkoutNotifyNotice')}
              </p>
              <button
                disabled={busy}
                aria-label={busy ? t('sending') : t('submitCheckoutPost')}
                className="min-h-11 w-full rounded-lg bg-neutral-900 p-3 font-semibold text-white disabled:opacity-50 break-words"
              >
                {busy ? t('sending') : t('submitCheckoutPost')}
              </button>
              {message && (
                <p role="alert" className="text-sm text-red-700 break-words">
                  {message}
                </p>
              )}
            </form>
          )}
        </>
      )}
    </GuideShell>
  )
}

function ScorePicker({
  label,
  value,
  onChange,
  required,
}: {
  label: string
  value: number | null
  onChange: (value: number) => void
  required?: boolean
}) {
  const { t } = useI18n()
  return (
    <fieldset>
      <legend className="text-sm font-bold break-words">
        {label}
        {required ? '' : t('optionalSuffix')}
      </legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {[1, 2, 3, 4, 5].map((score) => (
          <button
            key={score}
            type="button"
            aria-pressed={value === score}
            aria-label={t('scoreAria', { label, score })}
            onClick={() => onChange(score)}
            className={`min-h-11 min-w-11 rounded-lg border px-3 py-2 font-semibold ${
              value === score ? 'border-neutral-900 bg-neutral-900 text-white' : ''
            }`}
          >
            {t('scoreLabel', { score })}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function FeedbackPage({ slug }: { slug: string }) {
  const { locale, t } = useI18n()
  const { guide, partial, loading, error } = useGuide(slug)
  const [overall, setOverall] = useState<number | null>(null)
  const [scores, setScores] = useState<Record<FeedbackCategoryKey, number | null>>({
    cleanliness: null,
    guide: null,
    convenience: null,
  })
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [done, setDone] = useState(false)
  const idempotencyKey = useRef(crypto.randomUUID())

  async function handleSubmit(e: FormEvent, current: PublicGuide) {
    e.preventDefault()
    if (busy) return
    const validation = validateFeedback(
      {
        overallScore: overall ?? 0,
        cleanlinessScore: scores.cleanliness,
        guideScore: scores.guide,
        convenienceScore: scores.convenience,
        comment,
      },
      locale,
    )
    if (validation || overall == null) {
      setMessage(validation ?? t('validateOverallRequired'))
      return
    }
    setBusy(true)
    setMessage('')
    try {
      if (isSupabaseConfigured) {
        await submitFeedback({
          slug,
          overallScore: overall,
          cleanlinessScore: scores.cleanliness,
          guideScore: scores.guide,
          convenienceScore: scores.convenience,
          comment: comment.trim(),
          idempotencyKey: idempotencyKey.current,
        })
      } else {
        createDemoFeedback({
          propertyId: current.property.id,
          overallScore: overall,
          cleanlinessScore: scores.cleanliness,
          guideScore: scores.guide,
          convenienceScore: scores.convenience,
          comment: comment.trim(),
        })
      }
      setDone(true)
    } catch (err) {
      setMessage(
        t('feedbackSendFailed', { error: friendlyErrorMessage(err, locale) }),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <GuideShell slug={slug} loading={loading} error={error} guide={guide} partial={partial}>
      {(current) => (
        <>
          <h1 className="mt-4 text-2xl font-bold break-words">
            {`${current.property.name} · ${t('feedbackTitle')}`}
          </h1>
          {done ? (
            <>
              <p className="mt-4 rounded-xl bg-neutral-100 p-4 text-sm break-words">
                {t('feedbackDoneNotice')}
              </p>
              {/* 점수와 무관하게 같은 후기 안내를 보여준다. */}
              <ReviewGuideBox score={overall} reviewUrl={current.property.reviewUrl} />
            </>
          ) : (
            <form
              onSubmit={(e) => void handleSubmit(e, current)}
              className="mt-5 space-y-5 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm"
              aria-label={t('writeFeedback')}
            >
              <div className="border-b pb-3">
                <p className="text-xs font-semibold text-neutral-500 break-words">
                  {t('writeFeedbackHeading')}
                </p>
                <label className="mt-2 block">
                  <span className="text-sm font-bold break-words">
                    {t('postTitle')}
                  </span>
                  <input
                    readOnly
                    value={t('feedbackPostTitle', { name: current.property.name })}
                    aria-label={t('postTitle')}
                    className="mt-1 min-h-11 w-full rounded-lg border bg-neutral-50 p-3 font-semibold"
                  />
                </label>
                <p className="mt-2 text-xs text-neutral-500 break-words">
                  {current.property.name} ·{' '}
                  {t('authorAnonymous')}
                </p>
              </div>
              <p className="text-sm text-neutral-600 break-words">
                {t('feedbackAnonymousNotice')}
              </p>
              <ScorePicker
                label={t('overallSatisfaction')}
                value={overall}
                onChange={setOverall}
                required
              />
              {FEEDBACK_CATEGORIES.map(({ key }) => (
                <ScorePicker
                  key={key}
                  label={t(FEEDBACK_CATEGORY_LABEL_KEYS[key])}
                  value={scores[key]}
                  onChange={(value) =>
                    setScores((prev) => ({ ...prev, [key]: value }))
                  }
                />
              ))}
              <label className="block">
                <span className="text-sm font-bold break-words">
                  {t('postDetails')}
                </span>
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder={t('feedbackCommentPlaceholder')}
                aria-label={t('feedbackCommentPlaceholder')}
                rows={6}
                maxLength={1000}
                className="mt-1 w-full rounded-lg border p-3"
              />
              </label>
              <button
                disabled={busy}
                aria-label={busy ? t('sending') : t('submitFeedbackPost')}
                className="min-h-11 w-full rounded-lg bg-neutral-900 p-3 font-semibold text-white disabled:opacity-50 break-words"
              >
                {busy ? t('sending') : t('submitFeedbackPost')}
              </button>
              {message && (
                <p role="alert" className="text-sm text-red-700 break-words">
                  {message}
                </p>
              )}
            </form>
          )}
        </>
      )}
    </GuideShell>
  )
}

export default function CheckoutPages({
  kind,
  slug,
}: {
  kind: 'checkout' | 'feedback'
  slug: string
}) {
  return kind === 'checkout' ? <CheckoutPage slug={slug} /> : <FeedbackPage slug={slug} />
}
