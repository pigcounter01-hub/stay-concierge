import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  cleanPropertyBasics,
  DEFAULT_PROPERTY_BASICS,
  EMPTY_PROPERTY_BASICS,
  formatPhoneNumber,
  isValidPhoneNumber,
  publicPropertyBasics,
  validatePropertyBasics,
  type PropertyBasics,
} from './propertyBasics'

const valid: PropertyBasics = {
  ...DEFAULT_PROPERTY_BASICS,
  operatorName: '김운영',
  addressArea: '서울특별시 마포구 연남동',
  addressDetail: '연남로 12길 3',
  unitInfo: '3층 302호',
  operatorPhone: '01012345678',
}

describe('전화번호 정리', () => {
  it('하이픈 없는 휴대폰 번호에 하이픈을 넣는다', () => {
    expect(formatPhoneNumber('01012345678')).toBe('010-1234-5678')
    expect(formatPhoneNumber('010 1234 5678')).toBe('010-1234-5678')
  })
  it('+82 번호를 국내 형식으로 바꾼다', () => {
    expect(formatPhoneNumber('+82 10-1234-5678')).toBe('010-1234-5678')
  })
  it('서울 지역번호를 정리한다', () => {
    expect(formatPhoneNumber('0212345678')).toBe('02-1234-5678')
  })
})

describe('한국 전화번호 대역 검증', () => {
  it('휴대폰 대역과 자릿수를 확인한다', () => {
    expect(isValidPhoneNumber('010-1234-5678')).toBe(true)
    expect(isValidPhoneNumber('01012345678')).toBe(true)
    expect(isValidPhoneNumber('+82 10-1234-5678')).toBe(true)
    expect(isValidPhoneNumber('011-123-4567')).toBe(true)
    expect(isValidPhoneNumber('016-1234-5678')).toBe(true)
    expect(isValidPhoneNumber('0191234567')).toBe(true)
    // 010은 11자리만
    expect(isValidPhoneNumber('010-123-4567')).toBe(false)
    expect(isValidPhoneNumber('010-1234-56789')).toBe(false)
    // 없는 대역
    expect(isValidPhoneNumber('012-1234-5678')).toBe(false)
    expect(isValidPhoneNumber('013-1234-5678')).toBe(false)
    expect(isValidPhoneNumber('015-1234-5678')).toBe(false)
  })

  it('지역번호·인터넷전화·대표번호를 확인한다', () => {
    expect(isValidPhoneNumber('02-123-4567')).toBe(true)
    expect(isValidPhoneNumber('02-1234-5678')).toBe(true)
    expect(isValidPhoneNumber('02-1234-56789')).toBe(false)
    expect(isValidPhoneNumber('031-123-4567')).toBe(true)
    expect(isValidPhoneNumber('064-1234-5678')).toBe(true)
    expect(isValidPhoneNumber('070-1234-5678')).toBe(true)
    expect(isValidPhoneNumber('080-123-4567')).toBe(true)
    expect(isValidPhoneNumber('1588-1234')).toBe(true)
    expect(isValidPhoneNumber('1644-1234')).toBe(true)
    // 없는 지역 대역
    expect(isValidPhoneNumber('020-1234-5678')).toBe(false)
    expect(isValidPhoneNumber('030-1234-5678')).toBe(false)
    expect(isValidPhoneNumber('060-1234-5678')).toBe(false)
    expect(isValidPhoneNumber('090-1234-5678')).toBe(false)
  })

  it('해외 번호는 +국가번호 형태만 받는다', () => {
    expect(isValidPhoneNumber('+1 415 555 0132')).toBe(true)
    expect(isValidPhoneNumber('4155550132')).toBe(false)
    expect(isValidPhoneNumber('')).toBe(false)
    expect(isValidPhoneNumber('123')).toBe(false)
  })

  it('숙소 기본 정보 검증에도 대역 검증이 적용된다', () => {
    expect(
      validatePropertyBasics({ ...valid, operatorPhone: '012-1234-5678' }),
    ).not.toBeNull()
    expect(
      validatePropertyBasics({ ...valid, operatorPhone: '02-1234-5678' }),
    ).toBeNull()
  })
})

describe('기본 정보 검증', () => {
  it('필수 항목이 비면 막는다', () => {
    expect(validatePropertyBasics(EMPTY_PROPERTY_BASICS)).not.toBeNull()
    expect(validatePropertyBasics({ ...valid, operatorPhone: '' })).not.toBeNull()
    expect(validatePropertyBasics(valid)).toBeNull()
  })
  it('잘못된 전화·이메일·시간·인원을 막는다', () => {
    expect(validatePropertyBasics({ ...valid, operatorPhone: '123' })).not.toBeNull()
    expect(validatePropertyBasics({ ...valid, operatorEmail: 'nope' })).not.toBeNull()
    expect(validatePropertyBasics({ ...valid, checkInTime: '25:00' })).not.toBeNull()
    expect(validatePropertyBasics({ ...valid, maxGuests: 0 })).not.toBeNull()
    expect(validatePropertyBasics({ ...valid, maxGuests: 51 })).not.toBeNull()
  })
  it('선택 항목은 비워도 된다', () => {
    expect(
      validatePropertyBasics({
        ...valid,
        addressDetail: '',
        unitInfo: '',
        operatorEmail: '',
        checkInTime: '',
        checkOutTime: '',
        maxGuests: null,
      }),
    ).toBeNull()
  })
})

describe('공개 정책', () => {
  it('기본값에서는 주소·연락처가 공개되지 않는다', () => {
    const pub = publicPropertyBasics(valid)
    expect(pub.address).toBe('')
    expect(pub.operatorName).toBe('')
    expect(pub.operatorPhone).toBe('')
    expect(pub.checkInTime).toBe('15:00')
    expect(pub.maxGuests).toBe(2)
  })
  it('공개 선택 시에만 주소·연락처가 나가고 층/호수는 빠진다', () => {
    const pub = publicPropertyBasics({
      ...valid,
      operatorPhone: '010-1234-5678',
      showAddressPublic: true,
      showContactPublic: true,
    })
    expect(pub.address).toBe('서울특별시 마포구 연남동 연남로 12길 3')
    expect(pub.address).not.toContain('302호')
    expect(pub.operatorName).toBe('김운영')
    expect(pub.operatorPhone).toBe('010-1234-5678')
  })
  it('저장용 정리는 공백과 전화번호를 다듬는다', () => {
    const cleaned = cleanPropertyBasics({ ...valid, operatorName: ' 김운영 ' })
    expect(cleaned.operatorName).toBe('김운영')
    expect(cleaned.operatorPhone).toBe('010-1234-5678')
  })
})

describe('마이그레이션 반환 컬럼', () => {
  it('master_list_properties 반환 컬럼명이 중복되지 않는다', () => {
    const sql = readFileSync(
      new URL(
        '../../supabase/migrations/20261218020000_property_basics.sql',
        import.meta.url,
      ),
      'utf8',
    )
    const block = sql.match(/returns table \(([\s\S]*?)\)\nlanguage/)?.[1] ?? ''
    const columns = [...block.matchAll(/^\s{2}(\w+)\s/gm)].map((m) => m[1])
    expect(columns.length).toBeGreaterThan(0)
    expect(new Set(columns).size).toBe(columns.length)
    // 인증 이메일과 숙소 연락 이메일은 이름을 구분한다(42P13 방지).
    expect(columns).toContain('operator_email')
    expect(columns).toContain('contact_email')
    // 앞부분이 이미 적용됐어도 전체 재실행이 안전해야 한다.
    expect(sql).toContain('add column if not exists operator_email')
    expect(sql.trimStart()).toContain('begin;')
    expect(sql.trimEnd().endsWith('commit;')).toBe(true)
  })
})
