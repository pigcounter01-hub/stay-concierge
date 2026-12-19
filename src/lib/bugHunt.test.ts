import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { guideCategoryLabel, placeCategoryLabel } from './categories'
import { validateCheckoutCancel, validateCheckoutReport } from './checkout'
import { getMessages } from './i18nCore'
import { mayBeTruncated } from './listLimit'
import { LoadTimeoutError, withLoadTimeout } from './loadTimeout'
import { masterMenuFromHistoryState, parseMasterMenu } from './masterMenu'
import { isReservationTooFar } from './reservation'

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf8')
}

const migration = read(
  '../../supabase/migrations/20261219030000_bug_hunt_fixes.sql',
)
const part1 = read('../../docs/migration-20261219030000-bug-hunt-part1.sql')
const part2 = read('../../docs/migration-20261219030000-bug-hunt-part2.sql')
const sw = read('../../public/sw.js')
const workflow = read('../../.github/workflows/deploy-pages.yml')
const indexHtml = read('../../index.html')
const publicGuide = read('../components/PublicGuidePage.tsx')
const guestExtras = read('../components/GuestExtras.tsx')
const guestRequest = read('../components/GuestRequestPage.tsx')

describe('버그 헌팅 회귀: 카테고리 번역', () => {
  it('안내·장소 카테고리를 표시 언어로 바꾼다', () => {
    const en = getMessages('en')
    const t = (key: keyof typeof en) => en[key]
    expect(guideCategoryLabel('와이파이', t)).toBe(en.catWifi)
    expect(guideCategoryLabel('퇴실', t)).toBe(en.catCheckoutGuide)
    expect(placeCategoryLabel('편의점', t)).toBe(
      en['opxPlaceCategories편의점'],
    )
    expect(placeCategoryLabel('지하철', t)).toBe(en['opxPlaceCategories지하철'])
    // 자유 입력 카테고리는 원문 유지
    expect(guideCategoryLabel('우리집 규칙', t)).toBe('우리집 규칙')
  })
})

describe('버그 헌팅 회귀: 게스트 로딩·목록·메뉴', () => {
  it('로딩 타임아웃이 지나면 거부한다', async () => {
    await expect(
      withLoadTimeout(new Promise(() => undefined), 5),
    ).rejects.toBeInstanceOf(LoadTimeoutError)
    await expect(withLoadTimeout(Promise.resolve(1), 1000)).resolves.toBe(1)
  })

  it('목록 상한만큼 받았을 때만 잘림 가능성을 알린다', () => {
    expect(mayBeTruncated(200)).toBe(true)
    expect(mayBeTruncated(199)).toBe(false)
    expect(mayBeTruncated(100, 100)).toBe(true)
  })

  it('관리자 메뉴를 저장값·히스토리에서 복원한다', () => {
    expect(parseMasterMenu('errors')).toBe('errors')
    expect(parseMasterMenu('nope')).toBe('summary')
    expect(parseMasterMenu(null)).toBe('summary')
    expect(masterMenuFromHistoryState({ masterMenu: 'audit' })).toBe('audit')
    expect(masterMenuFromHistoryState(null)).toBe('summary')
  })
})

describe('버그 헌팅 회귀: 퇴실·예약 검증', () => {
  it('등록되지 않은 퇴실 항목을 거부한다', () => {
    const allowed = ['창문을 닫았어요']
    expect(
      validateCheckoutReport(
        { checkedItems: ['창문을 닫았어요'], note: '', allowedItems: allowed },
        'en',
      ),
    ).toBeNull()
    expect(
      validateCheckoutReport(
        { checkedItems: ['임의 항목'], note: '', allowedItems: allowed },
        'en',
      ),
    ).toBe(getMessages('en').validateCheckoutItemNotAllowed)
  })

  it('취소 사유 검증 문구가 locale를 따른다', () => {
    expect(validateCheckoutCancel('', 'en')).toBe(
      getMessages('en').validateCancelReasonMin,
    )
    expect(validateCheckoutCancel('x'.repeat(501), 'ja')).toBe(
      getMessages('ja').validateCancelReasonMax,
    )
  })

  it('예약은 10년 뒤까지만 허용한다', () => {
    const now = new Date('2026-12-19T00:00:00Z')
    expect(isReservationTooFar('2036-12-18', '2036-12-19', now)).toBe(false)
    expect(isReservationTooFar('2036-12-20', '2036-12-21', now)).toBe(true)
    expect(isReservationTooFar('2027-01-01', '2037-01-02', now)).toBe(true)
  })
})

describe('버그 헌팅 회귀: 샘플·오프라인·배포 설정', () => {
  it('샘플 카드가 /g/sample/... 로 이탈하지 않는다', () => {
    expect(publicGuide).toContain('openSampleContent')
    expect(publicGuide).toContain("sample ? '#sample-guide'")
    expect(guestExtras).toContain('onSelectSample')
    expect(guestExtras).toContain('clearSearch')
  })

  it('없는 숙소 도움 요청 폼을 열지 않는다', () => {
    expect(guestRequest).toContain("propertyState === 'missing'")
    expect(guestRequest).toContain('fetchPublicGuide(slug)')
  })

  it('서비스 워커가 navigation을 앱 셸로 폴백한다', () => {
    expect(sw).toContain("event.request.mode === 'navigate'")
    expect(sw).toContain('SHELL_PATH')
    expect(sw).toContain('cache.match(SHELL_PATH)')
  })

  it('배포 빌드는 prod 환경이고 OG 이미지는 PNG다', () => {
    expect(workflow).toContain('VITE_APP_ENV: prod')
    expect(indexHtml).toContain('og-image.png')
    expect(indexHtml).not.toContain('og-image.svg')
  })
})

describe('버그 헌팅 회귀: 마이그레이션', () => {
  it('공개 정책 5개가 anon, authenticated를 모두 허용한다', () => {
    const matches = migration.match(/to anon, authenticated/g) ?? []
    expect(matches.length).toBeGreaterThanOrEqual(5)
    for (const name of [
      'properties_select_published_public',
      'content_items_select_public',
      'local_places_select_public',
      'service_items_select_public',
      'content_translations_select_public',
    ]) {
      expect(migration).toContain(`create policy ${name}`)
    }
  })

  it('error_logs 허용목록·IP 시간당 제한을 건다', () => {
    expect(migration).toContain('guard_error_log_insert')
    expect(migration).toContain("'window_error'")
    expect(migration).toContain("interval '1 hour'")
    expect(migration).toContain('new.ip_hash := public.request_ip_hash()')
  })

  it('숙소 한도·재검수·입력 검증·퇴실 항목·예약 상한 트리거가 있다', () => {
    for (const name of [
      'enforce_property_limit',
      'reset_review_on_content_change',
      'reset_review_on_translation_change',
      'validate_property_input',
      'validate_content_input',
      'validate_checkout_items',
      'validate_reservation_dates',
      'is_safe_http_url',
    ]) {
      expect(migration).toContain(name)
    }
    expect(migration).toContain('new.reviewed_at := null')
    expect(migration).toContain("interval '10 years'")
  })

  it('트랜잭션·멱등이고 docs 조각 2개로 나뉜다', () => {
    expect(migration.trimStart()).toContain('begin;')
    expect(migration.trimEnd().endsWith('commit;')).toBe(true)
    expect(part1).toContain('분할 실행 1/2')
    expect(part2).toContain('분할 실행 2/2')
    expect(part1).toContain('enforce_property_limit')
    expect(part2).toContain('validate_reservation_dates')
    expect(part1.trimEnd().endsWith('commit;')).toBe(true)
    expect(part2.trimEnd().endsWith('commit;')).toBe(true)
  })
})
