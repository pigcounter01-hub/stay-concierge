import type { Locale } from './i18nCore'

/**
 * 숙소 기본 정보. 근거는 docs/property-basics-research.md.
 * 주소·연락처는 기본 비공개이며, 운영자가 공개를 켠 경우에만
 * 게스트 안내에 나간다. 층/호수는 공개 여부와 무관하게 비공개다.
 */
export interface PropertyBasics {
  operatorName: string
  /** 시/도·시/군/구·동 수준 주소 */
  addressArea: string
  /** 도로명·건물명 등 상세 주소 */
  addressDetail: string
  /** 층/호수. 공개 안내에 절대 나가지 않는다. */
  unitInfo: string
  operatorPhone: string
  operatorEmail: string
  /** HH:MM */
  checkInTime: string
  /** HH:MM */
  checkOutTime: string
  maxGuests: number | null
  showAddressPublic: boolean
  showContactPublic: boolean
}

export const EMPTY_PROPERTY_BASICS: PropertyBasics = {
  operatorName: '',
  addressArea: '',
  addressDetail: '',
  unitInfo: '',
  operatorPhone: '',
  operatorEmail: '',
  checkInTime: '',
  checkOutTime: '',
  maxGuests: null,
  showAddressPublic: false,
  showContactPublic: false,
}

/** 새 숙소 등록 폼 기본값 (체크인 15시·퇴실 11시·2명) */
export const DEFAULT_PROPERTY_BASICS: PropertyBasics = {
  ...EMPTY_PROPERTY_BASICS,
  checkInTime: '15:00',
  checkOutTime: '11:00',
  maxGuests: 2,
}

export function normalizePropertyBasics(
  input: Partial<PropertyBasics> | null | undefined,
): PropertyBasics {
  if (!input) return { ...EMPTY_PROPERTY_BASICS }
  return {
    operatorName: input.operatorName ?? '',
    addressArea: input.addressArea ?? '',
    addressDetail: input.addressDetail ?? '',
    unitInfo: input.unitInfo ?? '',
    operatorPhone: input.operatorPhone ?? '',
    operatorEmail: input.operatorEmail ?? '',
    checkInTime: input.checkInTime ?? '',
    checkOutTime: input.checkOutTime ?? '',
    maxGuests:
      typeof input.maxGuests === 'number' && Number.isFinite(input.maxGuests)
        ? input.maxGuests
        : null,
    showAddressPublic: Boolean(input.showAddressPublic),
    showContactPublic: Boolean(input.showContactPublic),
  }
}

/** 전화번호 하이픈 자동 정리. 한국 번호와 +국가번호를 모두 받는다. */
export function formatPhoneNumber(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const international = trimmed.startsWith('+')
  let digits = trimmed.replace(/\D/g, '')
  if (international && digits.startsWith('82')) {
    // +82 10-1234-5678 → 010-1234-5678
    digits = `0${digits.slice(2)}`
  } else if (international) {
    return `+${digits}`
  }
  if (digits.startsWith('02')) {
    if (digits.length <= 2) return digits
    if (digits.length <= 5) return `${digits.slice(0, 2)}-${digits.slice(2)}`
    if (digits.length <= 9) return `${digits.slice(0, 2)}-${digits.slice(2, -4)}-${digits.slice(-4)}`
    // 자릿수가 넘치면 잘라내지 않는다. 검증에서 걸러지게 그대로 둔다.
    return `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6)}`
  }
  if (digits.length <= 3) return digits
  if (digits.length <= 7) return `${digits.slice(0, 3)}-${digits.slice(3)}`
  if (digits.length <= 10) return `${digits.slice(0, 3)}-${digits.slice(3, -4)}-${digits.slice(-4)}`
  return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`
}

/**
 * 한국 전화번호 대역 검증.
 * - 휴대폰: 010은 11자리, 011·016·017·018·019는 10~11자리
 * - 서울 02: 9~10자리, 그 외 지역번호: 10~11자리
 * - 인터넷전화 070, 평생번호 050: 11자리 (050은 12자리도 허용)
 * - 수신자부담 080: 10~11자리, 대표번호 15xx·16xx·18xx: 8자리
 * 없는 대역(012·013·014·015·020·030·040·060·090 등)과
 * 대역에 맞지 않는 자릿수는 막는다. +국가번호(한국 외)는 E.164 범위만 본다.
 */
const AREA_CODES = new Set([
  '031', '032', '033', '041', '042', '043', '044',
  '051', '052', '053', '054', '055', '061', '062', '063', '064',
])

export function isValidPhoneNumber(raw: string): boolean {
  const formatted = formatPhoneNumber(raw)
  if (!formatted) return false
  if (formatted.startsWith('+')) return /^\+\d{7,15}$/.test(formatted)
  const digits = formatted.replace(/\D/g, '')
  if (/^1[568]\d{6}$/.test(digits)) return true // 대표번호 15xx·16xx·18xx
  if (!digits.startsWith('0')) return false
  const prefix3 = digits.slice(0, 3)
  if (prefix3 === '010') return digits.length === 11
  if (['011', '016', '017', '018', '019'].includes(prefix3)) {
    return digits.length === 10 || digits.length === 11
  }
  if (digits.startsWith('02')) return digits.length === 9 || digits.length === 10
  if (AREA_CODES.has(prefix3)) return digits.length === 10 || digits.length === 11
  if (prefix3 === '070') return digits.length === 11
  if (prefix3 === '050') return digits.length === 11 || digits.length === 12
  if (prefix3 === '080') return digits.length === 10 || digits.length === 11
  return false
}

export function isValidEmail(raw: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw.trim())
}

export function isValidTime(raw: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.trim())
}

const MESSAGES: Record<
  Locale,
  {
    operatorNameRequired: string
    operatorNameTooLong: string
    addressAreaRequired: string
    addressTooLong: string
    unitTooLong: string
    phoneRequired: string
    phoneInvalid: string
    emailInvalid: string
    timeInvalid: string
    maxGuestsInvalid: string
    publicAddressEmpty: string
    publicContactEmpty: string
  }
> = {
  ko: {
    operatorNameRequired: '운영자 이름을 입력해 주세요.',
    operatorNameTooLong: '운영자 이름은 40자 이내로 입력해 주세요.',
    addressAreaRequired: '숙소 주소(시/구/동)를 입력해 주세요.',
    addressTooLong: '주소는 120자 이내로 입력해 주세요.',
    unitTooLong: '층/호수는 40자 이내로 입력해 주세요.',
    phoneRequired: '운영자 핸드폰번호를 입력해 주세요.',
    phoneInvalid: '핸드폰번호 형식이 올바르지 않아요. 예: 010-1234-5678',
    emailInvalid: '이메일 형식이 올바르지 않아요.',
    timeInvalid: '시간은 15:00 같은 형식으로 입력해 주세요.',
    maxGuestsInvalid: '최대 인원은 1~50명 사이로 입력해 주세요.',
    publicAddressEmpty: '주소를 공개하려면 주소 지역을 먼저 입력해 주세요.',
    publicContactEmpty: '연락처를 공개하려면 핸드폰번호나 이메일을 먼저 입력해 주세요.',
  },
  en: {
    operatorNameRequired: 'Please enter the operator name.',
    operatorNameTooLong: 'Operator name must be 40 characters or fewer.',
    addressAreaRequired: 'Please enter the property area (city/district).',
    addressTooLong: 'Address must be 120 characters or fewer.',
    unitTooLong: 'Floor/unit must be 40 characters or fewer.',
    phoneRequired: 'Please enter the operator mobile number.',
    phoneInvalid: 'Mobile number format looks wrong. Example: 010-1234-5678',
    emailInvalid: 'Email format looks wrong.',
    timeInvalid: 'Enter time like 15:00.',
    maxGuestsInvalid: 'Max guests must be between 1 and 50.',
    publicAddressEmpty: 'Enter the area before showing the address publicly.',
    publicContactEmpty: 'Enter a phone or email before showing contact publicly.',
  },
  ja: {
    operatorNameRequired: '運営者名を入力してください。',
    operatorNameTooLong: '運営者名は40文字以内で入力してください。',
    addressAreaRequired: '宿の住所（市/区/町）を入力してください。',
    addressTooLong: '住所は120文字以内で入力してください。',
    unitTooLong: '階/部屋番号は40文字以内で入力してください。',
    phoneRequired: '運営者の携帯番号を入力してください。',
    phoneInvalid: '携帯番号の形式が正しくありません。例：010-1234-5678',
    emailInvalid: 'メール形式が正しくありません。',
    timeInvalid: '時間は15:00のように入力してください。',
    maxGuestsInvalid: '最大人数は1〜50名で入力してください。',
    publicAddressEmpty: '住所を公開するには先に地域を入力してください。',
    publicContactEmpty: '連絡先を公開するには先に電話番号かメールを入力してください。',
  },
  zh: {
    operatorNameRequired: '请输入运营者姓名。',
    operatorNameTooLong: '运营者姓名请控制在40个字符以内。',
    addressAreaRequired: '请输入房源地址（市/区/洞）。',
    addressTooLong: '地址请控制在120个字符以内。',
    unitTooLong: '楼层/房号请控制在40个字符以内。',
    phoneRequired: '请输入运营者手机号。',
    phoneInvalid: '手机号格式不正确。例如：010-1234-5678',
    emailInvalid: '邮箱格式不正确。',
    timeInvalid: '时间请按15:00格式输入。',
    maxGuestsInvalid: '最多入住人数请在1~50人之间。',
    publicAddressEmpty: '公开地址前请先填写区域。',
    publicContactEmpty: '公开联系方式前请先填写电话或邮箱。',
  },
}

/** 저장 전 검증. 필수: 운영자 이름·주소 지역·핸드폰. 나머지는 선택. */
export function validatePropertyBasics(
  input: PropertyBasics,
  locale: Locale = 'ko',
): string | null {
  const m = MESSAGES[locale]
  if (!input.operatorName.trim()) return m.operatorNameRequired
  if (input.operatorName.trim().length > 40) return m.operatorNameTooLong
  if (!input.addressArea.trim()) return m.addressAreaRequired
  if (input.addressArea.trim().length > 120 || input.addressDetail.trim().length > 120) {
    return m.addressTooLong
  }
  if (input.unitInfo.trim().length > 40) return m.unitTooLong
  if (!input.operatorPhone.trim()) return m.phoneRequired
  if (!isValidPhoneNumber(input.operatorPhone)) return m.phoneInvalid
  if (input.operatorEmail.trim() && !isValidEmail(input.operatorEmail)) return m.emailInvalid
  if (input.checkInTime.trim() && !isValidTime(input.checkInTime)) return m.timeInvalid
  if (input.checkOutTime.trim() && !isValidTime(input.checkOutTime)) return m.timeInvalid
  if (
    input.maxGuests !== null &&
    (!Number.isInteger(input.maxGuests) || input.maxGuests < 1 || input.maxGuests > 50)
  ) {
    return m.maxGuestsInvalid
  }
  if (input.showAddressPublic && !input.addressArea.trim()) return m.publicAddressEmpty
  if (
    input.showContactPublic &&
    !input.operatorPhone.trim() &&
    !input.operatorEmail.trim()
  ) {
    return m.publicContactEmpty
  }
  return null
}

/** 저장용으로 다듬은 값 (공백 정리·전화번호 하이픈). */
export function cleanPropertyBasics(input: PropertyBasics): PropertyBasics {
  return {
    operatorName: input.operatorName.trim(),
    addressArea: input.addressArea.trim(),
    addressDetail: input.addressDetail.trim(),
    unitInfo: input.unitInfo.trim(),
    operatorPhone: formatPhoneNumber(input.operatorPhone),
    operatorEmail: input.operatorEmail.trim(),
    checkInTime: input.checkInTime.trim(),
    checkOutTime: input.checkOutTime.trim(),
    maxGuests: input.maxGuests,
    showAddressPublic: input.showAddressPublic,
    showContactPublic: input.showContactPublic,
  }
}

/** 게스트 공개 안내에 나가는 기본 정보. 비공개 값은 빈 문자열로 가린다. */
export interface PublicPropertyBasics {
  operatorName: string
  address: string
  operatorPhone: string
  operatorEmail: string
  checkInTime: string
  checkOutTime: string
  maxGuests: number | null
}

export const EMPTY_PUBLIC_BASICS: PublicPropertyBasics = {
  operatorName: '',
  address: '',
  operatorPhone: '',
  operatorEmail: '',
  checkInTime: '',
  checkOutTime: '',
  maxGuests: null,
}

export function publicPropertyBasics(input: PropertyBasics): PublicPropertyBasics {
  const basics = normalizePropertyBasics(input)
  return {
    operatorName: basics.showContactPublic ? basics.operatorName : '',
    address: basics.showAddressPublic
      ? [basics.addressArea, basics.addressDetail].filter(Boolean).join(' ')
      : '',
    operatorPhone: basics.showContactPublic ? basics.operatorPhone : '',
    operatorEmail: basics.showContactPublic ? basics.operatorEmail : '',
    checkInTime: basics.checkInTime,
    checkOutTime: basics.checkOutTime,
    maxGuests: basics.maxGuests,
  }
}

export function hasPublicBasics(basics: PublicPropertyBasics): boolean {
  return Boolean(
    basics.operatorName ||
      basics.address ||
      basics.operatorPhone ||
      basics.operatorEmail ||
      basics.checkInTime ||
      basics.checkOutTime ||
      basics.maxGuests,
  )
}
