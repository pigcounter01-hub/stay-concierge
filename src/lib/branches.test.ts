import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  BRANCH_ALL,
  BRANCH_UNASSIGNED,
  defaultBranch,
  filterPropertiesByBranch,
  moveBranch,
  sortBranches,
  summarizeBranches,
  validateBranchName,
  type Branch,
} from './branches'
import { duplicateProperty, type Property } from './properties'

const branch = (over: Partial<Branch>): Branch => ({
  id: 'b1',
  ownerId: 'owner',
  name: '강남점',
  sortOrder: 0,
  isDefault: true,
  createdAt: '2026-12-19T00:00:00.000Z',
  ...over,
})

const property = (over: Partial<Property>): Property => ({
  id: 'p1',
  ownerId: 'owner',
  name: '숙소',
  type: '원룸',
  publicSlug: 'p1',
  contactGuide: '',
  coverImageUrl: '',
  published: false,
  isActive: true,
  createdAt: '2026-12-19T00:00:00.000Z',
  checkoutItems: [],
  reviewUrl: '',
  branchId: 'b1',
  ...over,
})

describe('지점 이름 검증', () => {
  it('빈 이름·긴 이름·중복 이름을 막는다', () => {
    const existing = [branch({})]
    expect(validateBranchName(' ', existing)).toBeTruthy()
    expect(validateBranchName('가'.repeat(61), existing)).toBeTruthy()
    expect(validateBranchName(' 강남점 ', existing)).toBeTruthy()
    expect(validateBranchName('홍대점', existing)).toBeNull()
    expect(validateBranchName('강남점', existing, 'b1')).toBeNull()
  })
})

describe('지점 정렬·필터·집계', () => {
  const branches = [
    branch({ id: 'b2', name: '홍대점', sortOrder: 1, isDefault: false }),
    branch({}),
  ]
  const properties = [
    property({}),
    property({ id: 'p2', branchId: 'b2', published: true }),
    property({ id: 'p3', branchId: null }),
  ]

  it('순서대로 정렬하고 기본 지점을 찾는다', () => {
    expect(sortBranches(branches).map((b) => b.id)).toEqual(['b1', 'b2'])
    expect(defaultBranch(branches)?.id).toBe('b1')
  })

  it('전체·지점·미배정 필터가 동작한다', () => {
    expect(filterPropertiesByBranch(properties, BRANCH_ALL)).toHaveLength(3)
    expect(filterPropertiesByBranch(properties, 'b2').map((p) => p.id)).toEqual(['p2'])
    expect(
      filterPropertiesByBranch(properties, BRANCH_UNASSIGNED).map((p) => p.id),
    ).toEqual(['p3'])
  })

  it('순서 이동은 저장할 변경분만 돌려준다', () => {
    const changed = moveBranch(branches, 'b2', -1)
    expect(changed.map((b) => [b.id, b.sortOrder])).toEqual([
      ['b2', 0],
      ['b1', 1],
    ])
    expect(moveBranch(branches, 'b1', -1)).toEqual([])
  })

  it('지점별 숙소·발행·요청·청소를 집계한다', () => {
    const summaries = summarizeBranches(
      branches,
      properties,
      [
        { propertyId: 'p2', status: 'new' },
        { propertyId: 'p2', status: 'completed' },
        { propertyId: 'p1', status: 'new' },
      ],
      [{ propertyId: 'p2', status: 'submitted' }],
    )
    expect(summaries[0]).toMatchObject({
      branchId: 'b1',
      propertyCount: 1,
      openRequestCount: 1,
    })
    expect(summaries[1]).toMatchObject({
      branchId: 'b2',
      propertyCount: 1,
      publishedCount: 1,
      openRequestCount: 1,
      cleaningSubmittedCount: 1,
    })
  })

  it('숙소 복제본은 같은 지점에 남는다', () => {
    const { property: copy } = duplicateProperty(
      property({ branchId: 'b2' }),
      [],
      ['p1'],
      () => 'new-id',
      '2026-12-19T00:00:00.000Z',
    )
    expect(copy.branchId).toBe('b2')
  })
})

describe('지점 마이그레이션', () => {
  const migration = readFileSync(
    'supabase/migrations/20261219090000_branches_community_fix.sql',
    'utf8',
  )

  it('기본 지점 자동 배정과 남의 지점 차단이 있다', () => {
    expect(migration).toContain('create table if not exists public.branches')
    expect(migration).toContain('branches_one_default_idx')
    expect(migration).toContain('properties_assign_branch')
    expect(migration).toContain('본인 지점만 선택할 수 있습니다')
    expect(migration).toContain('기본 지점')
  })

  it('anon에는 지점 권한이 없다', () => {
    expect(migration).toContain('revoke all on public.branches from public, anon')
    expect(migration).toContain(
      'revoke select (branch_id) on public.properties from anon',
    )
    expect(migration).not.toMatch(/grant[^;]*branches[^;]*to anon/)
  })

  it('커뮤니티 글 등록 검사가 발행이 아닌 기본정보 기준이다', () => {
    const fn = migration.slice(
      migration.indexOf('community_assert_own_published_property'),
    )
    expect(fn).not.toContain('published = true')
    expect(fn).toContain('operator_name')
    expect(fn).toContain('address_area')
    expect(fn).toContain('operator_phone')
    // 자격 완화가 빠뜨린 노쇼 쓰기 제한 복원 + 옛 안내 문구 제거
    expect(migration).toContain('community_noshow_reports')
    expect(migration).not.toContain('숙소를 1개 이상 발행한')
  })

  it('분할본이 250줄 이하이고 순서가 적혀 있다', () => {
    for (const part of [1, 2]) {
      const sql = readFileSync(
        `docs/migration-20261219090000-branches-part${part}.sql`,
        'utf8',
      )
      expect(sql.split('\n').length).toBeLessThanOrEqual(250)
      expect(sql).toContain('begin;')
      expect(sql).toContain('commit;')
    }
  })
})
