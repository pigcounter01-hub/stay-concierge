import { describe, expect, it } from 'vitest'
import {
  canAccessProperty,
  duplicateProperty,
  uniqueSlug,
  validateProperty,
  visibleProperties,
  type ContentItem,
  type Property,
} from './properties'

const base: Property = {
  id: 'p1',
  ownerId: 'operator-a',
  name: '신촌 원룸',
  type: '원룸',
  publicSlug: '신촌-원룸',
  contactGuide: '플랫폼 메시지로 연락',
  coverImageUrl: 'https://example.supabase.co/storage/v1/object/public/guide-photos/a/b/cover/c.jpg',
  coverImageStoragePath: 'a/b/cover/c.jpg',
  published: true,
  isActive: true,
  createdAt: '2026-12-17T00:00:00Z',
  checkoutItems: ['개인 물품을 모두 챙겼어요'],
  reviewUrl: 'https://example.com/review',
}

describe('운영자 A/B 격리', () => {
  it('본인 숙소만 접근할 수 있다', () => {
    expect(canAccessProperty('operator-a', base)).toBe(true)
    expect(canAccessProperty('operator-b', base)).toBe(false)
  })

  it('목록에는 본인 숙소만 보인다', () => {
    const other = { ...base, id: 'p2', ownerId: 'operator-b' }
    expect(visibleProperties('operator-a', [base, other]).map((p) => p.id)).toEqual(['p1'])
    expect(visibleProperties('operator-b', [base, other]).map((p) => p.id)).toEqual(['p2'])
  })
})

describe('숙소 복제', () => {
  it('콘텐츠만 복사하고 새 숙소는 미발행으로 시작한다', () => {
    const contents: ContentItem[] = [
      { id: 'c1', propertyId: 'p1', category: '냉난방', title: '난방', body: '...', productName: '', linkUrl: '', imageUrl: '', imageStoragePath: 'a/b/c1/d.jpg', videoUrl: 'https://example.supabase.co/storage/v1/object/public/guide-videos/a/b/c1/d.mp4', videoStoragePath: 'a/b/c1/d.mp4', visibility: 'public', sortOrder: 1, reviewedAt: '2026-12-17T00:00:00Z' },
      { id: 'c2', propertyId: 'other', category: '세탁', title: '세탁', body: '...', productName: '', linkUrl: '', imageUrl: '', visibility: 'public', sortOrder: 1, reviewedAt: '2026-12-17T00:00:00Z' },
    ]
    let n = 0
    const { property, contents: copied } = duplicateProperty(
      base, contents, [base.publicSlug], () => `new-${++n}`, '2026-12-17T01:00:00Z',
    )
    expect(property.id).not.toBe(base.id)
    expect(property.published).toBe(false)
    expect(property.publicSlug).not.toBe(base.publicSlug)
    expect(copied).toHaveLength(1)
    expect(copied[0].propertyId).toBe(property.id)
    expect(copied[0].id).not.toBe('c1')
    // 복제본은 다시 검수해야 공개된다
    expect(copied[0].visibility).toBe('private')
    expect(copied[0].reviewedAt).toBeNull()
    // 퇴실 체크 항목·후기 링크는 복제하되 신고·응답은 복제하지 않는다
    expect(property.checkoutItems).toEqual(base.checkoutItems)
    expect(property.reviewUrl).toBe(base.reviewUrl)
    // 대표사진 업로드 경로는 원본 숙소 전용이라 복제본에 넘기지 않는다
    expect(property.coverImageStoragePath).toBe('')
    // 업로드 대표사진은 원본 파일을 공유하지 않도록 복제본에서 비운다
    expect(property.coverImageUrl).toBe('')
    expect(property.coverImageUrls).toEqual([])
    // 업로드 사진·동영상 경로는 원본 안내 전용이라 복제본에 넘기지 않는다
    expect(copied[0].imageStoragePath).toBe('')
    expect(copied[0].videoStoragePath).toBe('')
  })

  it('복제 시 외부 URL 대표사진만 남긴다', () => {
    const source: Property = {
      ...base,
      coverImageUrls: ['https://example.com/ext.jpg', base.coverImageUrl],
      coverImageStoragePaths: ['', base.coverImageStoragePath ?? ''],
      coverImageUrl: 'https://example.com/ext.jpg',
      coverImageStoragePath: '',
    }
    let n = 0
    const { property } = duplicateProperty(
      source, [], [source.publicSlug], () => `new-${++n}`, '2026-12-17T01:00:00Z',
    )
    expect(property.coverImageUrls).toEqual(['https://example.com/ext.jpg'])
    expect(property.coverImageUrl).toBe('https://example.com/ext.jpg')
  })
})

describe('검증과 slug', () => {
  it('빈 숙소명을 막는다', () => {
    expect(validateProperty({ name: '  ' })).not.toBeNull()
    expect(validateProperty({ name: '신촌 원룸' })).toBeNull()
  })
  it('중복 slug에 번호를 붙인다', () => {
    expect(uniqueSlug('신촌 원룸', ['신촌-원룸'])).toBe('신촌-원룸-2')
  })
})
