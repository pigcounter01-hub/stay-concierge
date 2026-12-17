import { useEffect, useState } from 'react'
import { fetchPublicGuide, recordSelfHelp, type PublicGuide } from '../lib/api'
import { requestFormUrl, requestTypeForCategory } from '../lib/requests'
import type { ContentItem, Property } from '../lib/properties'
import { filterPublicContents, guideContentUrl, guideUrl, priorityContents } from '../lib/publicGuide'
import { isSupabaseConfigured } from '../lib/supabase'
import { checkoutUrl, feedbackUrl, DEFAULT_CHECKOUT_ITEMS } from '../lib/checkout'

export const DEMO_PROPERTIES_KEY = 'stay-concierge-demo-properties'
export const DEMO_CONTENTS_KEY = 'stay-concierge-demo-contents'

export function loadDemoGuide(slug: string): PublicGuide | null {
  try {
    const properties = JSON.parse(
      localStorage.getItem(DEMO_PROPERTIES_KEY) ?? '[]',
    ) as Property[]
    const contents = JSON.parse(localStorage.getItem(DEMO_CONTENTS_KEY) ?? '[]') as ContentItem[]
    const property = properties.find(
      (p) => p.publicSlug === slug && p.published && p.isActive,
    )
    if (!property) return null
    return {
      property: {
        id: property.id,
        name: property.name,
        type: property.type,
        publicSlug: property.publicSlug,
        coverImageUrl: property.coverImageUrl,
        checkoutItems: property.checkoutItems?.length
          ? property.checkoutItems
          : [...DEFAULT_CHECKOUT_ITEMS],
        reviewUrl: property.reviewUrl ?? '',
      },
      contents: filterPublicContents(contents.filter((c) => c.propertyId === property.id)),
    }
  } catch {
    return null
  }
}

export default function PublicGuidePage({
  slug,
  contentId,
}: {
  slug: string
  contentId?: string
}) {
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
      <main className="mx-auto max-w-xl px-5 py-10">
        <p className="text-sm text-neutral-600">안내를 불러오는 중…</p>
      </main>
    )
  }

  if (error) {
    return (
      <main className="mx-auto max-w-xl px-5 py-10">
        <h1 className="text-xl font-bold">안내를 불러오지 못했어요</h1>
        <p className="mt-2 text-sm text-neutral-600">
          네트워크를 확인하고 다시 시도해 주세요. 급한 일은 예약 플랫폼 메시지로 운영자에게
          연락해 주세요.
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

  const { property, contents } = guide
  const origin = window.location.origin
  const selected = contentId ? contents.find((c) => c.id === contentId) : undefined

  if (contentId) {
    return (
      <main className="mx-auto max-w-xl px-5 py-8">
        <a href={guideUrl(origin, slug)} className="text-sm underline">
          ← {property.name} 안내로 돌아가기
        </a>
        {selected ? (
          <article className="mt-4">
            <p className="text-sm font-semibold text-neutral-500">{selected.category}</p>
            <h1 className="mt-1 text-2xl font-bold break-words">{selected.title}</h1>
            {selected.productName && (
              <p className="mt-1 text-sm text-neutral-600">제품: {selected.productName}</p>
            )}
            {selected.imageUrl && (
              <img
                src={selected.imageUrl}
                alt={selected.title}
                className="mt-4 w-full rounded-xl border object-cover"
              />
            )}
            <p className="mt-4 leading-relaxed whitespace-pre-wrap break-words">{selected.body}</p>
            {selected.linkUrl && (
              <a
                href={selected.linkUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-4 inline-block text-sm underline"
              >
                참고 링크 열기
              </a>
            )}
            <section className="mt-8 rounded-xl border p-4">
              <h2 className="font-bold">이 안내로 해결됐나요?</h2>
              {selfHelp === 'resolved' ? (
                <p className="mt-2 text-sm text-neutral-700">
                  다행이에요. 응답해 주셔서 감사합니다.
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
                    className="rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white"
                  >
                    해결됐어요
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
                    className="rounded-lg border px-4 py-2 font-semibold"
                  >
                    해결 안 됐어요 · 도움 요청
                  </a>
                </div>
              )}
              <p className="mt-3 text-xs text-neutral-500">
                화재·가스 냄새·누수 등 긴급 상황에서는 안전한 곳으로 이동한 뒤 119와
                운영자에게 연락하세요.
              </p>
            </section>
          </article>
        ) : (
          <p className="mt-6 rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600">
            이 안내는 공개되지 않았거나 삭제됐어요.
          </p>
        )}
      </main>
    )
  }

  const priority = priorityContents(contents)

  return (
    <main className="mx-auto max-w-xl px-5 py-8">
      <p className="text-sm font-semibold tracking-wide text-neutral-500">Stay Concierge LITE</p>
      <h1 className="mt-1 text-3xl font-bold break-words">{property.name}</h1>
      <p className="mt-1 text-sm text-neutral-600">{property.type} 생활 안내</p>
      {property.coverImageUrl && (
        <img
          src={property.coverImageUrl}
          alt={property.name}
          className="mt-4 w-full rounded-xl border object-cover"
        />
      )}

      {priority.length > 0 && (
        <section className="mt-6">
          <h2 className="font-bold">자주 찾는 안내</h2>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {priority.map((item) => (
              <a
                key={item.id}
                href={guideContentUrl(origin, slug, item.id)}
                className="rounded-xl border p-3"
              >
                <span className="text-xs font-semibold text-neutral-500">{item.category}</span>
                <span className="mt-1 block font-semibold break-words">{item.title}</span>
              </a>
            ))}
            <a href={requestFormUrl(origin, slug)} className="rounded-xl border p-3">
              <span className="text-xs font-semibold text-neutral-500">도움 요청</span>
              <span className="mt-1 block font-semibold">운영자에게 요청하기</span>
              <span className="mt-1 block text-xs text-neutral-600">
                사진 첨부 가능, 접수 후 확인 링크를 드려요.
              </span>
            </a>
          </div>
        </section>
      )}

      <section className="mt-8">
        <h2 className="font-bold">전체 안내</h2>
        {contents.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600">
            아직 공개된 안내가 없어요.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {contents.map((item) => (
              <li key={item.id}>
                <a
                  href={guideContentUrl(origin, slug, item.id)}
                  className="block rounded-xl border p-3"
                >
                  <span className="text-xs font-semibold text-neutral-500">{item.category}</span>
                  <span className="mt-0.5 block font-semibold break-words">{item.title}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-8 grid grid-cols-2 gap-2">
        <a href={checkoutUrl(origin, slug)} className="rounded-xl border p-3">
          <span className="text-xs font-semibold text-neutral-500">퇴실</span>
          <span className="mt-1 block font-semibold">퇴실 체크·신고하기</span>
          <span className="mt-1 block text-xs text-neutral-600">
            체크리스트를 확인하고 퇴실을 알려 주세요.
          </span>
        </a>
        <a href={feedbackUrl(origin, slug)} className="rounded-xl border p-3">
          <span className="text-xs font-semibold text-neutral-500">만족도</span>
          <span className="mt-1 block font-semibold">만족도 남기기</span>
          <span className="mt-1 block text-xs text-neutral-600">
            익명으로 남길 수 있어요.
          </span>
        </a>
      </section>

      <p className="mt-8 rounded-lg bg-red-50 p-3 text-sm text-red-900">
        화재·가스 냄새·누수 등 긴급 상황에서는 안전한 곳으로 이동한 뒤 119와 운영자에게
        연락하세요.
      </p>
    </main>
  )
}
