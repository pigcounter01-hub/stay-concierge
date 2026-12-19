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

const COMMON_PASSWORDS = new Set([
  'password','password1','12345678','123456789','1234567890','qwerty123',
  '11111111','00000000','abcd1234','iloveyou','letmein1','admin123',
  'stay1234','concierge','비밀번호','비밀번호123',
])

/** 흔한 비밀번호·반복·연속 문자·한 종류 문자만 쓴 비밀번호를 약한 것으로 본다. */
export function isWeakPassword(password: string): boolean {
  const lower = password.toLowerCase()
  if (COMMON_PASSWORDS.has(lower)) return true
  if (/^(.)\1+$/.test(password)) return true
  const classes = [/[a-zA-Z\u3131-\uD79D]/, /[0-9]/, /[^a-zA-Z0-9\u3131-\uD79D\s]/]
    .filter((re) => re.test(password)).length
  if (classes < 2) return true
  // abcdefgh, 12345678 같은 연속 나열(거꾸로 포함)
  const codes = [...lower].map((c) => c.codePointAt(0) ?? 0)
  const ascending = codes.every((c, i) => i === 0 || c === codes[i - 1] + 1)
  const descending = codes.every((c, i) => i === 0 || c === codes[i - 1] - 1)
  return ascending || descending
}

export function validateSignupPassword(
  password: string,
  locale: Locale = 'ko',
): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return getMessages(locale).passwordMinLength.replace('{min}', String(MIN_PASSWORD_LENGTH))
  }
  if (isWeakPassword(password)) return getMessages(locale).passwordTooWeak
  return null
}

/**
 * 로그인 실패 반복 시 이 기기에서 잠시 지연시키는 규칙(UX·무차별 대입 완화).
 * 실제 차단은 Supabase Auth 서버 rate limit이 담당한다.
 */
export interface LoginFailureState { count: number; lastAt: number }
export const LOGIN_FAILURE_LIMIT = 5
export function loginWaitMs(state: LoginFailureState | null, nowMs: number): number {
  if (!state || state.count < LOGIN_FAILURE_LIMIT) return 0
  const wait = Math.min(30_000 * 2 ** (state.count - LOGIN_FAILURE_LIMIT), 300_000)
  return Math.max(0, state.lastAt + wait - nowMs)
}
export function nextLoginFailure(
  state: LoginFailureState | null,
  nowMs: number,
): LoginFailureState {
  // 한 시간 지난 실패 기록은 새로 센다.
  if (!state || nowMs - state.lastAt > 60 * 60 * 1000) return { count: 1, lastAt: nowMs }
  return { count: state.count + 1, lastAt: nowMs }
}
export function parseLoginFailureState(raw: string | null): LoginFailureState | null {
  if (!raw) return null
  try {
    const p = JSON.parse(raw) as Partial<LoginFailureState>
    if (typeof p.count === 'number' && typeof p.lastAt === 'number') {
      return { count: p.count, lastAt: p.lastAt }
    }
  } catch { /* 깨진 값은 무시 */ }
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
