import { describe, expect, it } from 'vitest'
import {
  MAX_COVER_PHOTOS,
  MAX_LOCAL_PLACES,
  SAMPLE_SERVICE_ITEMS,
  boardSummary,
  canAddLocalPlace,
  coverPhotoArrays,
  normalizeCoverPhotos,
} from './boardFeatures'

describe('주변 장소 상한', () => {
  it('20곳 미만이면 추가할 수 있고 20곳이면 막힌다', () => {
    expect(canAddLocalPlace(MAX_LOCAL_PLACES - 1, false)).toBe(true)
    expect(canAddLocalPlace(MAX_LOCAL_PLACES, false)).toBe(false)
  })

  it('20곳이어도 기존 장소 수정은 가능하다', () => {
    expect(canAddLocalPlace(MAX_LOCAL_PLACES, true)).toBe(true)
  })
})

describe('대표사진 정규화', () => {
  it('기존 단일 사진이 첫 장으로 승격된다', () => {
    expect(
      normalizeCoverPhotos({
        urls: [],
        storagePaths: [],
        fallbackUrl: 'https://example.com/a.jpg',
        fallbackStoragePath: 'o/p/cover/a.jpg',
      }),
    ).toEqual([{ url: 'https://example.com/a.jpg', storagePath: 'o/p/cover/a.jpg' }])
  })

  it('배열 순서가 기준이고 최대 5장까지만 남는다', () => {
    const urls = Array.from({ length: 7 }, (_, i) => `https://example.com/${i}.jpg`)
    const photos = normalizeCoverPhotos({ urls, storagePaths: urls.map(() => '') })
    expect(photos).toHaveLength(MAX_COVER_PHOTOS)
    expect(photos[0].url).toBe('https://example.com/0.jpg')
  })

  it('빈 URL은 버리고 경로 짝을 유지한다', () => {
    expect(
      normalizeCoverPhotos({
        urls: ['', 'https://example.com/b.jpg'],
        storagePaths: ['x', 'o/p/cover/b.jpg'],
      }),
    ).toEqual([{ url: 'https://example.com/b.jpg', storagePath: 'o/p/cover/b.jpg' }])
  })

  it('배열 변환은 첫 장 기준 동기화에 쓸 값을 만든다', () => {
    expect(
      coverPhotoArrays([
        { url: 'a', storagePath: 'pa' },
        { url: '', storagePath: 'px' },
        { url: 'b', storagePath: '' },
      ]),
    ).toEqual({ urls: ['a', 'b'], storagePaths: ['pa', ''] })
  })
})

describe('부가서비스 샘플', () => {
  it('샘플이 있고 이름이 겹치지 않는다', () => {
    expect(SAMPLE_SERVICE_ITEMS.length).toBeGreaterThanOrEqual(4)
    expect(new Set(SAMPLE_SERVICE_ITEMS.map((s) => s.name)).size).toBe(
      SAMPLE_SERVICE_ITEMS.length,
    )
  })
})

describe('게시판 요약', () => {
  it('첫 줄만 짧게 보여준다', () => {
    expect(boardSummary('첫 줄\n둘째 줄')).toBe('첫 줄')
    expect(boardSummary('가'.repeat(70))).toHaveLength(61)
    expect(boardSummary('')).toBe('')
  })
})
