import { friendlyErrorMessage } from '../lib/friendlyError'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  fetchPublicGuide,
  submitCheckoutReport,
  submitFeedback,
  type PublicGuide,
} from '../lib/api'
import {
  FEEDBACK_CATEGORIES,
  feedbackUrl,
  reviewGuideForScore,
  validateCheckoutReport,
  validateFeedback,
  type FeedbackCategoryKey,
} from '../lib/checkout'
import { createDemoCheckoutReport, createDemoFeedback } from '../lib/demoCheckout'
import { guideUrl } from '../lib/publicGuide'
import { isSupabaseConfigured } from '../lib/supabase'
import { loadDemoGuide } from '../lib/demoGuide'
import { LanguageSwitcher, useI18n, type Locale } from '../lib/i18n'

function errorMessage(e: unknown, locale: Locale = 'ko'): string {
  if (locale === 'ko') return friendlyErrorMessage(e)
  const raw = e instanceof Error ? e.message : ''
  return /[가-힣]/.test(raw) || !raw
    ? 'Something went wrong. Please try again shortly.'
    : raw
}

/** 검증 로직(lib)은 그대로 두고, 알려진 검증 문구만 화면 언어로 바꿔 보여준다. */
function localizeValidation(message: string, locale: Locale): string {
  if (locale === 'ko') return message
  const exact: Record<string, string> = {
    '퇴실 체크 항목을 하나 이상 확인해 주세요.':
      'Please check at least one checkout item.',
    '전체 만족도를 선택해 주세요.': 'Please select your overall satisfaction.',
    '전체 만족도를 1~5점으로 선택해 주세요.':
      'Please rate your overall satisfaction from 1 to 5.',
  }
  if (exact[message]) return exact[message]
  return message
    .replace(/^체크 항목은 최대 (\d+)개까지예요\.$/, 'You can check up to $1 items.')
    .replace(/^메모는 (\d+)자 이하로 입력해 주세요\.$/, 'Please keep your note within $1 characters.')
    .replace(
      /^(청결|안내|편의) 점수는 1~5점으로 선택해 주세요\.$/,
      (_m, label: string) => {
        const labels: Record<string, string> = {
          청결: 'Cleanliness',
          안내: 'Guide',
          편의: 'Convenience',
        }
        return `${labels[label]} must be rated from 1 to 5.`
      },
    )
    .replace(/^의견은 (\d+)자 이하로 입력해 주세요\.$/, 'Please keep your comment within $1 characters.')
}

function useGuide(slug: string) {
  const { locale } = useI18n()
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
        if (!cancelled) setError(errorMessage(e, locale))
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

  return { guide, loading, error }
}

function GuideShell({
  slug,
  loading,
  error,
  guide,
  children,
}: {
  slug: string
  loading: boolean
  error: string
  guide: PublicGuide | null
  children: (guide: PublicGuide) => React.ReactNode
}) {
  const { locale, t } = useI18n()
  const origin = window.location.origin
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
  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-5">
      <div className="flex items-center justify-between gap-3">
        <a
          href={guideUrl(origin, slug)}
          aria-label={t('backToGuide')}
          className="inline-flex min-h-11 items-center text-sm underline break-words"
        >
          {locale === 'ko'
            ? `← ${guide.property.name} ${t('backToGuide')}`
            : `← ${t('backToGuide')} · ${guide.property.name}`}
        </a>
        <LanguageSwitcher />
      </div>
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
  const { locale } = useI18n()
  const guide = reviewGuideForScore(score)
  // 언어 안에서는 점수와 무관하게 동일한 문구를 유지한다.
  const title = locale === 'ko' ? guide.title : 'Leave a review'
  const body =
    locale === 'ko'
      ? guide.body
      : 'You can leave a review on the platform where you booked. Honest notes about what was good and what could be better help the host improve.'
  return (
    <section className="mt-6 rounded-xl border p-4">
      <h2 className="font-bold break-words">{title}</h2>
      <p className="mt-1 text-sm text-neutral-700 break-words">{body}</p>
      {reviewUrl ? (
        <a
          href={reviewUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={locale === 'ko' ? '후기 작성 페이지 열기' : 'Open the review page'}
          className="mt-3 inline-flex min-h-11 items-center rounded-lg border px-4 py-2 font-semibold break-words"
        >
          {locale === 'ko' ? '후기 작성 페이지 열기' : 'Open the review page'}
        </a>
      ) : (
        <p className="mt-2 text-sm text-neutral-600 break-words">
          {locale === 'ko'
            ? '예약하신 플랫폼 앱이나 메시지에서 후기를 남기실 수 있어요.'
            : 'You can leave a review in your booking platform app or messages.'}
        </p>
      )}
    </section>
  )
}

export function CheckoutPage({ slug }: { slug: string }) {
  const { locale, t } = useI18n()
  const { guide, loading, error } = useGuide(slug)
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
    const validation = validateCheckoutReport({ checkedItems: checked, note })
    if (validation) {
      setMessage(localizeValidation(validation, locale))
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
        locale === 'ko'
          ? `퇴실 신고를 보내지 못했어요: ${errorMessage(err, locale)}`
          : `Could not send your checkout report: ${errorMessage(err, locale)}`,
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <GuideShell slug={slug} loading={loading} error={error} guide={guide}>
      {(current) => (
        <>
          <h1 className="mt-4 text-2xl font-bold break-words">
            {locale === 'ko'
              ? `${current.property.name} 퇴실 체크`
              : `${current.property.name} · ${t('checkoutTitle')}`}
          </h1>
          {done ? (
            <>
              <p className="mt-4 rounded-xl bg-neutral-100 p-4 text-sm break-words">
                {locale === 'ko'
                  ? '퇴실 신고가 접수됐어요. 운영자가 확인한 뒤 처리합니다. 신고만으로 퇴실이 확정되는 것은 아니니, 열쇠·카드 반납 등 안내를 마저 따라 주세요.'
                  : 'Your checkout report has been received. The host will review it. Reporting alone does not confirm checkout, so please finish the remaining steps such as returning keys or cards.'}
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
              className="mt-5 space-y-4 rounded-xl border p-4"
              aria-label={locale === 'ko' ? '퇴실 신고 글쓰기' : 'Write a checkout report'}
            >
              <div className="border-b pb-3">
                <p className="text-xs font-semibold text-neutral-500 break-words">
                  {locale === 'ko' ? '글쓰기 · 퇴실 신고' : 'Write · Checkout report'}
                </p>
                <label className="mt-2 block">
                  <span className="text-sm font-bold break-words">
                    {locale === 'ko' ? '제목' : 'Title'}
                  </span>
                  <input
                    readOnly
                    value={
                      locale === 'ko'
                        ? `${current.property.name} 퇴실 신고합니다`
                        : `Checkout report for ${current.property.name}`
                    }
                    aria-label={locale === 'ko' ? '제목' : 'Title'}
                    className="mt-1 min-h-11 w-full rounded-lg border bg-neutral-50 p-3 font-semibold"
                  />
                </label>
                <p className="mt-2 text-xs text-neutral-500 break-words">
                  {current.property.name} ·{' '}
                  {locale === 'ko' ? '작성자: 이용자' : 'Author: Guest'}
                </p>
              </div>
              <fieldset>
                <legend className="font-bold break-words">
                  {locale === 'ko' ? '퇴실 전 확인해 주세요' : 'Please check before checkout'}
                </legend>
                <div className="mt-3 space-y-2">
                  {current.property.checkoutItems.map((item) => (
                    <label
                      key={item}
                      className="flex min-h-11 items-start gap-2 rounded-xl border p-3 text-sm"
                    >
                      <input
                        type="checkbox"
                        aria-label={item}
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
                      <span className="break-words">{item}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="block">
                <span className="text-sm font-bold break-words">
                  {locale === 'ko' ? '내용' : 'Details'}
                </span>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={
                  locale === 'ko' ? '운영자에게 남길 메모 (선택)' : 'Note for the host (optional)'
                }
                aria-label={
                  locale === 'ko' ? '운영자에게 남길 메모 (선택)' : 'Note for the host (optional)'
                }
                rows={5}
                maxLength={500}
                className="mt-1 w-full rounded-lg border p-3"
              />
              </label>
              <p className="text-xs text-neutral-500 break-words">
                {locale === 'ko'
                  ? '신고하면 운영자에게 알림이 갑니다. 운영자 확인 전에는 숙소 상태가 바뀌지 않습니다.'
                  : 'The host will be notified when you report. The property status does not change until the host confirms.'}
              </p>
              <button
                disabled={busy}
                aria-label={
                  busy
                    ? locale === 'ko'
                      ? '보내는 중…'
                      : 'Sending…'
                    : locale === 'ko'
                      ? '글 등록하기 (퇴실 신고)'
                      : 'Report checkout'
                }
                className="min-h-11 w-full rounded-lg bg-neutral-900 p-3 font-semibold text-white disabled:opacity-50 break-words"
              >
                {busy
                  ? locale === 'ko'
                    ? '보내는 중…'
                    : 'Sending…'
                  : locale === 'ko'
                    ? '글 등록하기 (퇴실 신고)'
                    : 'Report checkout'}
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
  const { locale } = useI18n()
  return (
    <fieldset>
      <legend className="text-sm font-bold break-words">
        {label}
        {required ? '' : locale === 'ko' ? ' (선택)' : ' (optional)'}
      </legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {[1, 2, 3, 4, 5].map((score) => (
          <button
            key={score}
            type="button"
            aria-pressed={value === score}
            aria-label={
              locale === 'ko' ? `${label} ${score}점` : `${label}: ${score} out of 5`
            }
            onClick={() => onChange(score)}
            className={`min-h-11 min-w-11 rounded-lg border px-3 py-2 font-semibold ${
              value === score ? 'border-neutral-900 bg-neutral-900 text-white' : ''
            }`}
          >
            {locale === 'ko' ? `${score}점` : score}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

const FEEDBACK_CATEGORY_LABELS_EN: Record<FeedbackCategoryKey, string> = {
  cleanliness: 'Cleanliness',
  guide: 'Guide',
  convenience: 'Convenience',
}

export function FeedbackPage({ slug }: { slug: string }) {
  const { locale, t } = useI18n()
  const { guide, loading, error } = useGuide(slug)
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
    const validation = validateFeedback({
      overallScore: overall ?? 0,
      cleanlinessScore: scores.cleanliness,
      guideScore: scores.guide,
      convenienceScore: scores.convenience,
      comment,
    })
    if (validation || overall == null) {
      setMessage(localizeValidation(validation ?? '전체 만족도를 선택해 주세요.', locale))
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
        locale === 'ko'
          ? `만족도를 보내지 못했어요: ${errorMessage(err, locale)}`
          : `Could not send your feedback: ${errorMessage(err, locale)}`,
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <GuideShell slug={slug} loading={loading} error={error} guide={guide}>
      {(current) => (
        <>
          <h1 className="mt-4 text-2xl font-bold break-words">
            {locale === 'ko'
              ? `${current.property.name} 만족도`
              : `${current.property.name} · ${t('feedbackTitle')}`}
          </h1>
          {done ? (
            <>
              <p className="mt-4 rounded-xl bg-neutral-100 p-4 text-sm break-words">
                {locale === 'ko'
                  ? '응답해 주셔서 감사합니다. 익명으로 운영자에게 전달됩니다.'
                  : 'Thank you for your response. It will be shared with the host anonymously.'}
              </p>
              {/* 점수와 무관하게 같은 후기 안내를 보여준다. */}
              <ReviewGuideBox score={overall} reviewUrl={current.property.reviewUrl} />
            </>
          ) : (
            <form
              onSubmit={(e) => void handleSubmit(e, current)}
              className="mt-5 space-y-5 rounded-xl border p-4"
              aria-label={locale === 'ko' ? '만족도 글쓰기' : 'Write feedback'}
            >
              <div className="border-b pb-3">
                <p className="text-xs font-semibold text-neutral-500 break-words">
                  {locale === 'ko' ? '글쓰기 · 만족도' : 'Write · Feedback'}
                </p>
                <label className="mt-2 block">
                  <span className="text-sm font-bold break-words">
                    {locale === 'ko' ? '제목' : 'Title'}
                  </span>
                  <input
                    readOnly
                    value={
                      locale === 'ko'
                        ? `${current.property.name} 만족도 후기`
                        : `Feedback for ${current.property.name}`
                    }
                    aria-label={locale === 'ko' ? '제목' : 'Title'}
                    className="mt-1 min-h-11 w-full rounded-lg border bg-neutral-50 p-3 font-semibold"
                  />
                </label>
                <p className="mt-2 text-xs text-neutral-500 break-words">
                  {current.property.name} ·{' '}
                  {locale === 'ko' ? '작성자: 익명' : 'Author: Anonymous'}
                </p>
              </div>
              <p className="text-sm text-neutral-600 break-words">
                {locale === 'ko'
                  ? '익명 응답이에요. 이름이나 연락처는 수집하지 않습니다.'
                  : 'This response is anonymous. We do not collect your name or contact details.'}
              </p>
              <ScorePicker
                label={locale === 'ko' ? '전체 만족도' : 'Overall satisfaction'}
                value={overall}
                onChange={setOverall}
                required
              />
              {FEEDBACK_CATEGORIES.map(({ key, label }) => (
                <ScorePicker
                  key={key}
                  label={locale === 'ko' ? label : FEEDBACK_CATEGORY_LABELS_EN[key]}
                  value={scores[key]}
                  onChange={(value) =>
                    setScores((prev) => ({ ...prev, [key]: value }))
                  }
                />
              ))}
              <label className="block">
                <span className="text-sm font-bold break-words">
                  {locale === 'ko' ? '내용' : 'Details'}
                </span>
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder={
                  locale === 'ko'
                    ? '좋았던 점이나 아쉬웠던 점 (선택)'
                    : 'What was good or could be better (optional)'
                }
                aria-label={
                  locale === 'ko'
                    ? '좋았던 점이나 아쉬웠던 점 (선택)'
                    : 'What was good or could be better (optional)'
                }
                rows={6}
                maxLength={1000}
                className="mt-1 w-full rounded-lg border p-3"
              />
              </label>
              <button
                disabled={busy}
                aria-label={
                  busy
                    ? locale === 'ko'
                      ? '보내는 중…'
                      : 'Sending…'
                    : locale === 'ko'
                      ? '글 등록하기 (만족도)'
                      : 'Send feedback'
                }
                className="min-h-11 w-full rounded-lg bg-neutral-900 p-3 font-semibold text-white disabled:opacity-50 break-words"
              >
                {busy
                  ? locale === 'ko'
                    ? '보내는 중…'
                    : 'Sending…'
                  : locale === 'ko'
                    ? '글 등록하기 (만족도)'
                    : 'Send feedback'}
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
