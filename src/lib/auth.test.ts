import { describe, expect, it } from 'vitest'
import {
  isDuplicateSignup,
  isEmailNotConfirmedError,
  isExpiredLinkError,
  isRecoveryHash,
  parseAuthHashError,
  validateConsent,
  validateDeleteConfirmation,
  validateEmail,
  validateNewPassword,
  validatePasswordResetRequest,
  validateSignupPassword,
} from './auth'

describe('동의 검증', () => {
  it('약관·개인정보 둘 다 동의해야 가입할 수 있다', () => {
    expect(validateConsent(false, false)).toContain('이용약관')
    expect(validateConsent(true, false)).toContain('개인정보')
    expect(validateConsent(false, true)).toContain('이용약관')
    expect(validateConsent(true, true)).toBeNull()
  })
})

describe('이메일·비밀번호 검증', () => {
  it('이메일 형식을 검사한다', () => {
    expect(validateEmail('operator@example.com')).toBeNull()
    expect(validateEmail('not-an-email')).not.toBeNull()
    expect(validateEmail('')).not.toBeNull()
  })

  it('비밀번호는 8자 이상이어야 한다', () => {
    expect(validateSignupPassword('short')).not.toBeNull()
    expect(validateSignupPassword('long-enough')).toBeNull()
  })

  it('재설정 요청은 이메일 형식을 검사한다', () => {
    expect(validatePasswordResetRequest('operator@example.com')).toBeNull()
    expect(validatePasswordResetRequest('bad')).not.toBeNull()
  })

  it('새 비밀번호는 길이와 일치 여부를 검사한다', () => {
    expect(validateNewPassword('short', 'short')).not.toBeNull()
    expect(validateNewPassword('long-enough', 'different-pw')).toContain('서로 다릅니다')
    expect(validateNewPassword('long-enough', 'long-enough')).toBeNull()
  })
})

describe('탈퇴 확인 문구', () => {
  it("'탈퇴'를 정확히 입력해야 한다", () => {
    expect(validateDeleteConfirmation('탈퇴')).toBeNull()
    expect(validateDeleteConfirmation(' 탈퇴 ')).toBeNull()
    expect(validateDeleteConfirmation('')).not.toBeNull()
    expect(validateDeleteConfirmation('탈퇴할게요')).not.toBeNull()
  })
})

describe('중복 가입 판별', () => {
  it('identities가 빈 배열이면 이미 가입된 이메일이다', () => {
    expect(isDuplicateSignup({ user: { identities: [] } })).toBe(true)
    expect(isDuplicateSignup({ user: { identities: [{ id: '1' }] } })).toBe(false)
    expect(isDuplicateSignup({ user: null })).toBe(false)
    expect(isDuplicateSignup(null)).toBe(false)
  })

  it('user_already_exists 오류도 중복으로 본다', () => {
    expect(isDuplicateSignup(null, { code: 'user_already_exists' })).toBe(true)
    expect(isDuplicateSignup(null, { message: 'User already registered' })).toBe(true)
    expect(isDuplicateSignup(null, { message: 'Invalid login credentials' })).toBe(false)
  })
})

describe('인증 오류 분류', () => {
  it('이메일 미인증 오류를 코드와 메시지로 판정한다', () => {
    expect(isEmailNotConfirmedError({ code: 'email_not_confirmed' })).toBe(true)
    expect(isEmailNotConfirmedError({ message: 'Email not confirmed' })).toBe(true)
    expect(isEmailNotConfirmedError({ message: 'Invalid login credentials' })).toBe(false)
    expect(isEmailNotConfirmedError(null)).toBe(false)
  })

  it('만료 링크 오류를 판정한다', () => {
    expect(isExpiredLinkError({ code: 'otp_expired' })).toBe(true)
    expect(isExpiredLinkError({ message: 'Token has expired' })).toBe(true)
    expect(isExpiredLinkError({ message: 'Invalid login credentials' })).toBe(false)
  })

  it('해시의 인증 오류를 안내 문구로 바꾼다', () => {
    expect(parseAuthHashError('#error=access_denied&error_code=otp_expired')).toContain('만료')
    expect(parseAuthHashError('#access_token=abc&type=recovery')).toBeNull()
    expect(parseAuthHashError('')).toBeNull()
  })

  it('재설정 링크 해시를 판정한다', () => {
    expect(isRecoveryHash('#access_token=abc&type=recovery')).toBe(true)
    expect(isRecoveryHash('#access_token=abc&type=signup')).toBe(false)
    expect(isRecoveryHash('')).toBe(false)
  })
})
