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
import { loadDemoGuide } from './PublicGuidePage'

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : '알 수 없는 오류가 발생했어요.'
}

function useGuide(slug: string) {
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
  const origin = window.location.origin
  if (loading) {
    return (
      <main className="mx-auto max-w-xl px-5 py-10">
        <p className="text-sm text-neutral-600">불러오는 중…</p>
      </main>
    )
  }
  if (error) {
    return (
      <main className="mx-auto max-w-xl px-5 py-10">
        <h1 className="text-xl font-bold">불러오지 못했어요</h1>
        <p className="mt-2 text-sm text-neutral-600">
          네트워크를 확인하고 다시 시도해 주세요. 급한 일은 예약 플랫폼 메시지로
          운영자에게 연락해 주세요.
        </p>
        <button
          onClick={() => window.location.reload()}
          className="mt-4 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white"
        >
          다시 시도
        </button>
      </main>
    )
  }
  if (!guide) {
    return (
      <main className="mx-auto max-w-xl px-5 py-10">
        <h1 className="text-xl font-bold">안내가 종료됐거나 아직 발행되지 않았어요</h1>
        <p className="mt-2 text-sm text-neutral-600">
          숙소 운영자에게 예약 플랫폼 메시지로 문의해 주세요.
        </p>
      </main>
    )
  }
  return (
    <main className="mx-auto max-w-xl px-5 py-8">
      <a href={guideUrl(origin, slug)} className="text-sm underline">
        ← {guide.property.name} 안내로 돌아가기
      </a>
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
  const guide = reviewGuideForScore(score)
  return (
    <section className="mt-6 rounded-xl border p-4">
      <h2 className="font-bold">{guide.title}</h2>
      <p className="mt-1 text-sm text-neutral-700">{guide.body}</p>
      {reviewUrl ? (
        <a
          href={reviewUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-3 inline-block rounded-lg border px-4 py-2 font-semibold"
        >
          후기 작성 페이지 열기
        </a>
      ) : (
        <p className="mt-2 text-sm text-neutral-600">
          예약하신 플랫폼 앱이나 메시지에서 후기를 남기실 수 있어요.
        </p>
      )}
    </section>
  )
}

export function CheckoutPage({ slug }: { slug: string }) {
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
      setMessage(`퇴실 신고를 보내지 못했어요: ${errorMessage(err)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <GuideShell slug={slug} loading={loading} error={error} guide={guide}>
      {(current) => (
        <>
          <h1 className="mt-4 text-2xl font-bold break-words">
            {current.property.name} 퇴실 체크
          </h1>
          {done ? (
            <>
              <p className="mt-4 rounded-xl bg-neutral-100 p-4 text-sm">
                퇴실 신고가 접수됐어요. 운영자가 확인한 뒤 처리합니다. 신고만으로
                퇴실이 확정되는 것은 아니니, 열쇠·카드 반납 등 안내를 마저
                따라 주세요.
              </p>
              <a
                href={feedbackUrl(window.location.origin, slug)}
                className="mt-4 inline-block rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white"
              >
                만족도 남기기
              </a>
              <ReviewGuideBox score={null} reviewUrl={current.property.reviewUrl} />
            </>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e, current)} className="mt-5 space-y-4">
              <fieldset>
                <legend className="font-bold">퇴실 전 확인해 주세요</legend>
                <div className="mt-3 space-y-2">
                  {current.property.checkoutItems.map((item) => (
                    <label
                      key={item}
                      className="flex items-start gap-2 rounded-xl border p-3 text-sm"
                    >
                      <input
                        type="checkbox"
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
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="운영자에게 남길 메모 (선택)"
                rows={3}
                maxLength={500}
                className="w-full rounded-lg border p-3"
              />
              <p className="text-xs text-neutral-500">
                신고하면 운영자에게 알림이 갑니다. 운영자 확인 전에는 숙소 상태가
                바뀌지 않습니다.
              </p>
              <button
                disabled={busy}
                className="w-full rounded-lg bg-neutral-900 p-3 font-semibold text-white disabled:opacity-50"
              >
                {busy ? '보내는 중…' : '퇴실 신고하기'}
              </button>
              {message && <p className="text-sm text-red-700">{message}</p>}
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
  return (
    <fieldset>
      <legend className="text-sm font-bold">
        {label}
        {required ? '' : ' (선택)'}
      </legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {[1, 2, 3, 4, 5].map((score) => (
          <button
            key={score}
            type="button"
            aria-pressed={value === score}
            onClick={() => onChange(score)}
            className={`min-w-11 rounded-lg border px-3 py-2 font-semibold ${
              value === score ? 'border-neutral-900 bg-neutral-900 text-white' : ''
            }`}
          >
            {score}점
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function FeedbackPage({ slug }: { slug: string }) {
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
      setMessage(validation ?? '전체 만족도를 선택해 주세요.')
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
      setMessage(`만족도를 보내지 못했어요: ${errorMessage(err)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <GuideShell slug={slug} loading={loading} error={error} guide={guide}>
      {(current) => (
        <>
          <h1 className="mt-4 text-2xl font-bold break-words">
            {current.property.name} 만족도
          </h1>
          {done ? (
            <>
              <p className="mt-4 rounded-xl bg-neutral-100 p-4 text-sm">
                응답해 주셔서 감사합니다. 익명으로 운영자에게 전달됩니다.
              </p>
              {/* 점수와 무관하게 같은 후기 안내를 보여준다. */}
              <ReviewGuideBox score={overall} reviewUrl={current.property.reviewUrl} />
            </>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e, current)} className="mt-5 space-y-5">
              <p className="text-sm text-neutral-600">
                익명 응답이에요. 이름이나 연락처는 수집하지 않습니다.
              </p>
              <ScorePicker
                label="전체 만족도"
                value={overall}
                onChange={setOverall}
                required
              />
              {FEEDBACK_CATEGORIES.map(({ key, label }) => (
                <ScorePicker
                  key={key}
                  label={label}
                  value={scores[key]}
                  onChange={(value) =>
                    setScores((prev) => ({ ...prev, [key]: value }))
                  }
                />
              ))}
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="좋았던 점이나 아쉬웠던 점 (선택)"
                rows={4}
                maxLength={1000}
                className="w-full rounded-lg border p-3"
              />
              <button
                disabled={busy}
                className="w-full rounded-lg bg-neutral-900 p-3 font-semibold text-white disabled:opacity-50"
              >
                {busy ? '보내는 중…' : '만족도 보내기'}
              </button>
              {message && <p className="text-sm text-red-700">{message}</p>}
            </form>
          )}
        </>
      )}
    </GuideShell>
  )
}
