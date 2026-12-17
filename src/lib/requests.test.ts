import { describe, expect, it } from 'vitest'
import {
  canTransition,
  hashToken,
  isTokenFormat,
  nextStatuses,
  requestStatusUrl,
  requestTypeForCategory,
  unprocessedCounts,
  validatePhotos,
  validateRequest,
} from './requests'

describe('요청 검증', () => {
  it('정상 요청을 허용한다', () => {
    expect(validateRequest({ type: '시설', body: '온수가 안 나와요' })).toBeNull()
  })
  it('빈 내용과 1000자 초과를 막는다', () => {
    expect(validateRequest({ type: '시설', body: '  ' })).not.toBeNull()
    expect(validateRequest({ type: '시설', body: '가'.repeat(1001) })).not.toBeNull()
    expect(validateRequest({ type: '시설', body: '가'.repeat(1000) })).toBeNull()
  })
  it('알 수 없는 유형을 막는다', () => {
    expect(validateRequest({ type: '예약', body: '문의' })).not.toBeNull()
  })
})

describe('사진 검증', () => {
  const ok = { type: 'image/jpeg', size: 1024 }
  it('최대 3장, 5MB, JPEG/PNG/WebP만 허용한다', () => {
    expect(validatePhotos([ok, ok, ok])).toBeNull()
    expect(validatePhotos([ok, ok, ok, ok])).not.toBeNull()
    expect(validatePhotos([{ type: 'image/gif', size: 10 }])).not.toBeNull()
    expect(validatePhotos([{ type: 'image/png', size: 5 * 1024 * 1024 + 1 }])).not.toBeNull()
    expect(validatePhotos([{ type: 'image/webp', size: 5 * 1024 * 1024 }])).toBeNull()
  })
})

describe('상태 전이', () => {
  it('접수→처리 중→완료만 허용하고 완료에서 되돌리지 못한다', () => {
    expect(canTransition('received', 'in_progress')).toBe(true)
    expect(canTransition('received', 'completed')).toBe(true)
    expect(canTransition('in_progress', 'completed')).toBe(true)
    expect(canTransition('in_progress', 'received')).toBe(false)
    expect(canTransition('completed', 'in_progress')).toBe(false)
    expect(nextStatuses('completed')).toEqual([])
  })
})

describe('셀프 해결 유형 연결', () => {
  it('카테고리를 요청 유형으로 바꾼다', () => {
    expect(requestTypeForCategory('온수')).toBe('시설')
    expect(requestTypeForCategory('분리수거')).toBe('청결')
    expect(requestTypeForCategory('와이파이')).toBe('생활용품')
    expect(requestTypeForCategory('생활 규칙')).toBe('기타')
  })
})

describe('토큰', () => {
  it('64자리 hex만 토큰으로 본다', () => {
    expect(isTokenFormat('a'.repeat(64))).toBe(true)
    expect(isTokenFormat('abc')).toBe(false)
    expect(isTokenFormat('g'.repeat(64))).toBe(false)
  })
  it('해시는 원문과 다르고 결정적이다', async () => {
    const token = 'a'.repeat(64)
    const first = await hashToken(token)
    expect(first).toHaveLength(64)
    expect(first).not.toBe(token)
    expect(await hashToken(token)).toBe(first)
  })
  it('확인 링크는 토큰을 해시에 둔다', () => {
    const url = requestStatusUrl('https://example.com', 'room-1', 'a'.repeat(64))
    expect(url).toBe(`https://example.com/g/room-1/my-request#${'a'.repeat(64)}`)
  })
})

describe('현황판 미처리 건수', () => {
  it('완료는 세지 않는다', () => {
    const counts = unprocessedCounts([
      { propertyId: 'p1', status: 'received' },
      { propertyId: 'p1', status: 'in_progress' },
      { propertyId: 'p1', status: 'completed' },
      { propertyId: 'p2', status: 'received' },
    ])
    expect(counts.get('p1')).toBe(2)
    expect(counts.get('p2')).toBe(1)
  })
})
