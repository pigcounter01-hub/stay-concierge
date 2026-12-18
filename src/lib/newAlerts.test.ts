import { describe, expect, it } from 'vitest'
import {
  computeNewCounts,
  increasedSections,
  markSectionSeen,
  parseSeenState,
} from './newAlerts'

const NOW = '2026-12-18T12:00:00.000Z'
const item = (createdAt: string) => ({ createdAt })

describe('새 알림 판정', () => {
  it('처음 보는 섹션은 기존 항목을 새 알림으로 칠하지 않고 기준점을 만든다', () => {
    const { counts, baseline } = computeNewCounts(
      { requests: [item('2026-12-18T10:00:00Z'), item('2026-12-18T11:00:00Z')] },
      {},
      NOW,
    )
    expect(counts.requests).toBe(0)
    expect(baseline.requests).toBe('2026-12-18T11:00:00Z')
  })

  it('항목이 없는 섹션 기준점은 지금 시각이다', () => {
    const { counts, baseline } = computeNewCounts({ requests: [] }, {}, NOW)
    expect(counts.requests).toBe(0)
    expect(baseline.requests).toBe(NOW)
  })

  it('기준점 이후 항목만 새 알림으로 센다', () => {
    const { counts } = computeNewCounts(
      {
        requests: [
          item('2026-12-18T10:00:00Z'),
          item('2026-12-18T11:30:00Z'),
          item('2026-12-18T11:45:00Z'),
        ],
        checkout: [item('2026-12-18T09:00:00Z')],
      },
      { requests: '2026-12-18T11:00:00Z', checkout: '2026-12-18T11:00:00Z' },
      NOW,
    )
    expect(counts).toEqual({ requests: 2, checkout: 0 })
  })

  it('확인하면 기준점이 최신으로 옮겨져 새 알림이 사라진다', () => {
    const items = [item('2026-12-18T11:30:00Z')]
    const seen = markSectionSeen({ requests: '2026-12-18T11:00:00Z' }, 'requests', items, NOW)
    expect(seen.requests).toBe(NOW)
    expect(computeNewCounts({ requests: items }, seen, NOW).counts.requests).toBe(0)
  })

  it('늘어난 섹션만 알람 대상으로 고른다', () => {
    expect(
      increasedSections({ requests: 1, checkout: 2 }, { requests: 3, checkout: 2, extras: 1 }),
    ).toEqual(['requests', 'extras'])
  })

  it('깨진 저장값은 빈 상태로 본다', () => {
    expect(parseSeenState(null)).toEqual({})
    expect(parseSeenState('not json')).toEqual({})
    expect(parseSeenState('{"requests":"bad","checkout":"2026-12-18T11:00:00Z"}')).toEqual({
      checkout: '2026-12-18T11:00:00Z',
    })
  })
})
