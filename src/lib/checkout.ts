import { getMessages, type Locale, type MessageKey } from './i18nCore'
/** 퇴실·만족도·후기 안내 (5주차, L06). 청소는 수요 확인 후 조건부라 제외한다. */
import { appUrl, BASE_PATH } from './basePath'

export const DEFAULT_CHECKOUT_ITEMS = [
  '개인 물품을 모두 챙겼어요',
  '쓰레기와 분리수거를 정리했어요',
  '창문을 닫았어요',
  '냉난방을 껐어요',
  '조명을 껐어요',
  '열쇠·카드를 정해진 곳에 반납했어요',
] as const

export type CheckoutStatus = 'reported' | 'confirmed' | 'cancelled'

export const CHECKOUT_STATUS_LABELS: Record<CheckoutStatus, string> = {
  reported: '퇴실 신고 접수',
  confirmed: '운영자 확인 완료',
  cancelled: '취소됨',
}

export interface CheckoutReport {
  id: string
  propertyId: string
  status: CheckoutStatus
  checkedItems: string[]
  note: string
  createdAt: string
  updatedAt: string
  confirmedAt: string | null
  cancelledAt: string | null
  cancelReason: string
}

export const MAX_CHECKOUT_ITEMS = 20
export const MAX_CHECKOUT_ITEM_LENGTH = 100
export const MAX_CHECKOUT_NOTE_LENGTH = 500

/** 운영자가 편집한 체크 항목 정리: 빈 줄 제거, 중복 제거, 길이 제한 */
export function normalizeCheckoutItems(items: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of items) {
    const item = raw.trim().slice(0, MAX_CHECKOUT_ITEM_LENGTH)
    if (!item || seen.has(item)) continue
    seen.add(item)
    result.push(item)
    if (result.length >= MAX_CHECKOUT_ITEMS) break
  }
  return result
}

export function parseCheckoutItemsText(text: string): string[] {
  return normalizeCheckoutItems(text.split('\n'))
}

export function validateCheckoutReport(
  input: { checkedItems: string[]; note: string; allowedItems?: string[] },
  locale: Locale = 'ko',
): string | null {
  const m = getMessages(locale)
  if (input.checkedItems.length === 0) return m.validateCheckoutItemRequired
  // 숙소에 등록된 항목만 받는다(임의 항목 주입 차단, 서버 트리거와 같은 규칙).
  if (
    input.allowedItems &&
    input.checkedItems.some((item) => !input.allowedItems!.includes(item))
  ) {
    return m.validateCheckoutItemNotAllowed
  }
  if (input.checkedItems.length > MAX_CHECKOUT_ITEMS) {
    return m.validateCheckoutItemMax.replace('{max}', String(MAX_CHECKOUT_ITEMS))
  }
  if (input.note.trim().length > MAX_CHECKOUT_NOTE_LENGTH) {
    return m.validateNoteMax.replace('{max}', String(MAX_CHECKOUT_NOTE_LENGTH))
  }
  return null
}

/**
 * 기본 퇴실 항목은 한국어 저장값이 기준이다. 저장값이 기본 항목과
 * 정확히 같을 때만 표시 언어로 바꾸고, 운영자가 고친 항목은 원문 그대로 둔다.
 */
const DEFAULT_CHECKOUT_ITEM_KEYS: Record<string, MessageKey> = {
  '개인 물품을 모두 챙겼어요': 'checkoutItemPersonal',
  '쓰레기와 분리수거를 정리했어요': 'checkoutItemTrash',
  '창문을 닫았어요': 'checkoutItemWindows',
  '냉난방을 껐어요': 'checkoutItemClimate',
  '조명을 껐어요': 'checkoutItemLights',
  '열쇠·카드를 정해진 곳에 반납했어요': 'checkoutItemKey',
}

export function localizedCheckoutItem(item: string, locale: Locale = 'ko'): string {
  const key = DEFAULT_CHECKOUT_ITEM_KEYS[item]
  return key ? getMessages(locale)[key] : item
}

/**
 * 퇴실 상태 전이: 신고 접수 → 운영자 확인 또는 취소만 가능.
 * 신고만으로 공실 전환하지 않으며, 확인·취소 후에는 되돌릴 수 없다.
 */
export function canTransitionCheckout(
  from: CheckoutStatus,
  to: CheckoutStatus,
): boolean {
  return from === 'reported' && (to === 'confirmed' || to === 'cancelled')
}

export function validateCheckoutCancel(
  reason: string,
  locale: Locale = 'ko',
): string | null {
  const m = getMessages(locale)
  const trimmed = reason.trim()
  if (trimmed.length < 2) return m.validateCancelReasonMin
  if (trimmed.length > 500) return m.validateCancelReasonMax
  return null
}

// --- 만족도 ---

export const FEEDBACK_CATEGORIES = [
  { key: 'cleanliness', label: '청결' },
  { key: 'guide', label: '안내' },
  { key: 'convenience', label: '편의' },
] as const

export type FeedbackCategoryKey = (typeof FEEDBACK_CATEGORIES)[number]['key']

export interface Feedback {
  id: string
  propertyId: string
  overallScore: number
  cleanlinessScore: number | null
  guideScore: number | null
  convenienceScore: number | null
  comment: string
  createdAt: string
}

export const MAX_FEEDBACK_COMMENT_LENGTH = 1000

function isScore(value: number | null | undefined): boolean {
  return value == null || (Number.isInteger(value) && value >= 1 && value <= 5)
}

export const FEEDBACK_CATEGORY_LABEL_KEYS: Record<FeedbackCategoryKey, MessageKey> = {
  cleanliness: 'feedbackCleanliness',
  guide: 'feedbackGuide',
  convenience: 'feedbackConvenience',
}

export function validateFeedback(
  input: {
    overallScore: number
    cleanlinessScore?: number | null
    guideScore?: number | null
    convenienceScore?: number | null
    comment: string
  },
  locale: Locale = 'ko',
): string | null {
  const m = getMessages(locale)
  if (!Number.isInteger(input.overallScore) || input.overallScore < 1 || input.overallScore > 5) {
    return m.validateOverallRange
  }
  for (const { key } of FEEDBACK_CATEGORIES) {
    const value = input[`${key}Score` as const]
    if (!isScore(value)) {
      return m.validateCategoryRange.replace(
        '{label}',
        m[FEEDBACK_CATEGORY_LABEL_KEYS[key]],
      )
    }
  }
  if (input.comment.trim().length > MAX_FEEDBACK_COMMENT_LENGTH) {
    return m.validateCommentMax.replace('{max}', String(MAX_FEEDBACK_COMMENT_LENGTH))
  }
  return null
}

export interface FeedbackSummary {
  count: number
  overallAverage: number | null
  categoryAverages: Record<FeedbackCategoryKey, number | null>
}

function average(values: number[]): number | null {
  if (values.length === 0) return null
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10
}

export function summarizeFeedback(feedback: Feedback[]): FeedbackSummary {
  return {
    count: feedback.length,
    overallAverage: average(feedback.map((f) => f.overallScore)),
    categoryAverages: {
      cleanliness: average(
        feedback.flatMap((f) => (f.cleanlinessScore == null ? [] : [f.cleanlinessScore])),
      ),
      guide: average(
        feedback.flatMap((f) => (f.guideScore == null ? [] : [f.guideScore])),
      ),
      convenience: average(
        feedback.flatMap((f) =>
          f.convenienceScore == null ? [] : [f.convenienceScore],
        ),
      ),
    },
  }
}

// --- 후기 안내 ---

export interface ReviewGuide {
  title: string
  body: string
}

/**
 * 후기 안내는 만족도 점수와 무관하게 항상 동일하다.
 * 긍정 후기 유도나 대가 문구를 넣지 않는다. 점수 인자는 동일성 검증을 위해 받는다.
 */
export function reviewGuideForScore(
  _score: number | null,
  locale: Locale = 'ko',
): ReviewGuide {
  return { title: getMessages(locale).reviewTitle, body: getMessages(locale).reviewBody }
}

const REVIEW_URL_MESSAGES: Record<Locale, { tooLong: string; protocol: string; invalid: string }> = {
  ko: { tooLong: '후기 링크가 너무 깁니다.', protocol: '후기 링크는 http 또는 https 주소여야 합니다.', invalid: '후기 링크 형식이 올바르지 않습니다.' },
  en: { tooLong: 'The review link is too long.', protocol: 'The review link must be an http or https address.', invalid: 'The review link format is not valid.' },
  ja: { tooLong: 'レビューリンクが長すぎます。', protocol: 'レビューリンクはhttpまたはhttpsアドレスでなければなりません。', invalid: 'レビューリンクの形式が正しくありません。' },
  zh: { tooLong: '评价链接太长。', protocol: '评价链接必须是 http 或 https 地址。', invalid: '评价链接格式不正确。' },
}

export function validateReviewUrl(url: string, locale: Locale = 'ko'): string | null {
  const m = REVIEW_URL_MESSAGES[locale]
  const trimmed = url.trim()
  if (!trimmed) return null
  if (trimmed.length > 500) return m.tooLong
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return m.protocol
    }
  } catch {
    return m.invalid
  }
  return null
}

export function checkoutUrl(origin: string, slug: string, basePath: string = BASE_PATH): string {
  return appUrl(origin, `/g/${encodeURIComponent(slug)}/checkout`, basePath)
}

export function feedbackUrl(origin: string, slug: string, basePath: string = BASE_PATH): string {
  return appUrl(origin, `/g/${encodeURIComponent(slug)}/feedback`, basePath)
}
