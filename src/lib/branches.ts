import type { Locale } from './i18nCore'
import type { Property } from './properties'

/**
 * 지점(브랜드/그룹): 아이디 하나로 여러 숙소를 나눠 운영하기 위한 묶음.
 * 숙소는 지점 하나에 속하고, 지점을 안 고르면 기본 지점으로 들어간다.
 * 나중에 지점별 담당자·권한이 붙을 수 있게 owner 단위 구조로 둔다.
 */
export interface Branch {
  id: string
  ownerId: string
  name: string
  sortOrder: number
  isDefault: boolean
  createdAt: string
}

export const DEFAULT_BRANCH_NAME = '기본 지점'
export const BRANCH_ALL = 'all'
export const BRANCH_UNASSIGNED = 'unassigned'
export type BranchFilter = typeof BRANCH_ALL | typeof BRANCH_UNASSIGNED | string

const BRANCH_MESSAGES: Record<
  Locale,
  { nameRequired: string; nameTooLong: string; nameDuplicate: string }
> = {
  ko: {
    nameRequired: '지점 이름을 입력해 주세요.',
    nameTooLong: '지점 이름은 60자 이내로 입력해 주세요.',
    nameDuplicate: '같은 이름의 지점이 이미 있어요.',
  },
  en: {
    nameRequired: 'Please enter a branch name.',
    nameTooLong: 'Branch name must be 60 characters or fewer.',
    nameDuplicate: 'A branch with this name already exists.',
  },
  ja: {
    nameRequired: '拠点名を入力してください。',
    nameTooLong: '拠点名は60文字以内で入力してください。',
    nameDuplicate: '同じ名前の拠点が既にあります。',
  },
  zh: {
    nameRequired: '请输入分店名称。',
    nameTooLong: '分店名称请控制在60个字符以内。',
    nameDuplicate: '已存在同名的分店。',
  },
}

export function validateBranchName(
  name: string,
  existing: Branch[],
  excludeId: string | null = null,
  locale: Locale = 'ko',
): string | null {
  const m = BRANCH_MESSAGES[locale]
  const trimmed = name.trim()
  if (!trimmed) return m.nameRequired
  if (trimmed.length > 60) return m.nameTooLong
  const duplicate = existing.some(
    (b) =>
      b.id !== excludeId &&
      b.name.trim().toLowerCase() === trimmed.toLowerCase(),
  )
  if (duplicate) return m.nameDuplicate
  return null
}

/** 순서(sortOrder) → 생성 순. 원본 배열은 바꾸지 않는다. */
export function sortBranches(branches: Branch[]): Branch[] {
  return [...branches].sort(
    (a, b) =>
      a.sortOrder - b.sortOrder ||
      Date.parse(a.createdAt) - Date.parse(b.createdAt),
  )
}

export function defaultBranch(branches: Branch[]): Branch | null {
  return branches.find((b) => b.isDefault) ?? sortBranches(branches)[0] ?? null
}

/** 지점 필터에 맞는 숙소만. 'all'이면 전부, 'unassigned'면 지점 없는 숙소. */
export function filterPropertiesByBranch(
  properties: Property[],
  filter: BranchFilter,
): Property[] {
  if (filter === BRANCH_ALL) return properties
  if (filter === BRANCH_UNASSIGNED) {
    return properties.filter((p) => !p.branchId)
  }
  return properties.filter((p) => p.branchId === filter)
}

export function branchNameOf(
  branches: Branch[],
  branchId: string | null | undefined,
): string {
  if (!branchId) return ''
  return branches.find((b) => b.id === branchId)?.name ?? ''
}

/** 지점 순서 이동: 이웃과 sortOrder를 바꾼 새 배열(저장 대상만 반환). */
export function moveBranch(
  branches: Branch[],
  branchId: string,
  direction: -1 | 1,
): Branch[] {
  const sorted = sortBranches(branches)
  const index = sorted.findIndex((b) => b.id === branchId)
  const target = index + direction
  if (index < 0 || target < 0 || target >= sorted.length) return []
  const next = [...sorted]
  ;[next[index], next[target]] = [next[target], next[index]]
  // 순서를 0..n으로 다시 매겨 겹친 sortOrder가 있어도 확실히 바뀐다.
  return next
    .map((b, i) => ({ ...b, sortOrder: i }))
    .filter((b) => {
      const before = branches.find((x) => x.id === b.id)
      return before && before.sortOrder !== b.sortOrder
    })
}

export interface BranchSummary {
  branchId: string
  propertyCount: number
  publishedCount: number
  openRequestCount: number
  cleaningSubmittedCount: number
}

/** 요약 화면 지점별 집계. 요청·청소는 숙소 id로 지점에 연결한다. */
export function summarizeBranches(
  branches: Branch[],
  properties: Property[],
  requests: Array<{ propertyId: string; status: string }>,
  cleaning: Array<{ propertyId: string; status: string }>,
): BranchSummary[] {
  const branchOfProperty = new Map(properties.map((p) => [p.id, p.branchId]))
  return sortBranches(branches).map((branch) => {
    const mine = properties.filter((p) => p.branchId === branch.id)
    return {
      branchId: branch.id,
      propertyCount: mine.length,
      publishedCount: mine.filter((p) => p.published).length,
      openRequestCount: requests.filter(
        (r) =>
          branchOfProperty.get(r.propertyId) === branch.id &&
          r.status !== 'completed',
      ).length,
      cleaningSubmittedCount: cleaning.filter(
        (c) =>
          branchOfProperty.get(c.propertyId) === branch.id &&
          c.status === 'submitted',
      ).length,
    }
  })
}
