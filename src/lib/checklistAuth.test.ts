import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  isWeakPassword,
  loginWaitMs,
  nextLoginFailure,
  parseLoginFailureState,
  validateSignupPassword,
} from './auth'
import { markSectionSeen, mergeSeenStates } from './newAlerts'

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8')

describe('약한 비밀번호', () => {
  it('흔한·반복·연속·한 종류 비밀번호를 막는다', () => {
    for (const pw of ['password', '12345678', 'aaaaaaaa', 'abcdefgh', '87654321', 'onlyletters', '1234567890']) {
      expect(isWeakPassword(pw), pw).toBe(true)
      expect(validateSignupPassword(pw)).not.toBeNull()
    }
  })
  it('두 종류 이상 섞은 비밀번호는 통과한다', () => {
    expect(validateSignupPassword('stay-2026-home')).toBeNull()
    expect(validateSignupPassword('비밀번호2026!')).toBeNull()
  })
})

describe('로그인 실패 지연', () => {
  it('5회 실패부터 기다리고, 시간이 지나면 풀린다', () => {
    let state = null as ReturnType<typeof nextLoginFailure> | null
    const now = 1_000_000
    for (let i = 0; i < 4; i += 1) state = nextLoginFailure(state, now)
    expect(loginWaitMs(state, now)).toBe(0)
    state = nextLoginFailure(state, now)
    expect(loginWaitMs(state, now)).toBe(30_000)
    expect(loginWaitMs(state, now + 30_000)).toBe(0)
    state = nextLoginFailure(state, now + 30_000)
    expect(loginWaitMs(state, now + 30_000)).toBe(60_000)
  })
  it('한 시간 지난 기록은 새로 세고 깨진 값은 무시한다', () => {
    const old = { count: 9, lastAt: 0 }
    expect(nextLoginFailure(old, 2 * 60 * 60 * 1000).count).toBe(1)
    expect(parseLoginFailureState('not json')).toBeNull()
    expect(parseLoginFailureState('{"count":2,"lastAt":3}')).toEqual({ count: 2, lastAt: 3 })
  })
})

describe('읽은 알림 유지', () => {
  it('기준점은 뒤로 물러나지 않는다', () => {
    const seen = { requests: '2026-12-19T12:00:00.000Z' }
    const next = markSectionSeen(seen, 'requests', [], '2026-12-19T11:00:00.000Z')
    expect(next.requests).toBe(seen.requests)
  })
  it('다른 탭의 더 늦은 확인 기록과 합친다', () => {
    expect(
      mergeSeenStates(
        { requests: '2026-12-19T10:00:00.000Z', checkout: '2026-12-19T12:00:00.000Z' },
        { requests: '2026-12-19T11:00:00.000Z', checkout: '2026-12-19T09:00:00.000Z' },
      ),
    ).toEqual({
      requests: '2026-12-19T11:00:00.000Z',
      checkout: '2026-12-19T12:00:00.000Z',
    })
    expect(read('./newAlerts.ts')).toContain('mergeSeenStates(loadSeenState(scope), seen)')
  })
})

describe('체크리스트 화면 연결', () => {
  it('재시작 로그인 유지 설정을 명시한다', () => {
    const supabase = read('./supabase.ts')
    expect(supabase).toContain('persistSession: true')
    expect(supabase).toContain('autoRefreshToken: true')
  })
  it('만료 링크로 돌아오면 재발송 버튼을 바로 보여준다', () => {
    expect(read('../App.tsx')).toContain('initialShowResend={Boolean(authMessage)}')
    expect(read('../components/AuthPanel.tsx')).toContain('useState(initialShowResend)')
  })
  it('약관 미동의는 체크박스에 표시한다', () => {
    const auth = read('../components/AuthPanel.tsx')
    expect(auth).toContain('auth-consent-terms')
    expect(auth).toContain('aria-invalid')
    expect(auth).toContain('loginLockedWait')
  })
  it('알림 토스트 클릭 이동과 권한 거부 안내가 있다', () => {
    const toast = read('../components/NewAlertToast.tsx')
    expect(toast).toContain('onOpen(alert.section)')
    expect(toast).toContain('browserNotifyDenied')
    expect(toast).toContain('browserNotifyUnsupported')
  })
  it('다른 기기 세션 정책과 로그아웃 버튼이 있다', () => {
    const settings = read('../components/OperatorSettings.tsx')
    expect(settings).toContain('sessionPolicyBody')
    expect(settings).toContain("signOut({ scope: 'others' })")
  })
  it('온보딩 닫음은 계정별이고 숙소 전체 기준으로 센다', () => {
    const app = read('../App.tsx')
    expect(app).toContain('stay-concierge-onboarding-dismissed:${userId}')
    expect(app).toContain('mine.some((p) => p.published)')
  })
  it('부분 저장 실패 시 중복 없이 재시도하게 한다', () => {
    const app = read('../App.tsx')
    expect(app).toContain('propertySavedPartialRetry')
    expect(app).toContain('if (!translationNotice) resetForm()')
  })
})
