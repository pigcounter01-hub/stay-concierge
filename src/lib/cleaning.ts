import { appUrl, BASE_PATH } from './basePath'
import type { Locale, MessageKey } from './i18nCore'
import type { Tone } from './dashboardTone'

/**
 * 청소 업무 도메인 규칙.
 * - 운영자가 수동으로 일정을 만들고 업무 전용 비공개 링크를 발급한다.
 * - 담당자는 로그인 없이 링크(토큰은 URL 해시)로만 자기 업무 하나에 접근한다.
 * - 완료 제출 뒤에는 수정할 수 없고, 운영자가 반려하면 다시 작업할 수 있다.
 * 서버(RPC/RLS)가 최종 방어선이고, 이 파일은 화면 판정과 입력 검증을 맡는다.
 */

export type CleaningStatus =
  | 'scheduled'
  | 'in_progress'
  | 'submitted'
  | 'confirmed'
  | 'rejected'

export const CLEANING_STATUSES: CleaningStatus[] = [
  'scheduled',
  'in_progress',
  'submitted',
  'confirmed',
  'rejected',
]

export type CleaningPhotoKind = 'before' | 'after'

export const CLEANING_STATUS_LABEL_KEYS: Record<CleaningStatus, MessageKey> = {
  scheduled: 'clnStatusScheduled',
  in_progress: 'clnStatusInProgress',
  submitted: 'clnStatusSubmitted',
  confirmed: 'clnStatusConfirmed',
  rejected: 'clnStatusRejected',
}

export interface CleaningChecklistItem {
  label: string
  done: boolean
}

export interface CleaningJob {
  id: string
  propertyId: string
  scheduledAt: string
  assigneeName: string
  /** 담당자 연락처. 운영자 본인만 조회한다(담당자·관리자 화면에 나가지 않는다). */
  assigneeContact: string
  instructions: string
  checklist: CleaningChecklistItem[]
  shareAddress: boolean
  shareAccess: boolean
  status: CleaningStatus
  cleanerMemo: string
  startedAt: string | null
  submittedAt: string | null
  reviewedAt: string | null
  reviewReason: string
  /** 링크 상태 표시용. 토큰 원문·해시는 클라이언트에 오지 않는다. */
  linkIssuedAt: string | null
  linkExpiresAt: string | null
  linkRevokedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface CleaningPhoto {
  id: string
  jobId: string
  kind: CleaningPhotoKind
  fileName: string
  createdAt: string
  /** 운영자 조회용 단기 서명 URL. 담당자 화면에서는 비어 있다. */
  signedUrl?: string
}

export type CleaningEventType =
  | 'created'
  | 'updated'
  | 'link_issued'
  | 'link_revoked'
  | 'started'
  | 'submitted'
  | 'confirmed'
  | 'rejected'
  | 'resumed'

export interface CleaningEvent {
  actorType: 'operator' | 'cleaner' | 'system'
  eventType: CleaningEventType
  message: string
  createdAt: string
}

/** 담당자 링크로 본 업무. 주소·출입 정보는 운영자가 공개 선택한 것만 채워진다. */
export interface CleaningTaskView {
  propertyName: string
  scheduledAt: string
  assigneeName: string
  instructions: string
  checklist: CleaningChecklistItem[]
  cleanerMemo: string
  status: CleaningStatus
  submittedAt: string | null
  reviewReason: string
  address: string
  accessGuide: string
  doorCode: string
  photos: CleaningPhoto[]
  linkExpiresAt: string | null
}

export const MAX_CHECKLIST_ITEMS = 50
export const MAX_CHECKLIST_LABEL_LENGTH = 200
export const MAX_ASSIGNEE_NAME_LENGTH = 100
export const MAX_ASSIGNEE_CONTACT_LENGTH = 100
export const MAX_INSTRUCTIONS_LENGTH = 2000
export const MAX_MEMO_LENGTH = 1000
export const MAX_REVIEW_REASON_LENGTH = 1000

/** 사진 제한: 전/후 각 10장, 장당 압축 후 5MB, JPEG/PNG/WebP (버킷 제한과 동일). */
export const MAX_CLEANING_PHOTOS_PER_KIND = 10
export const MAX_CLEANING_PHOTO_BYTES = 5 * 1024 * 1024
export const CLEANING_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const CLEANING_PHOTOS_BUCKET = 'cleaning-photos'

/** 링크 만료 기본값: 일정 시각 + 48시간(발급 직후 만료를 막기 위해 최소 발급 + 24시간). */
export const DEFAULT_LINK_EXPIRY_AFTER_SCHEDULE_HOURS = 48
export const MIN_LINK_EXPIRY_AFTER_ISSUE_HOURS = 24
export const MAX_LINK_EXPIRY_DAYS = 30

const DEFAULT_ITEMS: Record<Locale, string[]> = {
  ko: [
    '침구 교체',
    '욕실 청소·소독',
    '주방 청소',
    '바닥 청소',
    '쓰레기 비우기·분리수거',
    '소모품 보충',
    '가전·조명 작동 확인',
    '퇴실 전 최종 점검',
  ],
  en: [
    'Change bedding',
    'Clean and disinfect bathroom',
    'Clean kitchen',
    'Clean floors',
    'Empty trash and recycling',
    'Restock supplies',
    'Check appliances and lights',
    'Final check before leaving',
  ],
  ja: [
    '寝具の交換',
    '浴室の清掃・消毒',
    'キッチンの清掃',
    '床の清掃',
    'ゴミ出し・分別',
    '消耗品の補充',
    '家電・照明の動作確認',
    '退出前の最終確認',
  ],
  zh: [
    '更换床品',
    '浴室清洁消毒',
    '厨房清洁',
    '地面清洁',
    '倒垃圾与分类',
    '补充消耗品',
    '检查家电与照明',
    '离开前最终检查',
  ],
}

export function defaultCleaningItems(locale: Locale = 'ko'): string[] {
  return [...DEFAULT_ITEMS[locale]]
}

/** 한 줄에 한 항목인 텍스트를 체크리스트 항목 목록으로 바꾼다(빈 줄·중복 제거). */
export function parseChecklistText(text: string): string[] {
  const seen = new Set<string>()
  const items: string[] = []
  for (const line of text.split('\n')) {
    const label = line.trim()
    if (!label || seen.has(label)) continue
    seen.add(label)
    items.push(label)
  }
  return items
}

export function checklistToText(items: Array<string | CleaningChecklistItem>): string {
  return items.map((item) => (typeof item === 'string' ? item : item.label)).join('\n')
}

export function toChecklist(items: string[]): CleaningChecklistItem[] {
  return items.map((label) => ({ label, done: false }))
}

/** 서버 jsonb 등 알 수 없는 값을 체크리스트로 정규화한다. */
export function normalizeChecklist(value: unknown): CleaningChecklistItem[] {
  if (!Array.isArray(value)) return []
  const items: CleaningChecklistItem[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue
    const row = entry as Record<string, unknown>
    const label = typeof row.label === 'string' ? row.label.trim() : ''
    if (!label) continue
    items.push({ label, done: row.done === true })
  }
  return items
}

export function checkedCount(checklist: CleaningChecklistItem[]): number {
  return checklist.filter((item) => item.done).length
}

export function isChecklistComplete(checklist: CleaningChecklistItem[]): boolean {
  return checklist.length > 0 && checklist.every((item) => item.done)
}

/**
 * 상태 전이 규칙.
 * scheduled → in_progress → submitted → confirmed(종료) / rejected → in_progress …
 * 제출(submitted) 뒤 담당자 수정은 없고, 반려(rejected) 때만 다시 열린다.
 */
export function canTransitionCleaning(
  from: CleaningStatus,
  to: CleaningStatus,
): boolean {
  if (from === to) return true
  switch (from) {
    case 'scheduled':
      return to === 'in_progress' || to === 'submitted'
    case 'in_progress':
      return to === 'submitted'
    case 'submitted':
      return to === 'confirmed' || to === 'rejected'
    case 'rejected':
      return to === 'in_progress' || to === 'submitted'
    case 'confirmed':
      return false
  }
}

/** 담당자가 체크·사진·메모를 바꿀 수 있는 상태인지. */
export function isCleanerEditable(status: CleaningStatus): boolean {
  return status === 'scheduled' || status === 'in_progress' || status === 'rejected'
}

/** 운영자가 일정 정보를 고칠 수 있는 상태인지(제출·확인 뒤에는 이력 보존). */
export function isOperatorEditable(status: CleaningStatus): boolean {
  return isCleanerEditable(status)
}

export type CleaningLinkState = 'none' | 'active' | 'expired' | 'revoked'

export function cleaningLinkState(
  job: Pick<CleaningJob, 'linkIssuedAt' | 'linkExpiresAt' | 'linkRevokedAt'>,
  now: Date = new Date(),
): CleaningLinkState {
  if (!job.linkIssuedAt) return 'none'
  if (job.linkRevokedAt) return 'revoked'
  if (job.linkExpiresAt && Date.parse(job.linkExpiresAt) <= now.getTime()) {
    return 'expired'
  }
  return 'active'
}

/**
 * 링크 폐기 가능 여부. 확인 완료 뒤에도 유효한 링크는 폐기할 수 있어야 한다.
 * (주소·출입 정보를 공유한 링크가 만료까지 살아 있으면 운영자가 끊을 방법이 없다.)
 * 재발급은 확인 완료 뒤에는 막지만, 폐기는 상태와 무관하게 허용한다.
 */
export function canRevokeCleaningLink(
  job: Pick<CleaningJob, 'linkIssuedAt' | 'linkExpiresAt' | 'linkRevokedAt'>,
  now: Date = new Date(),
): boolean {
  return cleaningLinkState(job, now) === 'active'
}

/** 기본 만료 시각: 일정 + 48시간과 발급 + 24시간 중 늦은 쪽. */
export function defaultLinkExpiresAt(scheduledAt: string, issuedAt: Date): Date {
  const afterSchedule =
    Date.parse(scheduledAt) + DEFAULT_LINK_EXPIRY_AFTER_SCHEDULE_HOURS * 3600_000
  const afterIssue = issuedAt.getTime() + MIN_LINK_EXPIRY_AFTER_ISSUE_HOURS * 3600_000
  const cap = issuedAt.getTime() + MAX_LINK_EXPIRY_DAYS * 24 * 3600_000
  return new Date(Math.min(Math.max(afterSchedule, afterIssue), cap))
}

export type LinkExpiryChoice = 'default' | '1d' | '3d' | '7d' | '14d'

/**
 * 운영자가 고른 만료 선택을 절대 시각으로 바꾼다.
 * 'default'는 null을 돌려 서버 기본값(일정+48시간, 최소 발급+24시간)을 쓰게 한다.
 */
export function linkExpiryForChoice(
  choice: LinkExpiryChoice,
  now: Date = new Date(),
): string | null {
  if (choice === 'default') return null
  const days = { '1d': 1, '3d': 3, '7d': 7, '14d': 14 }[choice]
  return new Date(now.getTime() + days * 24 * 3600_000).toISOString()
}

export function cleaningTone(status: CleaningStatus): Tone {
  switch (status) {
    case 'scheduled':
      return 'info'
    case 'in_progress':
      return 'warning'
    case 'submitted':
      return 'danger'
    case 'confirmed':
      return 'success'
    case 'rejected':
      return 'warning'
  }
}

/** 게시판 정렬: 확인 대기(제출)를 먼저, 그다음 일정이 가까운 순. */
export function sortCleaningJobs(jobs: CleaningJob[]): CleaningJob[] {
  const rank: Record<CleaningStatus, number> = {
    submitted: 0,
    rejected: 1,
    in_progress: 2,
    scheduled: 3,
    confirmed: 4,
  }
  return [...jobs].sort((a, b) => {
    if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status]
    return Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt)
  })
}

export function cleaningCounts(
  jobs: CleaningJob[],
): Record<CleaningStatus, number> {
  const counts: Record<CleaningStatus, number> = {
    scheduled: 0,
    in_progress: 0,
    submitted: 0,
    confirmed: 0,
    rejected: 0,
  }
  for (const job of jobs) counts[job.status] += 1
  return counts
}

/**
 * 새 알림(메뉴 강조) 대상: 완료 제출된 업무를 제출 시각 기준으로 센다.
 * 확인·반려된 업무는 새 알림에서 빠진다.
 */
export function cleaningAlertItems(
  jobs: CleaningJob[],
): Array<{ createdAt: string }> {
  return jobs
    .filter((job) => job.status === 'submitted' && job.submittedAt)
    .map((job) => ({ createdAt: job.submittedAt as string }))
}

/** 담당자 전용 링크. 토큰은 서버 로그에 남지 않게 URL 해시에 둔다. */
export function cleaningTaskUrl(
  origin: string,
  token?: string,
  basePath: string = BASE_PATH,
): string {
  const base = appUrl(origin, '/cleaning', basePath)
  return token ? `${base}#${token}` : base
}

const MESSAGES: Record<
  Locale,
  {
    propertyRequired: string
    scheduledRequired: string
    scheduledInvalid: string
    assigneeTooLong: (max: number) => string
    contactTooLong: (max: number) => string
    instructionsTooLong: (max: number) => string
    checklistRequired: string
    checklistTooMany: (max: number) => string
    checklistLabelTooLong: (max: number) => string
    memoTooLong: (max: number) => string
    reasonRequired: string
    reasonTooLong: (max: number) => string
    photoCount: (max: number) => string
    photoType: string
    photoSize: string
  }
> = {
  ko: {
    propertyRequired: '숙소를 선택해 주세요.',
    scheduledRequired: '청소 날짜와 시간을 입력해 주세요.',
    scheduledInvalid: '청소 날짜와 시간이 올바르지 않아요.',
    assigneeTooLong: (max) => `담당자 이름은 ${max}자 이하로 입력해 주세요.`,
    contactTooLong: (max) => `담당자 연락처는 ${max}자 이하로 입력해 주세요.`,
    instructionsTooLong: (max) => `전달 사항은 ${max}자 이하로 입력해 주세요.`,
    checklistRequired: '체크리스트 항목을 한 개 이상 입력해 주세요.',
    checklistTooMany: (max) => `체크리스트는 최대 ${max}개까지 입력할 수 있어요.`,
    checklistLabelTooLong: (max) => `체크리스트 항목은 ${max}자 이하로 입력해 주세요.`,
    memoTooLong: (max) => `메모는 ${max}자 이하로 입력해 주세요.`,
    reasonRequired: '반려 사유를 입력해 주세요.',
    reasonTooLong: (max) => `반려 사유는 ${max}자 이하로 입력해 주세요.`,
    photoCount: (max) => `사진은 전/후 각각 최대 ${max}장까지 올릴 수 있어요.`,
    photoType: '사진은 JPEG, PNG, WebP만 올릴 수 있어요.',
    photoSize: '사진은 장당 5MB 이하만 올릴 수 있어요.',
  },
  en: {
    propertyRequired: 'Please choose a property.',
    scheduledRequired: 'Please enter the cleaning date and time.',
    scheduledInvalid: 'The cleaning date and time are not valid.',
    assigneeTooLong: (max) => `Assignee name must be ${max} characters or fewer.`,
    contactTooLong: (max) => `Assignee contact must be ${max} characters or fewer.`,
    instructionsTooLong: (max) => `Instructions must be ${max} characters or fewer.`,
    checklistRequired: 'Please enter at least one checklist item.',
    checklistTooMany: (max) => `Checklist can have at most ${max} items.`,
    checklistLabelTooLong: (max) => `Each checklist item must be ${max} characters or fewer.`,
    memoTooLong: (max) => `Memo must be ${max} characters or fewer.`,
    reasonRequired: 'Please enter a reason for sending it back.',
    reasonTooLong: (max) => `Reason must be ${max} characters or fewer.`,
    photoCount: (max) => `You can upload up to ${max} before photos and ${max} after photos.`,
    photoType: 'Only JPEG, PNG, or WebP photos can be uploaded.',
    photoSize: 'Each photo must be 5MB or smaller.',
  },
  ja: {
    propertyRequired: '宿を選択してください。',
    scheduledRequired: '清掃の日時を入力してください。',
    scheduledInvalid: '清掃の日時が正しくありません。',
    assigneeTooLong: (max) => `担当者名は${max}文字以下で入力してください。`,
    contactTooLong: (max) => `担当者の連絡先は${max}文字以下で入力してください。`,
    instructionsTooLong: (max) => `伝達事項は${max}文字以下で入力してください。`,
    checklistRequired: 'チェックリスト項目を1つ以上入力してください。',
    checklistTooMany: (max) => `チェックリストは最大${max}件まで入力できます。`,
    checklistLabelTooLong: (max) => `チェックリスト項目は${max}文字以下で入力してください。`,
    memoTooLong: (max) => `メモは${max}文字以下で入力してください。`,
    reasonRequired: '差し戻し理由を入力してください。',
    reasonTooLong: (max) => `差し戻し理由は${max}文字以下で入力してください。`,
    photoCount: (max) => `写真は前/後それぞれ最大${max}枚までアップロードできます。`,
    photoType: '写真はJPEG、PNG、WebPのみアップロードできます。',
    photoSize: '写真は1枚5MB以下のみアップロードできます。',
  },
  zh: {
    propertyRequired: '请选择房源。',
    scheduledRequired: '请输入清洁日期和时间。',
    scheduledInvalid: '清洁日期和时间不正确。',
    assigneeTooLong: (max) => `负责人姓名须在 ${max} 个字符以内。`,
    contactTooLong: (max) => `负责人联系方式须在 ${max} 个字符以内。`,
    instructionsTooLong: (max) => `传达事项须在 ${max} 个字符以内。`,
    checklistRequired: '请至少输入一项检查清单。',
    checklistTooMany: (max) => `检查清单最多可输入 ${max} 项。`,
    checklistLabelTooLong: (max) => `每项检查清单须在 ${max} 个字符以内。`,
    memoTooLong: (max) => `备注须在 ${max} 个字符以内。`,
    reasonRequired: '请输入退回原因。',
    reasonTooLong: (max) => `退回原因须在 ${max} 个字符以内。`,
    photoCount: (max) => `清洁前/后照片各最多可上传 ${max} 张。`,
    photoType: '照片只能上传 JPEG、PNG、WebP。',
    photoSize: '每张照片须在 5MB 以下。',
  },
}

export function validateChecklistItems(
  items: string[],
  locale: Locale = 'ko',
): string | null {
  const m = MESSAGES[locale]
  if (items.length === 0) return m.checklistRequired
  if (items.length > MAX_CHECKLIST_ITEMS) return m.checklistTooMany(MAX_CHECKLIST_ITEMS)
  if (items.some((item) => item.length > MAX_CHECKLIST_LABEL_LENGTH)) {
    return m.checklistLabelTooLong(MAX_CHECKLIST_LABEL_LENGTH)
  }
  return null
}

export function validateCleaningJobInput(
  input: {
    propertyId: string
    scheduledAt: string
    assigneeName: string
    assigneeContact: string
    instructions: string
    checklistItems: string[]
  },
  locale: Locale = 'ko',
): string | null {
  const m = MESSAGES[locale]
  if (!input.propertyId) return m.propertyRequired
  if (!input.scheduledAt) return m.scheduledRequired
  if (Number.isNaN(Date.parse(input.scheduledAt))) return m.scheduledInvalid
  if (input.assigneeName.trim().length > MAX_ASSIGNEE_NAME_LENGTH) {
    return m.assigneeTooLong(MAX_ASSIGNEE_NAME_LENGTH)
  }
  if (input.assigneeContact.trim().length > MAX_ASSIGNEE_CONTACT_LENGTH) {
    return m.contactTooLong(MAX_ASSIGNEE_CONTACT_LENGTH)
  }
  if (input.instructions.trim().length > MAX_INSTRUCTIONS_LENGTH) {
    return m.instructionsTooLong(MAX_INSTRUCTIONS_LENGTH)
  }
  return validateChecklistItems(input.checklistItems, locale)
}

export function validateCleanerMemo(memo: string, locale: Locale = 'ko'): string | null {
  return memo.trim().length > MAX_MEMO_LENGTH
    ? MESSAGES[locale].memoTooLong(MAX_MEMO_LENGTH)
    : null
}

export function validateRejectReason(
  reason: string,
  locale: Locale = 'ko',
): string | null {
  const m = MESSAGES[locale]
  if (!reason.trim()) return m.reasonRequired
  if (reason.trim().length > MAX_REVIEW_REASON_LENGTH) {
    return m.reasonTooLong(MAX_REVIEW_REASON_LENGTH)
  }
  return null
}

/** 이미 올린 장수(existingCount)를 포함해 전/후 각각의 상한을 검사한다. */
export function validateCleaningPhotos(
  files: Array<{ type: string; size: number }>,
  existingCount: number,
  locale: Locale = 'ko',
): string | null {
  const m = MESSAGES[locale]
  if (existingCount + files.length > MAX_CLEANING_PHOTOS_PER_KIND) {
    return m.photoCount(MAX_CLEANING_PHOTOS_PER_KIND)
  }
  for (const file of files) {
    if (!CLEANING_PHOTO_TYPES.includes(file.type)) return m.photoType
    if (file.size <= 0 || file.size > MAX_CLEANING_PHOTO_BYTES) return m.photoSize
  }
  return null
}
