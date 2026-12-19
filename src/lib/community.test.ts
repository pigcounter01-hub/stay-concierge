import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  HELP_CATEGORIES,
  MARKET_CATEGORIES,
  MARKET_CONDITIONS,
  MARKET_KINDS,
  canAcceptInquiry,
  canApplyHelp,
  canCancelHelp,
  canCancelMarket,
  canCompleteMarket,
  canConfirmCompletion,
  canInquireMarket,
  canReportCompletion,
  canReview,
  canSelectApplication,
  communityAlertItems,
  contactVisibleNow,
  deadlineForOption,
  effectiveHelpStatus,
  openHelpBadgeCount,
  photoLimitExceeded,
  sortHelpPosts,
  sortMarketPosts,
  validateApplication,
  validateCancelReason,
  validateHelpPost,
  validateInquiry,
  validateMarketPost,
  validateReport,
  validateReview,
  type HelpPost,
  type MarketPost,
} from './community'
import { OPERATOR_MENUS } from './operatorMenu'
import { MASTER_MENUS } from './masterDashboard'
import { ko } from './locales/ko'
import en from './locales/en'
import ja from './locales/ja'
import zh from './locales/zh'

const NOW = new Date('2026-12-19T12:00:00+09:00')
const FUTURE = '2026-12-19T13:00:00+09:00'
const PAST = '2026-12-19T11:00:00+09:00'

function helpPost(partial: Partial<HelpPost>): HelpPost {
  return {
    id: 'h1',
    author: {
      id: 'a1',
      displayName: '운영자',
      ratingAverage: null,
      ratingCount: 0,
      completedCount: 0,
    },
    isMine: false,
    propertyId: 'p1',
    category: 'doorlock',
    region: '서울 마포구 연남동',
    description: '도어락 확인 부탁드립니다',
    rewardKrw: 50000,
    deadlineAt: FUTURE,
    status: 'open',
    matchedHelperId: null,
    matchedAt: null,
    completionReportedAt: null,
    completionNote: '',
    completedAt: null,
    cancelledAt: null,
    cancelReason: '',
    applicationCount: 0,
    myApplicationStatus: null,
    photoCount: 0,
    hidden: false,
    createdAt: '2026-12-19T11:30:00+09:00',
    updatedAt: '2026-12-19T11:30:00+09:00',
    ...partial,
  }
}

function marketPost(partial: Partial<MarketPost>): MarketPost {
  return {
    id: 'm1',
    author: {
      id: 'a1',
      displayName: '운영자',
      ratingAverage: null,
      ratingCount: 0,
      completedCount: 0,
    },
    isMine: false,
    propertyId: 'p1',
    kind: 'sale',
    category: 'bedding',
    condition: 'like_new',
    title: '침구 세트',
    description: '',
    priceKrw: 30000,
    exchangeWant: '',
    region: '서울 마포구 연남동',
    status: 'open',
    buyerId: null,
    deliveryMethod: null,
    reservedAt: null,
    completedAt: null,
    cancelledAt: null,
    cancelReason: '',
    inquiryCount: 0,
    myInquiryStatus: null,
    photoCount: 0,
    hidden: false,
    createdAt: '2026-12-19T11:30:00+09:00',
    updatedAt: '2026-12-19T11:30:00+09:00',
    ...partial,
  }
}

describe('커뮤니티 분류', () => {
  it('긴급 도움 종류 8개, 물품 카테고리 7개, 상태 3개, 거래 종류 3개', () => {
    expect(HELP_CATEGORIES).toHaveLength(8)
    expect(MARKET_CATEGORIES).toHaveLength(7)
    expect(MARKET_CONDITIONS).toHaveLength(3)
    expect(MARKET_KINDS).toEqual(['sale', 'exchange', 'free'])
  })

  it('운영자 메뉴는 요약·내 숙소·도움 요청 다음에 커뮤니티가 온다', () => {
    expect(OPERATOR_MENUS.slice(0, 4)).toEqual([
      'summary',
      'properties',
      'requests',
      'community',
    ])
    expect(MASTER_MENUS).toContain('community')
  })
})

describe('긴급 도움 상태 전이', () => {
  it('마감 지난 모집 글은 expired로 본다', () => {
    expect(effectiveHelpStatus(helpPost({ deadlineAt: PAST }), NOW)).toBe('expired')
    expect(effectiveHelpStatus(helpPost({}), NOW)).toBe('open')
    expect(
      effectiveHelpStatus(
        helpPost({ status: 'matched', deadlineAt: PAST }),
        NOW,
      ),
    ).toBe('matched')
  })

  it('지원: 자기 글·중복·마감 지난 글은 막는다', () => {
    expect(canApplyHelp(helpPost({}), NOW)).toBe(true)
    expect(canApplyHelp(helpPost({ isMine: true }), NOW)).toBe(false)
    expect(canApplyHelp(helpPost({ myApplicationStatus: 'pending' }), NOW)).toBe(false)
    expect(canApplyHelp(helpPost({ deadlineAt: PAST }), NOW)).toBe(false)
    expect(canApplyHelp(helpPost({ status: 'matched' }), NOW)).toBe(false)
    // 취소한 지원은 다시 지원할 수 있다
    expect(canApplyHelp(helpPost({ myApplicationStatus: 'withdrawn' }), NOW)).toBe(true)
  })

  it('매칭: 요청자가 마감 전에 대기 지원만 선택한다', () => {
    const mine = helpPost({ isMine: true })
    expect(canSelectApplication(mine, { status: 'pending' }, NOW)).toBe(true)
    expect(canSelectApplication(mine, { status: 'withdrawn' }, NOW)).toBe(false)
    expect(
      canSelectApplication(helpPost({ isMine: true, deadlineAt: PAST }), { status: 'pending' }, NOW),
    ).toBe(false)
    expect(canSelectApplication(helpPost({}), { status: 'pending' }, NOW)).toBe(false)
  })

  it('완료 보고는 매칭된 해결자, 확인은 보고 뒤 요청자만', () => {
    const matched = helpPost({ status: 'matched', matchedHelperId: 'helper' })
    expect(canReportCompletion(matched, 'helper')).toBe(true)
    expect(canReportCompletion(matched, 'other')).toBe(false)
    expect(
      canReportCompletion(
        helpPost({
          status: 'matched',
          matchedHelperId: 'helper',
          completionReportedAt: FUTURE,
        }),
        'helper',
      ),
    ).toBe(false)
    expect(canConfirmCompletion({ ...matched, isMine: true })).toBe(false)
    expect(
      canConfirmCompletion({
        ...matched,
        isMine: true,
        completionReportedAt: FUTURE,
      }),
    ).toBe(true)
  })

  it('취소: 요청자는 완료 전까지, 해결자는 매칭 뒤에만', () => {
    expect(canCancelHelp(helpPost({ isMine: true }), 'me')).toBe(true)
    expect(
      canCancelHelp(helpPost({ status: 'matched', matchedHelperId: 'helper' }), 'helper'),
    ).toBe(true)
    expect(canCancelHelp(helpPost({}), 'helper')).toBe(false)
    expect(canCancelHelp(helpPost({ isMine: true, status: 'completed' }), 'me')).toBe(false)
    expect(canCancelHelp(helpPost({ isMine: true, status: 'cancelled' }), 'me')).toBe(false)
  })
})

describe('물품 거래 상태 전이', () => {
  it('문의: 자기 글·중복·확정 뒤는 막는다', () => {
    expect(canInquireMarket(marketPost({}))).toBe(true)
    expect(canInquireMarket(marketPost({ isMine: true }))).toBe(false)
    expect(canInquireMarket(marketPost({ myInquiryStatus: 'pending' }))).toBe(false)
    expect(canInquireMarket(marketPost({ status: 'reserved' }))).toBe(false)
  })

  it('확정·완료·취소 권한', () => {
    expect(canAcceptInquiry(marketPost({ isMine: true }), { status: 'pending' })).toBe(true)
    expect(canAcceptInquiry(marketPost({}), { status: 'pending' })).toBe(false)
    const reserved = marketPost({ status: 'reserved', buyerId: 'buyer' })
    expect(canCompleteMarket(reserved, 'buyer')).toBe(true)
    expect(canCompleteMarket({ ...reserved, isMine: true }, 'me')).toBe(true)
    expect(canCompleteMarket(reserved, 'other')).toBe(false)
    expect(canCancelMarket(reserved, 'buyer')).toBe(true)
    expect(canCancelMarket(marketPost({}), 'buyer')).toBe(false)
    expect(canCancelMarket(marketPost({ isMine: true, status: 'completed' }), 'me')).toBe(false)
  })
})

describe('후기·연락처 공개 기간', () => {
  it('후기는 완료 당사자만 한 번', () => {
    expect(canReview(true, true, [], 'me')).toBe(true)
    expect(canReview(false, true, [], 'me')).toBe(false)
    expect(canReview(true, false, [], 'me')).toBe(false)
    expect(canReview(true, true, [{ reviewerId: 'me' }], 'me')).toBe(false)
    expect(canReview(true, true, [{ reviewerId: 'other' }], 'me')).toBe(true)
  })

  it('연락처는 매칭 중이거나 완료 7일 이내만', () => {
    expect(contactVisibleNow('matched', null, NOW)).toBe(true)
    expect(contactVisibleNow('reserved', null, NOW)).toBe(true)
    expect(contactVisibleNow('open', null, NOW)).toBe(false)
    expect(contactVisibleNow('cancelled', null, NOW)).toBe(false)
    expect(
      contactVisibleNow('completed', '2026-12-18T12:00:00+09:00', NOW),
    ).toBe(true)
    expect(
      contactVisibleNow('completed', '2026-12-01T12:00:00+09:00', NOW),
    ).toBe(false)
  })
})

describe('입력 검증', () => {
  const helpInput = {
    category: 'doorlock',
    region: '서울 마포구 연남동',
    description: '도어락 확인 부탁드립니다',
    rewardKrw: 50000,
    deadlineAt: FUTURE,
    exactAddress: '연남로 1길 1 101호',
    contactPhone: '010-1111-1111',
  }
  it('긴급 도움: 사례금 1만~30만, 마감 미래', () => {
    expect(validateHelpPost(helpInput, 'ko', NOW)).toBeNull()
    expect(validateHelpPost({ ...helpInput, rewardKrw: 9999 }, 'ko', NOW)).toBeTruthy()
    expect(validateHelpPost({ ...helpInput, rewardKrw: 300001 }, 'ko', NOW)).toBeTruthy()
    expect(validateHelpPost({ ...helpInput, rewardKrw: 10000 }, 'ko', NOW)).toBeNull()
    expect(validateHelpPost({ ...helpInput, rewardKrw: 300000 }, 'ko', NOW)).toBeNull()
    expect(validateHelpPost({ ...helpInput, deadlineAt: PAST }, 'ko', NOW)).toBeTruthy()
    expect(validateHelpPost({ ...helpInput, category: 'nope' }, 'ko', NOW)).toBeTruthy()
    expect(validateHelpPost({ ...helpInput, contactPhone: '123' }, 'ko', NOW)).toBeTruthy()
  })

  const marketInput = {
    kind: 'sale',
    category: 'bedding',
    condition: 'like_new',
    title: '침구 세트',
    description: '',
    priceKrw: 30000,
    exchangeWant: '',
    region: '서울 마포구 연남동',
    exactAddress: '연남로 1길 1 101호',
    contactPhone: '010-1111-1111',
  }
  it('물품: 판매는 가격, 교환은 희망 물품 필수', () => {
    expect(validateMarketPost(marketInput)).toBeNull()
    expect(validateMarketPost({ ...marketInput, priceKrw: null })).toBeTruthy()
    expect(
      validateMarketPost({
        ...marketInput,
        kind: 'exchange',
        priceKrw: null,
        exchangeWant: '',
      }),
    ).toBeTruthy()
    expect(
      validateMarketPost({
        ...marketInput,
        kind: 'free',
        priceKrw: null,
      }),
    ).toBeNull()
  })

  it('지원·문의·후기·취소·신고 검증', () => {
    expect(validateApplication({ etaMinutes: 30, message: '' })).toBeNull()
    expect(validateApplication({ etaMinutes: 3, message: '' })).toBeTruthy()
    expect(validateInquiry({ message: '', offerText: '' })).toBeTruthy()
    expect(validateInquiry({ message: '문의해요', offerText: '' })).toBeNull()
    expect(validateReview({ rating: 5, comment: '' })).toBeNull()
    expect(validateReview({ rating: 6, comment: '' })).toBeTruthy()
    expect(validateCancelReason('사유')).toBeNull()
    expect(validateCancelReason('x')).toBeTruthy()
    expect(validateReport({ reason: 'spam', detail: '' })).toBeNull()
    expect(validateReport({ reason: 'nope', detail: '' })).toBeTruthy()
  })

  it('사진 상한', () => {
    expect(photoLimitExceeded(4, 1, 5)).toBe(false)
    expect(photoLimitExceeded(5, 1, 5)).toBe(true)
    expect(photoLimitExceeded(0, 6, 5)).toBe(true)
  })
})

describe('마감 선택지·정렬·배지', () => {
  it('마감 옵션 계산', () => {
    expect(Date.parse(deadlineForOption('30m', NOW)) - NOW.getTime()).toBe(30 * 60 * 1000)
    expect(Date.parse(deadlineForOption('1h', NOW)) - NOW.getTime()).toBe(60 * 60 * 1000)
    expect(Date.parse(deadlineForOption('3h', NOW)) - NOW.getTime()).toBe(3 * 60 * 60 * 1000)
    const today = new Date(deadlineForOption('today', NOW))
    expect(today.getTime()).toBeGreaterThan(NOW.getTime())
  })

  it('내 지역 우선 정렬', () => {
    const posts = [
      helpPost({ id: 'far', region: '부산 해운대구', deadlineAt: '2026-12-19T12:30:00+09:00' }),
      helpPost({ id: 'near', region: '서울 마포구 연남동', deadlineAt: FUTURE }),
    ]
    expect(sortHelpPosts(posts, '서울 마포구 연남동').map((p) => p.id)).toEqual([
      'near',
      'far',
    ])
    const items = [
      marketPost({ id: 'far', region: '부산 해운대구' }),
      marketPost({ id: 'near', region: '서울 마포구 연남동' }),
    ]
    expect(sortMarketPosts(items, '서울 마포구 연남동')[0].id).toBe('near')
  })

  it('새 글 강조와 배지는 내 글·마감 글을 빼고 센다', () => {
    const help = [
      helpPost({ id: 'a' }),
      helpPost({ id: 'b', isMine: true }),
      helpPost({ id: 'c', deadlineAt: PAST }),
      helpPost({ id: 'd', status: 'matched' }),
    ]
    expect(openHelpBadgeCount(help, NOW)).toBe(1)
    expect(communityAlertItems(help, [marketPost({})])).toHaveLength(3)
  })
})

describe('커뮤니티 i18n', () => {
  it('cmu 키가 4개 언어로 있고 메뉴 라벨이 있다', () => {
    const keys = Object.keys(ko).filter((k) => k.startsWith('cmu'))
    expect(keys.length).toBeGreaterThan(150)
    for (const dict of [en, ja, zh]) {
      for (const key of keys) {
        expect(dict[key as keyof typeof ko].trim().length).toBeGreaterThan(0)
      }
    }
    expect(ko.opMenuCommunity).toBe('커뮤니티')
    expect(en.opMenuCommunity).not.toBe(ko.opMenuCommunity)
  })
})

describe('커뮤니티 마이그레이션 보안 규칙', () => {
  const sql = readFileSync(
    join(process.cwd(), 'supabase/migrations/20261219040000_community_board.sql'),
    'utf8',
  )

  it('anon 권한이 없고 주소·연락처 컬럼을 grant하지 않는다', () => {
    expect(sql).not.toMatch(/grant[^;]*to anon/)
    const grants = sql.match(/grant select \([^)]*\) on public\.community_\w+/gs) ?? []
    expect(grants.length).toBeGreaterThan(0)
    for (const grant of grants) {
      expect(grant).not.toContain('exact_address')
      expect(grant).not.toContain('contact_phone')
    }
  })

  it('글 JSON에 비공개 컬럼이 없고 연락처는 당사자 조건으로만 실린다', () => {
    const helpJson = sql.slice(
      sql.indexOf('function public.community_help_json'),
      sql.indexOf('function public.community_market_json'),
    )
    expect(helpJson).not.toContain('exact_address')
    expect(helpJson).not.toContain('contact_phone')
    expect(sql).toContain('community_contact_visible')
    expect(sql).toContain("interval '7 days'")
  })

  it('인증·정지·rate limit·중복 방지가 서버에 있다', () => {
    expect(sql).toContain('community_is_verified')
    expect(sql).toContain('is_operator_suspended')
    expect(sql).toContain('pg_advisory_xact_lock')
    expect(sql).toContain('community_help_app_unique_idx')
    expect(sql).toContain('community_reviews_help_unique_idx')
    expect(sql).toContain('내 글에는 지원할 수 없어요')
    expect(sql).toContain('마감이 지난 글이에요')
  })

  it('사진 버킷은 비공개이고 완료 사진은 당사자만 본다', () => {
    expect(sql).toContain("'community-photos'")
    expect(sql).toMatch(/'community-photos',\s*\n\s*'community-photos',\s*\n\s*false/)
    expect(sql).toContain('can_view_community_photo')
    expect(sql).toContain("ph.kind = 'completion'")
  })

  it('docs 분할본이 순서대로 있고 각 250줄 이하이며 마지막이 권한 단계다', () => {
    const parts = readdirSync(join(process.cwd(), 'docs'))
      .filter((name) => name.startsWith('migration-20261219040000-community-part'))
      .sort((a, b) => {
        const num = (name: string) => Number(name.match(/part(\d+)/)?.[1] ?? 0)
        return num(a) - num(b)
      })
    expect(parts.length).toBeGreaterThan(1)
    parts.forEach((name, index) => {
      const content = readFileSync(join(process.cwd(), 'docs', name), 'utf8')
      expect(content.split('\n').length, name).toBeLessThanOrEqual(251)
      expect(content).toContain(`분할 실행 ${index + 1}/${parts.length}`)
      expect(content).toContain('begin;')
      expect(content).toContain('commit;')
    })
    // 권한 부여는 마지막 두 조각에서만 일어난다(그 전까지 잠긴 상태).
    const tail = parts
      .slice(-2)
      .map((name) => readFileSync(join(process.cwd(), 'docs', name), 'utf8'))
      .join('\n')
    expect(tail).toContain('grant execute on function public.community_list_help')
    for (const name of parts.slice(0, -2)) {
      const content = readFileSync(join(process.cwd(), 'docs', name), 'utf8')
      expect(content, name).not.toContain('grant execute')
      expect(content, name).not.toContain('grant select')
    }
  })
})

describe('커뮤니티 화면 연결', () => {
  const app = readFileSync(join(process.cwd(), 'src/App.tsx'), 'utf8')
  const shell = readFileSync(
    join(process.cwd(), 'src/components/OperatorShell.tsx'),
    'utf8',
  )
  const community = readFileSync(
    join(process.cwd(), 'src/components/OperatorCommunity.tsx'),
    'utf8',
  )

  it('메뉴·배지·새 글 강조가 연결돼 있다', () => {
    expect(app).toContain("opMenu === 'community'")
    expect(app).toContain('communityAlertItems')
    expect(app).toContain('openHelpBadgeCount')
    expect(shell).toContain('dashMenuOpen')
    expect(shell).not.toContain('grid-cols-8')
    expect(shell).toContain("community: 'opMenuCommunity'")
  })

  it('직접 송금·연락처 공개·금지 품목 안내와 빈 상태가 있다', () => {
    expect(community).toContain("t('cmuDirectPayNotice')")
    expect(community).toContain("t('cmuPrivacyNotice')")
    expect(community).toContain("t('cmuProhibitedNotice')")
    expect(community).toContain("t('cmuEmptyHelp')")
    expect(community).toContain("t('cmuEmptyMarket')")
    expect(community).toContain('ListTruncatedNotice')
    expect(community).toContain('role="tablist"')
  })
})

describe('커뮤니티 자격(등록+기본정보)', () => {
  const full = {
    isActive: true,
    basics: {
      operatorName: '홍길동',
      addressArea: '서울 마포구',
      operatorPhone: '010-1234-5678',
    },
  }
  it('발행하지 않아도 등록+기본정보면 자격이 있다', async () => {
    const { communityEligibility } = await import('./community')
    expect(communityEligibility([full])).toEqual({
      eligible: true,
      reason: 'eligible',
      missing: [],
    })
  })
  it('숙소 없음·비활성·기본정보 누락을 구분한다', async () => {
    const { communityEligibility } = await import('./community')
    expect(communityEligibility([]).reason).toBe('noProperty')
    expect(communityEligibility([{ ...full, isActive: false }]).reason).toBe(
      'inactiveOnly',
    )
    const r = communityEligibility([
      { isActive: true, basics: { operatorName: '홍길동' } },
    ])
    expect(r.reason).toBe('basicsIncomplete')
    expect(r.missing).toEqual(['addressArea', 'operatorPhone'])
  })
  it('마이그레이션이 발행 조건을 요구하지 않는다', () => {
    const sql = readFileSync(
      join(
        process.cwd(),
        'supabase/migrations/20261219080000_community_eligibility.sql',
      ),
      'utf8',
    )
    const verifiedFn = sql.split('community_assert_verified')[0]
    expect(verifiedFn).not.toContain('published = true')
    expect(verifiedFn).toContain('operator_phone')
  })
})
