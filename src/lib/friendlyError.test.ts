import { describe, expect, it } from 'vitest'
import { friendlyErrorMessage } from './friendlyError'
import { onboardingProgress, onboardingSteps } from './onboarding'

describe('friendlyErrorMessage', () => {
  it('네트워크 오류를 쉬운 한국어로 바꾼다', () => {
    expect(friendlyErrorMessage(new Error('Failed to fetch'))).toContain('인터넷 연결')
  })
  it('로그인·인증 오류를 바꾼다', () => {
    expect(friendlyErrorMessage(new Error('Invalid login credentials'))).toContain('비밀번호')
    expect(friendlyErrorMessage(new Error('Email not confirmed'))).toContain('인증')
  })
  it('한국어 안내는 그대로 둔다', () => {
    expect(friendlyErrorMessage(new Error('이미 등록된 숙소예요.'))).toBe('이미 등록된 숙소예요.')
  })
  it('언어별 오류 문구를 돌려준다', () => {
    expect(friendlyErrorMessage(new Error('Failed to fetch'), 'en')).toContain('internet')
    expect(friendlyErrorMessage(new Error('Failed to fetch'), 'ja')).toContain('接続')
    expect(friendlyErrorMessage(new Error('Failed to fetch'), 'zh')).toContain('网络')
    // 한국어 원문 안내는 다른 언어 화면에서 그대로 노출하지 않는다
    expect(friendlyErrorMessage(new Error('이미 등록된 숙소예요.'), 'en')).not.toContain('숙소')
  })
  it('메시지가 달라도 오류 code로 속도 제한을 알아본다', () => {
    const err = Object.assign(new Error('unexpected'), {
      code: 'over_email_send_rate_limit',
    })
    expect(friendlyErrorMessage(err)).toContain('요청이 너무 많아')
  })
  it('알 수 없는 영어 오류는 원문을 숨긴다', () => {
    expect(friendlyErrorMessage(new Error('pg connection pool exhausted xyz'))).not.toContain('xyz')
  })
})

describe('onboarding', () => {
  it('숙소가 없으면 첫 단계가 다음 할 일이다', () => {
    const steps = onboardingSteps({ propertyCount: 0, publicGuideCount: 0, published: false })
    expect(onboardingProgress(steps).next?.id).toBe('property')
  })
  it('발행·공개 안내가 있으면 완료다', () => {
    const steps = onboardingSteps({ propertyCount: 1, publicGuideCount: 3, published: true })
    expect(onboardingProgress(steps).complete).toBe(true)
  })
})
