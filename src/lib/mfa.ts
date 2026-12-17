import { getMessages, type Locale } from './i18nCore'
// MFA(TOTP 인증 앱) 등록·검증·해제와 aal2 승급 판정.
// 순수 로직(코드 형식, 승급 판정, 오류 변환)은 단위 테스트 대상이고,
// Supabase 호출 래퍼는 실패 시 locale 메시지를 담은 Error를 던진다.
//
// 보안 주의:
// - enrollTotp가 돌려주는 secret/uri/QR은 그 반환값으로만 전달한다.
//   저장(localStorage 등)·로그·오류 기록에 절대 남기지 않는다.
// - verified factor 해제는 aal2 세션에서만 서버가 허용한다.
//   비밀번호 재인증은 메인 세션을 건드리지 않는 임시 클라이언트로 해서
//   aal2를 유지하고, 해제 전에는 needsMfaStepUp() 확인 후 필요하면
//   TOTP 검증을 다시 거쳐야 한다.

import { createClient } from '@supabase/supabase-js'
import { supabase } from './supabase'

/** 인증 앱에 표시될 발급자 이름. */
export const MFA_ISSUER = 'Stay Concierge'

export type AalLevel = 'aal1' | 'aal2' | (string & {}) | null

export type MfaFactor = {
  id: string
  friendlyName?: string
  factorType: string
  status: 'verified' | 'unverified' | (string & {})
  createdAt: string
}

export type TotpEnrollment = {
  factorId: string
  /** <img src>에 바로 쓸 수 있는 data URL. */
  qrCodeSvg: string
  /** 수동 입력용 비밀키. 화면 표시 전용, 저장·로그 금지. */
  secret: string
  /** otpauth:// URI. 저장·로그 금지. */
  uri: string
}

// --- 순수 로직 ---

/** 사용자가 공백·하이픈을 섞어 입력해도 되도록 숫자만 남긴다. */
export function normalizeTotpCode(input: string): string {
  return input.replace(/[\s-]/g, '')
}

/** TOTP 코드는 6자리 숫자다. 통과하면 null, 아니면 locale 안내를 돌려준다. */
export function validateTotpCode(input: string, locale: Locale = 'ko'): string | null {
  const code = normalizeTotpCode(input)
  if (!code) return getMessages(locale).mfaCodeRequired
  if (!/^\d{6}$/.test(code)) return getMessages(locale).mfaCodeFormat
  return null
}

export function isValidTotpCode(input: string): boolean {
  return validateTotpCode(input) === null
}

/**
 * aal2 승급이 필요한지 판정한다.
 * 등록된 verified factor가 있으면 nextLevel이 aal2가 되고,
 * 현재 세션이 아직 aal2가 아니면 승급(TOTP 검증)이 필요하다.
 * 세션이 없거나(currentLevel null) factor가 없으면 승급 대상이 아니다.
 */
export function needsStepUp(currentLevel: AalLevel, nextLevel: AalLevel): boolean {
  return currentLevel !== null && currentLevel !== 'aal2' && nextLevel === 'aal2'
}

/** 검증 완료된 TOTP factor만 추린다. */
export function verifiedTotpFactors(factors: MfaFactor[]): MfaFactor[] {
  return factors.filter((f) => f.factorType === 'totp' && f.status === 'verified')
}

/** 승급 화면에서 기본으로 쓸 첫 verified TOTP factor. 없으면 null. */
export function pickVerifiedTotpFactor(factors: MfaFactor[]): MfaFactor | null {
  return verifiedTotpFactors(factors)[0] ?? null
}

/**
 * Supabase enroll 응답의 qr_code(SVG 원문)를 <img src>용 data URL로 바꾼다.
 * 이미 data URL이면 그대로 둔다.
 */
export function toQrCodeDataUrl(qrCode: string): string {
  if (qrCode.startsWith('data:')) return qrCode
  return `data:image/svg+xml;utf-8,${encodeURIComponent(qrCode)}`
}

/** 수동 입력용 secret을 4자씩 끊어 읽기 쉽게 만든다. 표시 전용. */
export function groupSecret(secret: string): string {
  return secret.replace(/\s/g, '').replace(/(.{4})/g, '$1 ').trim()
}

/** Supabase Auth MFA 오류를 locale 안내로 바꾼다. */
export function mfaErrorMessage(
  error: { code?: string; message?: string } | null | undefined,
  locale: Locale = 'ko',
): string {
  const m = getMessages(locale)
  if (!error) return m.mfaErrFailed
  const code = error.code ?? ''
  const message = (error.message ?? '').toLowerCase()

  if (
    code === 'mfa_verification_failed' ||
    code === 'mfa_verification_rejected' ||
    message.includes('invalid totp code') ||
    message.includes('invalid code')
  ) {
    return m.mfaErrInvalidCode
  }
  if (code === 'mfa_challenge_expired' || message.includes('challenge expired')) {
    return m.mfaErrChallengeExpired
  }
  if (code === 'mfa_factor_not_found' || message.includes('factor not found')) {
    return m.mfaErrFactorNotFound
  }
  if (
    code === 'insufficient_aal' ||
    message.includes('aal2') ||
    message.includes('insufficient aal')
  ) {
    return m.mfaErrInsufficientAal
  }
  if (
    code === 'mfa_totp_enroll_not_enabled' ||
    code === 'mfa_totp_verify_not_enabled' ||
    message.includes('not enabled')
  ) {
    return m.mfaErrNotEnabled
  }
  if (code === 'mfa_factor_name_conflict' || message.includes('already exists')) {
    return m.mfaErrNameConflict
  }
  if (code === 'too_many_enrolled_mfa_factors' || message.includes('too many')) {
    return m.mfaErrTooMany
  }
  if (code === 'invalid_credentials' || message.includes('invalid login credentials')) {
    return m.mfaErrPasswordMismatch
  }
  if (code === 'over_request_rate_limit' || message.includes('rate limit')) {
    return m.mfaErrRateLimit
  }
  if (message.includes('session') && (message.includes('missing') || message.includes('not found'))) {
    return m.mfaErrNoSession
  }
  return error.message
    ? m.mfaErrFailedDetail.replace('{error}', error.message)
    : m.mfaErrFailed
}

// --- Supabase 호출 래퍼 ---

function requireSupabase(locale: Locale = 'ko') {
  if (!supabase) {
    throw new Error(getMessages(locale).mfaErrDemoEnroll)
  }
  return supabase
}

/**
 * TOTP factor를 등록 시작한다(아직 unverified).
 * 반환된 secret/QR은 화면에만 보여 주고, verifyTotp로 활성화해야 완료된다.
 * 중간에 취소하면 unenroll(factorId)로 unverified factor를 지우는 것이 좋다.
 */
export async function enrollTotp(locale: Locale = 'ko'): Promise<TotpEnrollment> {
  const client = requireSupabase(locale)
  const { data, error } = await client.auth.mfa.enroll({
    factorType: 'totp',
    issuer: MFA_ISSUER,
  })
  if (error) throw new Error(mfaErrorMessage(error, locale))
  return {
    factorId: data.id,
    qrCodeSvg: toQrCodeDataUrl(data.totp.qr_code),
    secret: data.totp.secret,
    uri: data.totp.uri,
  }
}

/**
 * challenge를 만들고 코드로 검증한다.
 * 등록 활성화와 로그인 후 aal2 승급 모두 이 함수로 처리되며,
 * 성공하면 세션이 aal2로 승급된다.
 */
export async function verifyTotp(factorId: string, code: string, locale: Locale = 'ko'): Promise<void> {
  const formatError = validateTotpCode(code, locale)
  if (formatError) throw new Error(formatError)
  const client = requireSupabase(locale)
  const { data: challenge, error: challengeError } = await client.auth.mfa.challenge({
    factorId,
  })
  if (challengeError) throw new Error(mfaErrorMessage(challengeError, locale))
  const { error } = await client.auth.mfa.verify({
    factorId,
    challengeId: challenge.id,
    code: normalizeTotpCode(code),
  })
  if (error) throw new Error(mfaErrorMessage(error, locale))
}

/** 내 계정의 모든 factor(verified·unverified)를 돌려준다. */
export async function listFactors(locale: Locale = 'ko'): Promise<MfaFactor[]> {
  const client = requireSupabase(locale)
  const { data, error } = await client.auth.mfa.listFactors()
  if (error) throw new Error(mfaErrorMessage(error, locale))
  return data.all.map((f) => ({
    id: f.id,
    friendlyName: f.friendly_name,
    factorType: f.factor_type,
    status: f.status,
    createdAt: f.created_at,
  }))
}

/**
 * factor 등록을 해제한다.
 * verified factor는 aal2 세션에서만 해제할 수 있다(서버 강제).
 */
export async function unenroll(factorId: string, locale: Locale = 'ko'): Promise<void> {
  const client = requireSupabase(locale)
  const { error } = await client.auth.mfa.unenroll({ factorId })
  if (error) throw new Error(mfaErrorMessage(error, locale))
}

/**
 * 현재 세션이 aal2 승급을 필요로 하는지 확인한다.
 * 로그인 직후(세션 확보 후) 호출해 true면 MfaChallenge를 띄우면 된다.
 * 조회 자체가 실패하면 Error를 던지므로 호출 쪽에서 처리해야 한다
 * (실패를 "승급 불필요"로 조용히 넘기지 않기 위함).
 */
export async function needsMfaStepUp(locale: Locale = 'ko'): Promise<boolean> {
  const client = requireSupabase(locale)
  const { data, error } = await client.auth.mfa.getAuthenticatorAssuranceLevel()
  if (error) throw new Error(mfaErrorMessage(error, locale))
  return needsStepUp(data.currentLevel, data.nextLevel)
}

/**
 * 비밀번호 재확인. 메인 클라이언트로 다시 로그인하면 세션이 aal1로
 * 되돌아가고 승급 게이트가 다시 뜨므로, 세션을 저장하지 않는 임시
 * 클라이언트로 signInWithPassword를 시도해 비밀번호만 검증한다.
 * 검증용 세션은 즉시 폐기하고, 메인 세션(aal 포함)은 그대로 유지된다.
 */
export async function reauthenticateWithPassword(
  email: string,
  password: string,
  locale: Locale = 'ko',
): Promise<void> {
  requireSupabase(locale)
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (!url || !anonKey) {
    throw new Error(getMessages(locale).mfaErrDemoPassword)
  }
  const tempClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  try {
    const { error } = await tempClient.auth.signInWithPassword({
      email: email.trim(),
      password,
    })
    if (error) throw new Error(mfaErrorMessage(error, locale))
  } finally {
    // 비밀번호 검증용으로 발급된 세션은 남기지 않는다.
    await tempClient.auth.signOut({ scope: 'local' }).catch(() => undefined)
  }
}
