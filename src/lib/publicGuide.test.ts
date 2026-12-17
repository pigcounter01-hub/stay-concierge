import { describe, expect, it } from 'vitest'
import type { ContentItem } from './properties'
import {
  filterPublicContents,
  guideContentUrl,
  guideUrl,
  parseRoute,
  priorityContents,
} from './publicGuide'

function item(partial: Partial<ContentItem>): ContentItem {
  return {
    id: 'c1',
    propertyId: 'p1',
    category: '세탁',
    title: '세탁기',
    body: '...',
    productName: '',
    linkUrl: '',
    imageUrl: '',
    visibility: 'public',
    sortOrder: 1,
    reviewedAt: '2026-12-17T00:00:00Z',
    ...partial,
  }
}

describe('공개 필터', () => {
  it('공개+검수 완료만 남긴다', () => {
    const items = [
      item({ id: 'ok' }),
      item({ id: 'unreviewed', reviewedAt: null }),
      item({ id: 'hidden', visibility: 'private' }),
    ]
    expect(filterPublicContents(items).map((i) => i.id)).toEqual(['ok'])
  })

  it('순서대로 정렬한다', () => {
    const items = [item({ id: 'b', sortOrder: 20 }), item({ id: 'a', sortOrder: 10 })]
    expect(filterPublicContents(items).map((i) => i.id)).toEqual(['a', 'b'])
  })

  it('첫 화면 우선 카테고리를 뽑는다', () => {
    const items = [
      item({ id: 'wifi', category: '와이파이' }),
      item({ id: 'heat', category: '냉난방' }),
      item({ id: 'trash', category: '분리수거' }),
      item({ id: 'other', category: '기타' }),
    ]
    expect(priorityContents(items).map((i) => i.id)).toEqual(['wifi', 'heat', 'trash'])
  })
})

describe('라우트와 URL', () => {
  it('공개 안내 경로를 해석한다', () => {
    expect(parseRoute('/g/신촌-원룸')).toEqual({ kind: 'guide', slug: '신촌-원룸' })
    expect(parseRoute('/g/room/c/abc')).toEqual({
      kind: 'guideContent',
      slug: 'room',
      contentId: 'abc',
    })
    expect(parseRoute('/g/room/checkout')).toEqual({ kind: 'checkout', slug: 'room' })
    expect(parseRoute('/g/room/feedback')).toEqual({ kind: 'feedback', slug: 'room' })
    expect(parseRoute('/')).toEqual({ kind: 'operator' })
    expect(parseRoute('/g/')).toEqual({ kind: 'operator' })
  })

  it('QR용 URL을 만든다', () => {
    expect(guideUrl('https://example.com', '신촌 원룸')).toBe(
      'https://example.com/g/%EC%8B%A0%EC%B4%8C%20%EC%9B%90%EB%A3%B8',
    )
    expect(guideContentUrl('https://example.com', 'room', 'c1')).toBe(
      'https://example.com/g/room/c/c1',
    )
  })
})
