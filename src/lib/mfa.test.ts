import { describe, expect, it } from 'vitest'
import {
  groupSecret,
  isValidTotpCode,
  mfaErrorMessage,
  needsStepUp,
  normalizeTotpCode,
  pickVerifiedTotpFactor,
  toQrCodeDataUrl,
  validateTotpCode,
  verifiedTotpFactors,
  type MfaFactor,
} from './mfa'

describe('TOTP 코드 형식 검증', () => {
  it('6자리 숫자만 통과한다', () => {
    expect(validateTotpCode('123456')).toBeNull()
    expect(validateTotpCode('000000')).toBeNull()
    expect(isValidTotpCode('123456')).toBe(true)
  })

  it('공백·하이픈을 섞어 입력해도 정규화해 통과한다', () => {
    expect(normalizeTotpCode('123 456')).toBe('123456')
    expect(normalizeTotpCode('123-456')).toBe('123456')
    expect(validateTotpCode(' 123 456 ')).toBeNull()
  })

  it('길이가 다르거나 숫자가 아니면 막는다', () => {
    expect(validateTotpCode('')).toContain('입력해 주세요')
    expect(validateTotpCode('12345')).not.toBeNull()
    expect(validateTotpCode('1234567')).not.toBeNull()
    expect(validateTotpCode('abcdef')).not.toBeNull()
    expect(validateTotpCode('12345a')).not.toBeNull()
    expect(isValidTotpCode('12345')).toBe(false)
  })
})

describe('aal2 승급 판정', () => {
  it('aal1 세션에 verified factor가 있으면(next aal2) 승급이 필요하다', () => {
    expect(needsStepUp('aal1', 'aal2')).toBe(true)
  })

  it('이미 aal2면 승급이 필요 없다', () => {
    expect(needsStepUp('aal2', 'aal2')).toBe(false)
  })

  it('factor가 없으면(next aal1) 승급이 필요 없다', () => {
    expect(needsStepUp('aal1', 'aal1')).toBe(false)
  })

  it('세션이 없으면 승급 대상이 아니다', () => {
    expect(needsStepUp(null, null)).toBe(false)
    expect(needsStepUp(null, 'aal2')).toBe(false)
  })
})

const factor = (overrides: Partial<MfaFactor>): MfaFactor => ({
  id: 'factor-1',
  factorType: 'totp',
  status: 'verified',
  createdAt: '2026-12-17T00:00:00Z',
  ...overrides,
})

describe('verified TOTP factor 선택', () => {
  it('verified인 totp만 추리고 첫 번째를 고른다', () => {
    const factors = [
      factor({ id: 'unverified', status: 'unverified' }),
      factor({ id: 'phone', factorType: 'phone' }),
      factor({ id: 'first-verified' }),
      factor({ id: 'second-verified' }),
    ]
    expect(verifiedTotpFactors(factors).map((f) => f.id)).toEqual([
      'first-verified',
      'second-verified',
    ])
    expect(pickVerifiedTotpFactor(factors)?.id).toBe('first-verified')
  })

  it('verified totp가 없으면 null이다', () => {
    expect(pickVerifiedTotpFactor([])).toBeNull()
    expect(pickVerifiedTotpFactor([factor({ status: 'unverified' })])).toBeNull()
  })
})

describe('QR data URL 변환', () => {
  it('SVG 원문을 data URL로 인코딩한다', () => {
    const url = toQrCodeDataUrl('<svg>#</svg>')
    expect(url.startsWith('data:image/svg+xml;utf-8,')).toBe(true)
    expect(url).not.toContain('#')
    expect(decodeURIComponent(url.split(',')[1])).toBe('<svg>#</svg>')
  })

  it('이미 data URL이면 그대로 둔다', () => {
    const dataUrl = 'data:image/svg+xml;utf-8,%3Csvg%3E'
    expect(toQrCodeDataUrl(dataUrl)).toBe(dataUrl)
  })
})

describe('secret 표시 그룹핑', () => {
  it('4자씩 끊는다', () => {
    expect(groupSecret('ABCDEFGHIJKLMNOP')).toBe('ABCD EFGH IJKL MNOP')
    expect(groupSecret('ABCD EFGH')).toBe('ABCD EFGH')
  })
})

describe('MFA 오류 한국어 변환', () => {
  it('코드 불일치를 안내한다', () => {
    expect(mfaErrorMessage({ code: 'mfa_verification_failed' })).toContain('코드가 맞지 않아요')
    expect(mfaErrorMessage({ message: 'Invalid TOTP code entered' })).toContain('코드가 맞지 않아요')
  })

  it('challenge 만료·factor 없음·aal 부족을 구분한다', () => {
    expect(mfaErrorMessage({ code: 'mfa_challenge_expired' })).toContain('만료')
    expect(mfaErrorMessage({ code: 'mfa_factor_not_found' })).toContain('찾을 수 없어요')
    expect(mfaErrorMessage({ code: 'insufficient_aal' })).toContain('aal2')
  })

  it('서버 비활성화와 비밀번호 오류를 안내한다', () => {
    expect(mfaErrorMessage({ code: 'mfa_totp_enroll_not_enabled' })).toContain('활성화되지 않았어요')
    expect(mfaErrorMessage({ code: 'invalid_credentials' })).toContain('비밀번호가 맞지 않아요')
  })

  it('모르는 오류는 원문을 붙이고, 없으면 기본 안내를 준다', () => {
    expect(mfaErrorMessage({ message: 'boom' })).toContain('boom')
    expect(mfaErrorMessage(null)).toContain('실패했어요')
    expect(mfaErrorMessage({})).toContain('실패했어요')
  })
})
