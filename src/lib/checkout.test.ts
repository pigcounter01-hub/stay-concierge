import { describe, expect, it } from 'vitest'
import {
  canTransitionCheckout,
  checkoutUrl,
  feedbackUrl,
  normalizeCheckoutItems,
  parseCheckoutItemsText,
  reviewGuideForScore,
  summarizeFeedback,
  validateCheckoutCancel,
  validateCheckoutReport,
  validateFeedback,
  validateReviewUrl,
  type Feedback,
} from './checkout'

describe('퇴실 체크 항목', () => {
  it('빈 줄과 중복을 제거하고 길이를 제한한다', () => {
    expect(parseCheckoutItemsText(' 창문 닫기 \n\n창문 닫기\n조명 끄기')).toEqual([
      '창문 닫기',
      '조명 끄기',
    ])
    expect(normalizeCheckoutItems(['x'.repeat(200)])[0]).toHaveLength(100)
  })

  it('체크 항목이 없으면 신고할 수 없다', () => {
    expect(validateCheckoutReport({ checkedItems: [], note: '' })).not.toBeNull()
    expect(
      validateCheckoutReport({ checkedItems: ['창문 닫기'], note: '감사합니다' }),
    ).toBeNull()
    expect(
      validateCheckoutReport({ checkedItems: ['창문 닫기'], note: 'x'.repeat(501) }),
    ).not.toBeNull()
  })
})

describe('퇴실 상태 전이', () => {
  it('신고 접수에서 확인·취소만 가능하고 되돌릴 수 없다', () => {
    expect(canTransitionCheckout('reported', 'confirmed')).toBe(true)
    expect(canTransitionCheckout('reported', 'cancelled')).toBe(true)
    expect(canTransitionCheckout('reported', 'reported')).toBe(false)
    expect(canTransitionCheckout('confirmed', 'cancelled')).toBe(false)
    expect(canTransitionCheckout('cancelled', 'confirmed')).toBe(false)
  })

  it('취소는 사유가 필요하다', () => {
    expect(validateCheckoutCancel('')).not.toBeNull()
    expect(validateCheckoutCancel('잘못 신고됨')).toBeNull()
  })
})

describe('만족도 검증과 집계', () => {
  it('전체 점수는 1~5점만 허용한다', () => {
    expect(validateFeedback({ overallScore: 0, comment: '' })).not.toBeNull()
    expect(validateFeedback({ overallScore: 6, comment: '' })).not.toBeNull()
    expect(validateFeedback({ overallScore: 5, cleanlinessScore: 0, comment: '' })).not.toBeNull()
    expect(
      validateFeedback({ overallScore: 4, cleanlinessScore: 5, comment: '좋았어요' }),
    ).toBeNull()
  })

  it('항목별 평균은 응답한 항목만으로 계산한다', () => {
    const rows: Feedback[] = [
      {
        id: 'f1', propertyId: 'p1', overallScore: 5, cleanlinessScore: 4,
        guideScore: null, convenienceScore: 3, comment: '', createdAt: '',
      },
      {
        id: 'f2', propertyId: 'p1', overallScore: 3, cleanlinessScore: null,
        guideScore: 2, convenienceScore: null, comment: '', createdAt: '',
      },
    ]
    const summary = summarizeFeedback(rows)
    expect(summary.count).toBe(2)
    expect(summary.overallAverage).toBe(4)
    expect(summary.categoryAverages.cleanliness).toBe(4)
    expect(summary.categoryAverages.guide).toBe(2)
    expect(summary.categoryAverages.convenience).toBe(3)
    expect(summarizeFeedback([]).overallAverage).toBeNull()
  })
})

describe('후기 안내 동일성', () => {
  it('점수와 무관하게 같은 안내를 보여준다', () => {
    const low = reviewGuideForScore(1)
    const high = reviewGuideForScore(5)
    const none = reviewGuideForScore(null)
    expect(low).toEqual(high)
    expect(low).toEqual(none)
    // 긍정 유도·대가 문구가 없어야 한다
    expect(low.body).not.toMatch(/5점|긍정|쿠폰|할인|보상/)
  })

  it('후기 링크 형식을 검증한다', () => {
    expect(validateReviewUrl('')).toBeNull()
    expect(validateReviewUrl('https://example.com/review')).toBeNull()
    expect(validateReviewUrl('javascript:alert(1)')).not.toBeNull()
    expect(validateReviewUrl('not-a-url')).not.toBeNull()
  })

  it('공개 경로를 만든다', () => {
    expect(checkoutUrl('https://example.com', '신촌 원룸')).toBe(
      'https://example.com/g/%EC%8B%A0%EC%B4%8C%20%EC%9B%90%EB%A3%B8/checkout',
    )
    expect(feedbackUrl('https://example.com', 'room-1')).toBe(
      'https://example.com/g/room-1/feedback',
    )
  })
})
