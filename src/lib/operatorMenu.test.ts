import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  OPERATOR_MENUS,
  menuFromHistoryState,
  menuNeedsProperty,
  operatorMenuView,
  parseOperatorMenu,
  showsBackToSummary,
} from './operatorMenu'

const appSource = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')
const extrasSource = readFileSync(
  new URL('../components/OperatorExtras.tsx', import.meta.url),
  'utf8',
)

describe('운영자 메뉴 빈 상태 판정', () => {
  it('숙소 필요 메뉴는 도움 요청·퇴실·청소·장소뿐이다', () => {
    expect(OPERATOR_MENUS.filter(menuNeedsProperty)).toEqual([
      'requests',
      'checkout',
      'cleaning',
      'extras',
    ])
  })

  it('숙소 0개면 숙소 필요 메뉴는 등록 안내를 보여준다', () => {
    for (const menu of ['requests', 'checkout', 'cleaning', 'extras'] as const) {
      expect(
        operatorMenuView({ menu, propertyCount: 0, loading: false, loadError: false }),
      ).toBe('no-property')
    }
  })

  it('숙소 0개여도 요약·내 숙소·설정은 본문을 보여준다', () => {
    for (const menu of ['summary', 'properties', 'settings'] as const) {
      expect(
        operatorMenuView({ menu, propertyCount: 0, loading: false, loadError: false }),
      ).toBe('content')
    }
  })

  it('숙소가 1개 이상이면 모든 메뉴가 본문을 보여준다', () => {
    for (const menu of OPERATOR_MENUS) {
      for (const propertyCount of [1, 3]) {
        expect(
          operatorMenuView({ menu, propertyCount, loading: true, loadError: true }),
        ).toBe('content')
      }
    }
  })

  it('숙소 0개 + 불러오는 중이면 로딩, 실패면 오류를 보여준다', () => {
    expect(
      operatorMenuView({ menu: 'extras', propertyCount: 0, loading: true, loadError: false }),
    ).toBe('loading')
    expect(
      operatorMenuView({ menu: 'extras', propertyCount: 0, loading: false, loadError: true }),
    ).toBe('load-error')
    // 실패가 로딩보다 우선한다 (재시도 동선 보장)
    expect(
      operatorMenuView({ menu: 'requests', propertyCount: 0, loading: true, loadError: true }),
    ).toBe('load-error')
  })

  it('요약이 아닌 모든 메뉴에 돌아가기를 보여준다', () => {
    expect(OPERATOR_MENUS.filter(showsBackToSummary)).toEqual([
      'properties',
      'requests',
      'community',
      'checkout',
      'cleaning',
      'extras',
      'settings',
    ])
  })

  it('새로고침 후 메뉴 유지: 아는 값만 받고 나머지는 요약', () => {
    expect(parseOperatorMenu('extras')).toBe('extras')
    expect(parseOperatorMenu('cleaning')).toBe('cleaning')
    expect(parseOperatorMenu('community')).toBe('community')
    expect(parseOperatorMenu('requests')).toBe('requests')
    expect(parseOperatorMenu(null)).toBe('summary')
    expect(parseOperatorMenu(undefined)).toBe('summary')
    expect(parseOperatorMenu('admin')).toBe('summary')
    expect(parseOperatorMenu('')).toBe('summary')
  })
})

describe('운영자 빈 페이지 회귀 방지', () => {
  it('장소·예약·부가서비스가 숙소 0개에 null을 반환하지 않는다', () => {
    expect(extrasSource).not.toContain('properties.length === 0) return null')
    expect(extrasSource).toContain('NoPropertyNotice')
  })

  it('숙소 필요 메뉴는 상태 안내를 거쳐 본문을 보여준다', () => {
    expect(appSource).toContain('operatorMenuView({')
    // 도움 요청·청소는 지점 필터 바와 함께 상태 안내를 거친다.
    expect(appSource).toContain('<OperatorRequests properties={mineFiltered}')
    expect(appSource).toContain("menuStateNotice ?? <OperatorCheckout")
    expect(appSource).toContain('<OperatorCleaning properties={mineFiltered}')
    expect(appSource).toContain('menuStateNotice ?? (')
    expect(appSource).toContain("onRegister={() => setOpMenu('properties')}")
  })

  it('하위 메뉴 상단에 요약으로 돌아가기가 있다', () => {
    expect(appSource).toContain('showsBackToSummary(opMenu)')
    expect(appSource).toContain("<BackToSummaryButton onClick={() => setOpMenu('summary')} />")
  })

  it('lazy 로딩·실패가 메뉴 영역 안에서 처리된다', () => {
    expect(appSource).toContain('<MenuErrorBoundary')
    expect(appSource).toContain('<Suspense fallback={<MenuLoading />}>')
  })

  it("요약 '전체 보기'는 도움 요청 메뉴로 이동한다", () => {
    expect(appSource).toContain(
      "onClick={() => setOpMenu('requests')} className=\"min-h-11 text-sm font-extrabold",
    )
    expect(appSource).toContain("t('dashViewAll')")
  })
})

describe('브라우저 뒤로/앞으로 메뉴 복원', () => {
  it('히스토리 상태의 메뉴를 꺼내고, 모르는 값은 요약으로', () => {
    expect(menuFromHistoryState({ opMenu: 'requests' })).toBe('requests')
    expect(menuFromHistoryState({ opMenu: 'nope' })).toBe('summary')
    expect(menuFromHistoryState(null)).toBe('summary')
    expect(menuFromHistoryState('requests')).toBe('summary')
    expect(menuFromHistoryState({})).toBe('summary')
  })
})
