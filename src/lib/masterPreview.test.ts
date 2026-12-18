import { describe, expect, it } from 'vitest'
import {
  SAMPLE_OPERATORS,
  filterPreviewOperators,
  previewStats,
  unprocessedCount,
} from './masterPreview'
import { masterPreviewUrl, parseRoute } from './publicGuide'

describe('관리자 대시보드 미리보기', () => {
  it('/master-preview 라우트와 URL', () => {
    expect(parseRoute('/master-preview')).toEqual({ kind: 'masterPreview' })
    expect(parseRoute('/master-preview/extra')).toEqual({ kind: 'operator' })
    expect(masterPreviewUrl('https://example.com')).toBe(
      'https://example.com/master-preview',
    )
    expect(masterPreviewUrl('https://example.com', '/stay-concierge/')).toBe(
      'https://example.com/stay-concierge/master-preview',
    )
  })

  it('샘플 데이터만 사용한다 (example.com 이메일)', () => {
    for (const operator of SAMPLE_OPERATORS) {
      expect(operator.email.endsWith('@example.com')).toBe(true)
      expect(operator.id.startsWith('sample-')).toBe(true)
    }
  })

  it('검색·구독 필터', () => {
    expect(filterPreviewOperators(SAMPLE_OPERATORS, '', '')).toHaveLength(
      SAMPLE_OPERATORS.length,
    )
    expect(filterPreviewOperators(SAMPLE_OPERATORS, 'operator-a', '')).toHaveLength(1)
    expect(
      filterPreviewOperators(SAMPLE_OPERATORS, '', 'ACTIVE').every(
        (operator) => operator.subscription === 'ACTIVE',
      ),
    ).toBe(true)
    expect(filterPreviewOperators(SAMPLE_OPERATORS, '없는운영자', '')).toHaveLength(0)
  })

  it('요약 통계와 미처리 요청 수', () => {
    const stats = previewStats(SAMPLE_OPERATORS)
    expect(stats.operators).toBe(SAMPLE_OPERATORS.length)
    expect(stats.properties).toBeGreaterThan(0)
    expect(stats.activeSubscriptions).toBe(2)
    expect(stats.unprocessedRequests).toBe(3)
    const first = SAMPLE_OPERATORS[0].properties[0]
    expect(unprocessedCount(first)).toBe(2)
  })
})
