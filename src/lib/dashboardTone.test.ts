import { describe, expect, it } from 'vitest'
import { requestTone, subscriptionTone } from '../lib/dashboardTone'

describe('대시보드 상태 배지 색상', () => {
  it('구독 상태는 유료=정상, 체험=주의, 만료=위험으로 구분한다', () => {
    expect(subscriptionTone('ACTIVE')).toBe('success')
    expect(subscriptionTone('TRIAL')).toBe('warning')
    expect(subscriptionTone('EXPIRED')).toBe('danger')
    expect(subscriptionTone('UNKNOWN')).toBe('neutral')
  })

  it('요청 상태는 접수=주의, 처리 중=정보, 완료=정상으로 구분한다', () => {
    expect(requestTone('received')).toBe('warning')
    expect(requestTone('processing')).toBe('info')
    expect(requestTone('in_progress')).toBe('info')
    expect(requestTone('done')).toBe('success')
    expect(requestTone('completed')).toBe('success')
    expect(requestTone('other')).toBe('neutral')
  })
})
