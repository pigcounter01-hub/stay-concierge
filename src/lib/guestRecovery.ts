/**
 * 게스트 본인 재발급(접수번호 + 6자리 PIN)과 기기 키.
 * PIN 단순 패턴 규칙은 서버(submit_guest_request_v2)와 동일하게 유지한다.
 * 서버가 최종 검증하므로 여기를 우회해도 약한 PIN은 접수되지 않는다.
 */

export type PinProblem = 'format' | 'weak'

/** 흔한 PIN 목록. 연속·반복 패턴은 아래 규칙으로도 걸린다. */
const COMMON_PINS = new Set([
  '123456',
  '654321',
  '111111',
  '000000',
  '123123',
  '121212',
  '112233',
  '123321',
  '111222',
  '123000',
  '100000',
  '999999',
])

function isSequence(pin: string): boolean {
  const digits = pin.split('').map(Number)
  const ascending = digits.every(
    (d, i) => i === 0 || d === (digits[i - 1] + 1) % 10,
  )
  const descending = digits.every(
    (d, i) => i === 0 || d === (digits[i - 1] + 9) % 10,
  )
  return ascending || descending
}

function isRepeatedPattern(pin: string): boolean {
  // 주기 1(111111)·2(121212)·3(123123) 반복
  for (const period of [1, 2, 3]) {
    if (pin.split('').every((d, i) => d === pin[i % period])) return true
  }
  return false
}

function isPalindrome(pin: string): boolean {
  return pin === pin.split('').reverse().join('')
}

/** null이면 사용 가능. 'format'은 6자리 숫자가 아님, 'weak'는 단순 패턴. */
export function validateRecoveryPin(pin: string): PinProblem | null {
  if (!/^[0-9]{6}$/.test(pin)) return 'format'
  if (
    COMMON_PINS.has(pin) ||
    isSequence(pin) ||
    isRepeatedPattern(pin) ||
    isPalindrome(pin)
  ) {
    return 'weak'
  }
  return null
}

/**
 * 접수번호: 서버가 발급하는 Crockford base32 10자.
 * 헷갈리는 I·L·O·U는 알파벳에 없고, 입력 시 O→0, I/L→1, U→V로 바꿔 받는다.
 */
export const RECEIPT_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const RECEIPT_CODE_LENGTH = 10

export function normalizeReceiptCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    .replace(/U/g, 'V')
}

export function isReceiptCodeFormat(input: string): boolean {
  const code = normalizeReceiptCode(input)
  return (
    code.length === RECEIPT_CODE_LENGTH &&
    code.split('').every((c) => RECEIPT_CODE_ALPHABET.includes(c))
  )
}

/** 표시용 묶음: XXXX-XXXX-XX */
export function formatReceiptCode(code: string): string {
  const normalized = normalizeReceiptCode(code)
  if (normalized.length !== RECEIPT_CODE_LENGTH) return code
  return `${normalized.slice(0, 4)}-${normalized.slice(4, 8)}-${normalized.slice(8)}`
}

/** 데모 모드 전용 접수번호 생성. 실제 모드는 서버가 발급한다. */
export function generateReceiptCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(RECEIPT_CODE_LENGTH))
  return Array.from(bytes, (b) => RECEIPT_CODE_ALPHABET[b % 32]).join('')
}

export const CLIENT_KEY_STORAGE_KEY = 'stay-concierge-client-key'

export interface ClientKeyStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function defaultStorage(): ClientKeyStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

// 저장소를 못 쓰는 환경(시크릿 모드 등)에서는 이 세션 동안만 같은 키를 쓴다.
let ephemeralClientKey = ''
let storageFailed = false

/**
 * 기기 키: 공유 IP(숙소 와이파이)에서도 기기 단위로 속도 제한을 걸기 위한
 * 무작위 식별자. 서버에는 해시만 저장되고, 개인 식별에는 쓰지 않는다.
 */
export function getOrCreateClientKey(
  storage: ClientKeyStorage | null = defaultStorage(),
): string {
  let existing: string | null = null
  try {
    existing = storage?.getItem(CLIENT_KEY_STORAGE_KEY) ?? null
  } catch {
    existing = null
  }
  if (existing && /^[A-Za-z0-9_-]{16,128}$/.test(existing)) return existing
  if (storageFailed && ephemeralClientKey) return ephemeralClientKey
  const key = crypto.randomUUID()
  try {
    if (!storage) throw new Error('no storage')
    storage.setItem(CLIENT_KEY_STORAGE_KEY, key)
  } catch {
    // 저장 실패 시 세션 키로 계속 쓴다.
    ephemeralClientKey = key
    storageFailed = true
  }
  return key
}
