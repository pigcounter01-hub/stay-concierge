import { describe, expect, it } from 'vitest'
import { createTemplateContents, templateItemsFor } from './templates'

describe('한국형 템플릿', () => {
  it('필수 생활 항목을 포함한다', () => {
    const titles = templateItemsFor('원룸').map((i) => i.title)
    for (const expected of [
      '와이파이 연결 안내',
      '난방 사용법',
      '온수 사용법',
      '세탁기 사용법',
      '분리수거 안내',
      '음식물 쓰레기 안내',
      '주차 안내',
      '택배 수령 안내',
      '층간소음 주의',
      '긴급 상황 안내',
      '퇴실 체크리스트',
    ]) {
      expect(titles).toContain(expected)
    }
  })

  it('유형별 추가 항목이 붙는다', () => {
    expect(templateItemsFor('오피스텔').length).toBeGreaterThan(templateItemsFor('원룸').length)
    expect(templateItemsFor('레지던스').map((i) => i.title)).toContain('프런트·공용시설 안내')
  })

  it('초안은 비공개·미검수로 생성된다', () => {
    let n = 0
    const items = createTemplateContents('투룸', 'p1', () => `id-${++n}`)
    expect(items.length).toBeGreaterThan(10)
    expect(items.every((i) => i.propertyId === 'p1')).toBe(true)
    expect(items.every((i) => i.visibility === 'private')).toBe(true)
    expect(items.every((i) => i.reviewedAt === null)).toBe(true)
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length)
    expect(items.map((i) => i.sortOrder)).toEqual(
      [...items.map((i) => i.sortOrder)].sort((a, b) => a - b),
    )
  })
})
