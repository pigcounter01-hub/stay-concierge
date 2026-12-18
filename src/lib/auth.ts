// 회원가입·로그인 보조 로직: 동의 검증, 비밀번호 재설정, 탈퇴 확인.
// 실제 인증 호출은 Supabase Auth가 담당하고, 여기서는 입력 검증과
// 오류 분류 같은 순수 로직만 둔다 (단위 테스트 대상).

/** 약관·개인정보 초안 버전. 내용이 바뀌면 버전을 올려 동의 기록과 구분한다. */
export const TERMS_VERSION = '2026-12-17-draft-1'
export const PRIVACY_VERSION = '2026-12-17-draft-1'

import { getMessages, type Locale } from './i18nCore'

export const MIN_PASSWORD_LENGTH = 8

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function validateEmail(email: string, locale: Locale = 'ko'): string | null {
  if (!EMAIL_PATTERN.test(email.trim())) return getMessages(locale).invalidEmail
  return null
}

/** 가입 시 이용약관·개인정보 수집/이용 동의는 둘 다 필수다. */
export function validateConsent(
  termsAgreed: boolean,
  privacyAgreed: boolean,
  locale: Locale = 'ko',
): string | null {
  if (!termsAgreed) return getMessages(locale).agreeTermsRequired
  if (!privacyAgreed) return getMessages(locale).agreePrivacyRequired
  return null
}

export function validateSignupPassword(
  password: string,
  locale: Locale = 'ko',
): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return getMessages(locale).passwordMinLength.replace('{min}', String(MIN_PASSWORD_LENGTH))
  }
  return null
}

/** 비밀번호 재설정 메일 요청 입력 검증. */
export function validatePasswordResetRequest(
  email: string,
  locale: Locale = 'ko',
): string | null {
  return validateEmail(email, locale)
}

/**
 * 이미 가입된 이메일로 다시 가입했는지 판정한다.
 * 이메일 인증이 켜진 Supabase는 중복 가입을 오류 대신
 * identities가 빈 배열인 가짜 사용자로 돌려준다(공식 동작).
 * 인증이 꺼진 프로젝트에서는 user_already_exists 오류가 온다.
 */
export function isDuplicateSignup(
  data: { user?: { identities?: unknown[] | null } | null } | null | undefined,
  error?: { code?: string; message?: string } | null,
): boolean {
  if (error) {
    if (error.code === 'user_already_exists' || error.code === 'email_exists') return true
    const message = (error.message ?? '').toLowerCase()
    if (message.includes('already registered') || message.includes('already exists')) return true
  }
  const identities = data?.user?.identities
  return Array.isArray(identities) && identities.length === 0
}

/** 재설정 링크로 돌아온 뒤 새 비밀번호 입력 검증. */
export function validateNewPassword(
  password: string,
  confirm: string,
  locale: Locale = 'ko',
): string | null {
  const error = validateSignupPassword(password, locale)
  if (error) return error
  if (password !== confirm) return getMessages(locale).passwordMismatch
  return null
}

/** 탈퇴 확인 문구. 실수로 누르는 것을 막기 위해 정확히 입력해야 한다. */
export const DELETE_CONFIRMATION_TEXT = '탈퇴'

export function validateDeleteConfirmation(input: string): string | null {
  if (input.trim() !== DELETE_CONFIRMATION_TEXT) {
    return `탈퇴하려면 '${DELETE_CONFIRMATION_TEXT}'라고 정확히 입력해 주세요.`
  }
  return null
}

/**
 * Supabase Auth 오류가 "이메일 인증 미완료"인지 판정한다.
 * 코드(email_not_confirmed)를 우선 보고, 없으면 메시지 문구로 본다.
 */
export function isEmailNotConfirmedError(error: {
  code?: string
  message?: string
} | null | undefined): boolean {
  if (!error) return false
  if (error.code === 'email_not_confirmed') return true
  const message = (error.message ?? '').toLowerCase()
  return message.includes('email not confirmed') || message.includes('not confirmed')
}

/** 재설정/인증 링크가 만료됐을 때 Supabase가 돌려주는 오류인지 판정한다. */
export function isExpiredLinkError(error: {
  code?: string
  message?: string
} | null | undefined): boolean {
  if (!error) return false
  if (error.code === 'otp_expired') return true
  const message = (error.message ?? '').toLowerCase()
  return (
    message.includes('expired') ||
    message.includes('invalid token') ||
    message.includes('token is invalid')
  )
}

/**
 * 인증 메일 링크로 돌아왔을 때 URL 해시에 담긴 오류를 읽는다.
 * 예: #error=access_denied&error_code=otp_expired&error_description=...
 * 오류가 없으면 null.
 */
export function parseAuthHashError(hash: string, locale: Locale = 'ko'): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  const code = params.get('error_code')
  const description = params.get('error_description')
  if (!code && !params.get('error')) return null
  if (code === 'otp_expired') {
    return getMessages(locale).authLinkExpired
  }
  return description
    ? getMessages(locale).authLinkFailedDetail.replace(
        '{detail}',
        description.replaceAll('+', ' '),
      )
    : getMessages(locale).authLinkFailed
}

/** URL 해시가 비밀번호 재설정 링크(type=recovery)인지 판정한다. */
export function isRecoveryHash(hash: string): boolean {
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  return params.get('type') === 'recovery'
}
