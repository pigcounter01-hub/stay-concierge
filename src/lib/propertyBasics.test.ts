import { describe, expect, it } from 'vitest'
import {
  cleanPropertyBasics,
  DEFAULT_PROPERTY_BASICS,
  EMPTY_PROPERTY_BASICS,
  formatPhoneNumber,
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
