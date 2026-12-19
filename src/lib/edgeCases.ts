// 엣지 케이스 보조 로직: 이메일 오타 제안, 개인정보 패턴 경고,
// 입력 초안 저장/복원, 검수 방치 판정, 약관 재동의 판정.
// 순수 로직만 두고 화면은 컴포넌트가 담당한다 (단위 테스트 대상).

/* ------------------------------------------------------------------ */
/* 이메일 오타 감지                                                    */
/* ------------------------------------------------------------------ */

/** 한국 사용자가 자주 쓰는 메일 도메인. 오타 제안의 후보가 된다. */
export const KNOWN_EMAIL_DOMAINS = [
  'gmail.com',
  'naver.com',
  'daum.net',
  'hanmail.net',
  'kakao.com',
  'nate.com',
  'yahoo.com',
  'yahoo.co.kr',
  'hotmail.com',
  'outlook.com',
  'icloud.com',
  'proton.me',
  'qq.com',
  '163.com',
  '126.com',
] as const

function levenshtein(a: string, b: string): number {
  const rows = a.length + 1
  const cols = b.length + 1
  let prev = Array.from({ length: cols }, (_, j) => j)
  for (let i = 1; i < rows; i += 1) {
    const cur = [i]
    for (let j = 1; j < cols; j += 1) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
    }
    prev = cur
  }
  return prev[cols - 1]
}

/**
 * 이메일 도메인 오타를 감지해 고친 주소를 제안한다.
 * 예: user@gamil.com → user@gmail.com, user@naver.con → user@naver.com
 * 이미 알려진 도메인이거나, 닮은 후보가 없으면 null (회사 도메인 등을
 * 함부로 고치지 않는다).
 */
export function suggestEmailCorrection(email: string): string | null {
  const trimmed = email.trim()
  const at = trimmed.lastIndexOf('@')
  if (at <= 0 || at === trimmed.length - 1) return null
  const local = trimmed.slice(0, at)
  const domain = trimmed.slice(at + 1).toLowerCase()
  if (local.includes(' ') || domain.includes(' ') || !domain.includes('.')) {
    return null
  }
  if ((KNOWN_EMAIL_DOMAINS as readonly string[]).includes(domain)) return null

  let best: string | null = null
  let bestDistance = Infinity
  for (const candidate of KNOWN_EMAIL_DOMAINS) {
    const distance = levenshtein(domain, candidate)
    if (distance < bestDistance) {
      bestDistance = distance
      best = candidate
    }
  }
  if (!best) return null
  // 짧은 도메인은 1글자, 긴 도메인은 2글자까지의 오타만 제안한다.
  const allowed = best.length <= 8 ? 1 : 2
  if (bestDistance > allowed) return null
  return `${local}@${best}`
}

/* ------------------------------------------------------------------ */
/* 개인정보·비밀번호 패턴 감지 (경고용, 차단 아님)                      */
/* ------------------------------------------------------------------ */

export type SensitiveKind =
  | 'residentId'
  | 'card'
  | 'bankAccount'
  | 'doorCode'
  | 'password'

export interface SensitiveFinding {
  kind: SensitiveKind
}

/** Luhn 체크섬. 카드번호 오탐을 줄인다. */
function passesLuhn(digits: string): boolean {
  let sum = 0
  let double = false
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let d = digits.charCodeAt(i) - 48
    if (double) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
    double = !double
  }
  return digits.length >= 13 && sum % 10 === 0
}

function hasResidentId(text: string): boolean {
  // YYMMDD-?GXXXXXX (G: 1~4). 생년월일 부분이 실제 날짜 형태인지도 본다.
  const pattern = /\b(\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[- ]?[1-4]\d{6}\b/g
  return pattern.test(text)
}

function hasCardNumber(text: string): boolean {
  // 하이픈/공백으로 나눈 4-4-4-(3~4) 형태와 연속 13~19자리.
  const grouped = /\b\d{4}[- ]\d{4}[- ]\d{4}[- ]\d{3,4}\b/g
  for (const match of text.matchAll(grouped)) {
    if (passesLuhn(match[0].replace(/\D/g, ''))) return true
  }
  const continuous = /\b\d{13,19}\b/g
  for (const match of text.matchAll(continuous)) {
    if (passesLuhn(match[0])) return true
  }
  return false
}

const ACCOUNT_KEYWORD =
  /(계좌|입금|송금|은행|bank\s*account|account\s*(no|number)|口座|账户|帳戶)/i

function hasBankAccount(text: string): boolean {
  // 국내 계좌번호 전형: 3-3-6, 3-2-6, 6-2-6 등 하이픈 그룹 (전화번호 제외).
  const grouped = /\b(\d{3,6})-(\d{2,6})-(\d{4,7})\b/g
  for (const match of text.matchAll(grouped)) {
    const digits = match[0].replace(/\D/g, '')
    if (digits.length < 10 || digits.length > 14) continue
    // 휴대폰·지역번호 형태는 계좌로 보지 않는다.
    if (/^01[016789]/.test(digits) || digits.startsWith('02')) continue
    if (ACCOUNT_KEYWORD.test(text)) return true
    // 키워드가 없어도 전형적인 계좌 그룹(예: 110-123-456789)은 경고한다.
    if (match[1].length === 3 && match[3].length >= 6) return true
  }
  // 키워드 + 연속 숫자 10~14자리.
  if (ACCOUNT_KEYWORD.test(text) && /\b\d{10,14}\b/.test(text)) return true
  return false
}

function hasDoorCode(text: string): boolean {
  // 도어락/현관 + 숫자 코드 (예: 도어락 1234#, 현관 비밀번호 5678*)
  const pattern =
    /(도어락|현관|door\s*(lock|code)|玄関|门锁|門鎖)[^\d\n]{0,12}(\d{4,8})\s*[#*]?/i
  return pattern.test(text)
}

function hasPasswordPhrase(text: string): boolean {
  // 비밀번호/패스워드/password + 값. "비밀번호 알려주세요" 같은 요청 문구는
  // 값이 숫자를 포함하거나 구분자(:/=)가 있을 때만 잡는다.
  const withSeparator =
    /(비밀번호|패스워드|암호|password|passwd|pwd|パスワード|密码|密碼)\s*[:：=]\s*\S+/i
  if (withSeparator.test(text)) return true
  const koreanValue =
    /(비밀번호|패스워드|암호)(는|은|이|가)?\s*([A-Za-z0-9!@#$%^&*]{4,})/i
  const match = text.match(koreanValue)
  if (match && /\d/.test(match[3])) return true
  const englishValue = /(password|passwd|pwd)\s+is\s+(\S+)/i
  const enMatch = text.match(englishValue)
  if (enMatch && /\d/.test(enMatch[2])) return true
  return false
}

/**
 * 글 내용에서 개인정보·비밀번호로 보이는 패턴을 찾는다.
 * 실제 값은 반환하지 않는다(종류만). 제출 차단이 아니라 경고용이다.
 */
export function detectSensitivePatterns(text: string): SensitiveFinding[] {
  if (!text.trim()) return []
  const findings: SensitiveFinding[] = []
  if (hasResidentId(text)) findings.push({ kind: 'residentId' })
  if (hasCardNumber(text)) findings.push({ kind: 'card' })
  if (hasBankAccount(text)) findings.push({ kind: 'bankAccount' })
  if (hasDoorCode(text)) findings.push({ kind: 'doorCode' })
  // 도어락 비밀번호는 doorCode로 이미 잡히므로 중복 경고하지 않는다.
  if (hasPasswordPhrase(text) && !findings.some((f) => f.kind === 'doorCode')) {
    findings.push({ kind: 'password' })
  }
  return findings
}

/* ------------------------------------------------------------------ */
/* 초안 저장/복원 (localStorage, 만료 포함)                            */
/* ------------------------------------------------------------------ */

export interface DraftStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export const DEFAULT_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000

interface DraftEnvelope<T> {
  v: 1
  savedAt: number
  expiresAt: number
  data: T
}

function defaultStorage(): DraftStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

const DRAFT_PREFIX = 'stay-concierge-draft:'

export function draftStorageKey(key: string): string {
  return `${DRAFT_PREFIX}${key}`
}

/** 초안을 만료 시각과 함께 저장한다. 저장 실패(용량·차단)는 조용히 무시한다. */
export function saveDraft<T>(
  key: string,
  data: T,
  options: { ttlMs?: number; now?: number; storage?: DraftStorage | null } = {},
): void {
  const storage = options.storage === undefined ? defaultStorage() : options.storage
  if (!storage) return
  const now = options.now ?? Date.now()
  const envelope: DraftEnvelope<T> = {
    v: 1,
    savedAt: now,
    expiresAt: now + (options.ttlMs ?? DEFAULT_DRAFT_TTL_MS),
    data,
  }
  try {
    storage.setItem(draftStorageKey(key), JSON.stringify(envelope))
  } catch {
    // 저장소가 막혀 있어도 입력 자체는 계속된다.
  }
}

/** 만료되지 않은 초안만 돌려준다. 만료·손상된 값은 지우고 null. */
export function loadDraft<T>(
  key: string,
  options: { now?: number; storage?: DraftStorage | null } = {},
): T | null {
  const storage = options.storage === undefined ? defaultStorage() : options.storage
  if (!storage) return null
  let raw: string | null
  try {
    raw = storage.getItem(draftStorageKey(key))
  } catch {
    return null
  }
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<DraftEnvelope<T>>
    const now = options.now ?? Date.now()
    if (
      parsed.v !== 1 ||
      typeof parsed.expiresAt !== 'number' ||
      parsed.expiresAt <= now ||
      !('data' in parsed)
    ) {
      clearDraft(key, { storage })
      return null
    }
    return parsed.data as T
  } catch {
    clearDraft(key, { storage })
    return null
  }
}

export function clearDraft(
  key: string,
  options: { storage?: DraftStorage | null } = {},
): void {
  const storage = options.storage === undefined ? defaultStorage() : options.storage
  if (!storage) return
  try {
    storage.removeItem(draftStorageKey(key))
  } catch {
    // 무시
  }
}

/* ------------------------------------------------------------------ */
/* 검수 방치 판정                                                      */
/* ------------------------------------------------------------------ */

export interface ReviewableItem {
  reviewedAt: string | null
  createdAt?: string | null
  updatedAt?: string | null
}

export const STALE_REVIEW_DAYS = 3

/**
 * 미검수 상태로 며칠째인지. 검수 완료·날짜 없음·미래 날짜면 null.
 * 기준 시각은 마지막 수정(updatedAt), 없으면 생성(createdAt)이다.
 */
export function staleReviewAgeDays(
  item: ReviewableItem,
  now: number = Date.now(),
): number | null {
  if (item.reviewedAt) return null
  const base = item.updatedAt || item.createdAt
  if (!base) return null
  const baseMs = Date.parse(base)
  if (Number.isNaN(baseMs) || baseMs > now) return null
  return Math.floor((now - baseMs) / (24 * 60 * 60 * 1000))
}

/** 검수 대기 3일 이상 방치됐는지. */
export function isStaleReview(
  item: ReviewableItem,
  now: number = Date.now(),
  thresholdDays: number = STALE_REVIEW_DAYS,
): boolean {
  const age = staleReviewAgeDays(item, now)
  return age !== null && age >= thresholdDays
}

/* ------------------------------------------------------------------ */
/* 약관 재동의 · 신고 임계값 · RPC 응답 해석                            */
/* ------------------------------------------------------------------ */

/** 저장된 약관 버전이 현재 버전과 다르면(없음 포함) 재동의가 필요하다. */
export function needsTermsReconsent(
  profileTermsVersion: string | null | undefined,
  currentVersion: string,
): boolean {
  return (profileTermsVersion ?? '') !== currentVersion
}

/** 신고 임계값: 1~100 사이 정수만 허용한다. */
export function isValidReportThreshold(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 100
}

/**
 * reissue_request_token RPC 응답에서 새 토큰을 꺼낸다.
 * 문자열, { token }, { new_token }, [{ token }] 형태를 모두 받는다.
 */
export function extractReissuedToken(data: unknown): string | null {
  if (typeof data === 'string') return data.trim() || null
  if (Array.isArray(data)) {
    return data.length > 0 ? extractReissuedToken(data[0]) : null
  }
  if (data && typeof data === 'object') {
    const row = data as Record<string, unknown>
    for (const key of ['token', 'new_token', 'request_token']) {
      const value = row[key]
      if (typeof value === 'string' && value.trim()) return value.trim()
    }
  }
  return null
}

/** 내 데이터 내보내기 파일명 (예: stay-concierge-my-data-2026-12-19.json) */
export function exportFileName(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `stay-concierge-my-data-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`
}
