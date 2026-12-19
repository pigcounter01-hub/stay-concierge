import { describe, expect, it } from 'vitest'
import {
  clearDraft,
  detectSensitivePatterns,
  draftStorageKey,
  exportFileName,
  extractReissuedToken,
  isStaleReview,
  isValidReportThreshold,
  loadDraft,
  needsTermsReconsent,
  saveDraft,
  staleReviewAgeDays,
  suggestEmailCorrection,
  type DraftStorage,
} from './edgeCases'

// 실제 개인정보가 아닌 합성 패턴 문자열 (형태만 흉내 낸다).
const FAKE_RRN = `${['90', '01', '01'].join('')}-${'1'}${'2'.repeat(6)}`
const FAKE_RRN_NO_HYPHEN = FAKE_RRN.replace('-', '')
const FAKE_CARD = ['4111', '1111', '1111', '1111'].join('-')

describe('이메일 오타 제안', () => {
  it('흔한 도메인 오타를 고쳐 제안한다', () => {
    expect(suggestEmailCorrection('user@gamil.com')).toBe('user@gmail.com')
    expect(suggestEmailCorrection('user@gmal.com')).toBe('user@gmail.com')
    expect(suggestEmailCorrection('user@naver.con')).toBe('user@naver.com')
    expect(suggestEmailCorrection('user@daum.met')).toBe('user@daum.net')
    expect(suggestEmailCorrection('user@hanmail.ner')).toBe('user@hanmail.net')
    expect(suggestEmailCorrection('user@kakao.con')).toBe('user@kakao.com')
  })

  it('정상 도메인과 회사 도메인은 건드리지 않는다', () => {
    expect(suggestEmailCorrection('user@gmail.com')).toBeNull()
    expect(suggestEmailCorrection('user@naver.com')).toBeNull()
    expect(suggestEmailCorrection('user@my-company.co.kr')).toBeNull()
    expect(suggestEmailCorrection('user@example.org')).toBeNull()
  })

  it('이메일 형태가 아니면 제안하지 않는다', () => {
    expect(suggestEmailCorrection('')).toBeNull()
    expect(suggestEmailCorrection('user')).toBeNull()
    expect(suggestEmailCorrection('user@gmail')).toBeNull()
    expect(suggestEmailCorrection('@gamil.com')).toBeNull()
  })
})

describe('개인정보 패턴 감지', () => {
  const kinds = (text: string) =>
    detectSensitivePatterns(text).map((f) => f.kind)

  it('주민등록번호 형태를 잡는다', () => {
    expect(kinds(`주민번호는 ${FAKE_RRN} 입니다`)).toContain('residentId')
    expect(kinds(FAKE_RRN_NO_HYPHEN)).toContain('residentId')
    // 날짜 형태가 아니면 잡지 않는다
    const notDate = `${['99', '13', '40'].join('')}-${'1'}${'2'.repeat(6)}`
    expect(kinds(`주문번호 ${notDate}`)).not.toContain('residentId')
  })

  it('카드번호는 Luhn을 통과할 때만 잡는다', () => {
    expect(kinds(`카드 ${FAKE_CARD} 로 결제했어요`)).toContain('card')
    expect(kinds(FAKE_CARD.replaceAll('-', ''))).toContain('card')
    expect(kinds(`${FAKE_CARD.slice(0, -1)}2`)).not.toContain('card')
  })

  it('계좌번호 형태를 잡고 전화번호는 잡지 않는다', () => {
    expect(kinds('국민은행 110-123-456789 로 입금해 주세요')).toContain(
      'bankAccount',
    )
    expect(kinds('계좌번호 123456789012')).toContain('bankAccount')
    expect(kinds('연락처는 010-1234-5678 입니다')).not.toContain('bankAccount')
    expect(kinds('전화 02-1234-5678')).not.toContain('bankAccount')
  })

  it('도어락 코드와 비밀번호 문구를 잡는다', () => {
    expect(kinds('도어락 비밀번호는 1234# 입니다')).toContain('doorCode')
    expect(kinds('현관 코드 5678*')).toContain('doorCode')
    expect(kinds('와이파이 비밀번호: abc12345')).toContain('password')
    expect(kinds('비밀번호는 hunter2 입니다')).toContain('password')
    expect(kinds('password is abc123')).toContain('password')
  })

  it('일반 요청 글은 경고하지 않는다', () => {
    expect(kinds('수건이 부족해요. 2장 더 주세요.')).toEqual([])
    expect(kinds('비밀번호를 알려주세요')).toEqual([])
    expect(kinds('')).toEqual([])
  })

  it('실제 값은 반환하지 않는다', () => {
    const findings = detectSensitivePatterns(`주민번호 ${FAKE_RRN}`)
    expect(JSON.stringify(findings)).not.toContain(FAKE_RRN.slice(0, 6))
  })
})

function memoryStorage(): DraftStorage & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  }
}

describe('초안 저장/복원', () => {
  it('저장한 초안을 그대로 복원한다', () => {
    const storage = memoryStorage()
    saveDraft('guest:room', { type: '시설', body: '물이 새요' }, { storage, now: 1000 })
    expect(loadDraft('guest:room', { storage, now: 2000 })).toEqual({
      type: '시설',
      body: '물이 새요',
    })
    expect(storage.map.has(draftStorageKey('guest:room'))).toBe(true)
  })

  it('만료된 초안은 지우고 null을 돌려준다', () => {
    const storage = memoryStorage()
    saveDraft('k', '값', { storage, now: 1000, ttlMs: 5000 })
    expect(loadDraft('k', { storage, now: 5999 })).toBe('값')
    expect(loadDraft('k', { storage, now: 6000 })).toBeNull()
    expect(storage.map.size).toBe(0)
  })

  it('손상된 값은 지우고 null을 돌려준다', () => {
    const storage = memoryStorage()
    storage.setItem(draftStorageKey('k'), '{깨진 json')
    expect(loadDraft('k', { storage })).toBeNull()
    expect(storage.map.size).toBe(0)
  })

  it('clearDraft로 지운다', () => {
    const storage = memoryStorage()
    saveDraft('k', 1, { storage })
    clearDraft('k', { storage })
    expect(loadDraft('k', { storage })).toBeNull()
  })

  it('저장소가 막혀 있어도 예외를 던지지 않는다', () => {
    const broken: DraftStorage = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }
    expect(() => saveDraft('k', 1, { storage: broken })).not.toThrow()
    expect(loadDraft('k', { storage: broken })).toBeNull()
    expect(() => clearDraft('k', { storage: broken })).not.toThrow()
  })
})

describe('검수 방치 판정', () => {
  const now = Date.parse('2026-12-19T12:00:00Z')

  it('미검수 3일 이상이면 방치로 본다', () => {
    expect(
      isStaleReview({ reviewedAt: null, updatedAt: '2026-12-16T12:00:00Z' }, now),
    ).toBe(true)
    expect(
      isStaleReview({ reviewedAt: null, updatedAt: '2026-12-17T12:00:00Z' }, now),
    ).toBe(false)
    expect(
      staleReviewAgeDays(
        { reviewedAt: null, createdAt: '2026-12-10T12:00:00Z' },
        now,
      ),
    ).toBe(9)
  })

  it('검수 완료·날짜 없음·미래 날짜는 방치가 아니다', () => {
    expect(
      isStaleReview(
        { reviewedAt: '2026-12-18T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' },
        now,
      ),
    ).toBe(false)
    expect(isStaleReview({ reviewedAt: null }, now)).toBe(false)
    expect(
      isStaleReview({ reviewedAt: null, updatedAt: '2027-01-01T00:00:00Z' }, now),
    ).toBe(false)
  })

  it('updatedAt이 createdAt보다 우선한다', () => {
    expect(
      staleReviewAgeDays(
        {
          reviewedAt: null,
          createdAt: '2026-12-01T12:00:00Z',
          updatedAt: '2026-12-18T12:00:00Z',
        },
        now,
      ),
    ).toBe(1)
  })
})

describe('약관 재동의·신고 임계값·RPC 응답', () => {
  it('버전이 다르거나 없으면 재동의가 필요하다', () => {
    expect(needsTermsReconsent('2026-12-17-draft-1', '2026-12-17-draft-1')).toBe(false)
    expect(needsTermsReconsent('old', '2026-12-17-draft-1')).toBe(true)
    expect(needsTermsReconsent(null, '2026-12-17-draft-1')).toBe(true)
    expect(needsTermsReconsent(undefined, '2026-12-17-draft-1')).toBe(true)
  })

  it('신고 임계값은 1~100 정수만 허용한다', () => {
    expect(isValidReportThreshold(1)).toBe(true)
    expect(isValidReportThreshold(100)).toBe(true)
    expect(isValidReportThreshold(0)).toBe(false)
    expect(isValidReportThreshold(101)).toBe(false)
    expect(isValidReportThreshold(2.5)).toBe(false)
    expect(isValidReportThreshold(Number.NaN)).toBe(false)
  })

  it('재발급 토큰 응답 형태를 모두 해석한다', () => {
    expect(extractReissuedToken('abc')).toBe('abc')
    expect(extractReissuedToken({ token: 'abc' })).toBe('abc')
    expect(extractReissuedToken({ new_token: 'abc' })).toBe('abc')
    expect(extractReissuedToken([{ token: 'abc' }])).toBe('abc')
    expect(extractReissuedToken(null)).toBeNull()
    expect(extractReissuedToken({})).toBeNull()
    expect(extractReissuedToken('')).toBeNull()
  })

  it('내보내기 파일명에 날짜가 들어간다', () => {
    expect(exportFileName(new Date(2026, 11, 19))).toBe(
      'stay-concierge-my-data-2026-12-19.json',
    )
  })
})
