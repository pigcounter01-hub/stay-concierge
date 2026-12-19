import { beforeAll, describe, expect, it } from 'vitest'
import { detectLocale, loadLocale } from './i18nCore'
import { ko } from './locales/ko'
import en from './locales/en'
import ja from './locales/ja'
import zh from './locales/zh'

const MESSAGES = { ko, en, ja, zh }

// lib 함수들은 로드된 사전을 동기 조회하므로 테스트 전에 전부 로드한다.
beforeAll(async () => {
  await Promise.all([loadLocale('en'), loadLocale('ja'), loadLocale('zh')])
})
import { loadSampleGuide, SAMPLE_SLUG } from './demoGuide'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

describe('i18n 사전', () => {
  it('모든 언어가 같은 키를 갖고 빈 번역이 없다', () => {
    const koKeys = Object.keys(MESSAGES.ko).sort()
    for (const locale of ['en', 'ja', 'zh'] as const) {
      expect(Object.keys(MESSAGES[locale]).sort()).toEqual(koKeys)
      for (const value of Object.values(MESSAGES[locale])) {
        expect(value.trim().length).toBeGreaterThan(0)
      }
    }
  })

  it('운영자·샘플 키가 4개 언어로 있다', () => {
    for (const key of ['myProperties', 'hostSignIn', 'browseSample', 'sampleNotice', 'quickLinks'] as const) {
      for (const locale of ['ko', 'en', 'ja', 'zh'] as const) {
        expect(MESSAGES[locale][key]).toBeTruthy()
      }
    }
    expect(MESSAGES.en.myProperties).not.toBe(MESSAGES.ko.myProperties)
    expect(MESSAGES.ja.browseSample).not.toBe(MESSAGES.ko.browseSample)
  })

  it('언어 감지', () => {
    expect(detectLocale('ja', 'ko-KR')).toBe('ja')
    expect(detectLocale(null, 'zh-CN')).toBe('ko')
    expect(detectLocale(null, 'zh-CN', '/stay-concierge/g/room')).toBe('zh')
    expect(detectLocale(null, 'fr-FR', '/g/room')).toBe('en')
  })
})

describe('샘플 숙소', () => {
  it('실제 데이터와 구분되는 샘플 안내를 만든다', () => {
    const guide = loadSampleGuide()
    expect(guide.property.publicSlug).toBe(SAMPLE_SLUG)
    expect(guide.property.name).toContain('샘플')
    expect(guide.contents.length).toBeGreaterThanOrEqual(5)
    expect(guide.contents.every((c) => c.visibility === 'public' && c.reviewedAt)).toBe(true)
    expect(guide.wifi.ssid).toBeTruthy()
    expect(guide.localPlaces.length).toBeGreaterThan(0)
    expect(guide.serviceItems.length).toBeGreaterThan(0)
    // 도어 코드 같은 비공개 정보는 샘플에도 넣지 않는다
    expect(JSON.stringify(guide)).not.toContain('doorCode')
  })
})

describe('운영자 화면 번역', () => {
  const operatorFiles = [
    'OperatorRequests.tsx',
    'OperatorCheckout.tsx',
    'OperatorExtras.tsx',
    'OperatorSettings.tsx',
    'DeleteAccount.tsx',
    'MasterPanel.tsx',
    'MfaSettings.tsx',
  ]

  it('운영자·마스터·설정 화면이 로컬 사전 없이 중앙 사전을 쓴다', () => {
    for (const file of operatorFiles) {
      const source = readFileSync(join(process.cwd(), 'src/components', file), 'utf8')
      expect(source, file).not.toMatch(/const LABELS/)
      expect(source, file).not.toContain('labels.')
      expect(source, file).toContain('useI18n()')
      expect(source, file).toMatch(/t\('(opx|opr|opc|ops|mst|mfs|del)/)
    }
    // 접두사별 중앙 키가 4개 언어로 존재한다 (키 집합 일치는 위 테스트가 보장)
    for (const prefix of ['opx', 'opr', 'opc', 'ops', 'mst', 'mfs', 'del']) {
      const keys = Object.keys(MESSAGES.ko).filter((k) => k.startsWith(prefix))
      expect(keys.length, prefix).toBeGreaterThan(5)
    }
  })

  it('동적 키 조회와 파라미터 치환이 동작한다', async () => {
    const { messageText } = await import('./messageText')
    expect(messageText('en', 'oprStatusreceived')).toBeTruthy()
    expect(messageText('en', 'oprStatusreceived')).not.toBe(
      messageText('ko', 'oprStatusreceived'),
    )
    expect(messageText('ko', '없는키')).toBeUndefined()
    expect(messageText('ko', 'opxPlacesTitle', { count: 3, max: 20 })).toContain('3/20')
  })
})

describe('배치4 i18n', () => {
  it('파라미터 치환과 배치4 키가 4개 언어로 있다', async () => {
    expect(MESSAGES.ko.coverPhotoLimit).toContain('{max}')
    expect(MESSAGES.en.coverPhotoLimit).toContain('{max}')
    for (const key of [
      'wifiAccessInfo',
      'coverPhotoLegend',
      'publishGuide',
      'qrPrintSection',
      'guideEditTitle',
      'requestStatusLinkHint',
      'statusInProgress',
      'onbPropertyLabel',
    ] as const) {
      for (const locale of ['ko', 'en', 'ja', 'zh'] as const) {
        expect(MESSAGES[locale][key]).toBeTruthy()
      }
      expect(MESSAGES.en[key]).not.toBe(MESSAGES.ko[key])
      expect(MESSAGES.ja[key]).not.toBe(MESSAGES.ko[key])
      expect(MESSAGES.zh[key]).not.toBe(MESSAGES.ko[key])
    }
  })

  it('App·게스트 요청·QR 화면이 번역 키를 쓴다', () => {
    const app = readFileSync(join(process.cwd(), 'src/App.tsx'), 'utf8')
    for (const key of ['wifiAccessInfo', 'coverPhotoHint', 'publishGuide', 'guideEditTitle']) {
      expect(app).toContain(`t('${key}'`)
    }
    const guest = readFileSync(
      join(process.cwd(), 'src/components/GuestRequestPage.tsx'),
      'utf8',
    )
    expect(guest).toContain("t('requestStatusLinkHint')")
    expect(guest).toContain('friendlyErrorMessage(err, locale)')
    const qr = readFileSync(join(process.cwd(), 'src/components/QrCode.tsx'), 'utf8')
    expect(qr).toContain("t('pngDownload')")
  })

  it('검증 오류와 온보딩이 locale을 따른다', async () => {
    const { validateProperty } = await import('./properties')
    const { validateRequest, validatePhotos } = await import('./requests')
    const { validateGuidePhotoFile } = await import('./guidePhoto')
    const { validateVideoUrl } = await import('./media')
    const { onboardingSteps } = await import('./onboarding')
    expect(validateProperty({ name: '' }, 'en')).toContain('property name')
    expect(validateRequest({ type: '시설', body: '' }, 'ja')).toContain('リクエスト')
    expect(validatePhotos([{ type: 'image/gif', size: 1 }], 'zh')).toContain('JPEG')
    expect(
      validateGuidePhotoFile({ name: 'a.gif', type: 'image/gif', size: 1 }, 'original', 'en'),
    ).toContain('JPEG')
    expect(validateVideoUrl('http://example.com/a.mp4', 'en')).toContain('https')
    const steps = onboardingSteps(
      { propertyCount: 0, publicGuideCount: 0, published: false },
      'en',
    )
    expect(steps[0].label).toBe(MESSAGES.en.onbPropertyLabel)
  })
})

describe('배치5 i18n', () => {
  it('인증·퇴실·부가서비스·예약·MFA 키가 4개 언어로 있고 번역이 다르다', () => {
    for (const key of [
      'signupVerifyEmail',
      'agreeTerms',
      'setNewPassword',
      'checkoutDoneNotice',
      'feedbackAnonymousNotice',
      'servicePageTitle',
      'reservationBefore',
      'mfaTitle',
      'passwordShow',
      'envProd',
    ] as const) {
      for (const locale of ['ko', 'en', 'ja', 'zh'] as const) {
        expect(MESSAGES[locale][key]).toBeTruthy()
      }
      expect(MESSAGES.en[key]).not.toBe(MESSAGES.ko[key])
      expect(MESSAGES.ja[key]).not.toBe(MESSAGES.ko[key])
      expect(MESSAGES.zh[key]).not.toBe(MESSAGES.ko[key])
    }
  })

  it('대상 화면에 ko/en 분기 하드코딩이 남지 않았다', () => {
    for (const file of [
      'AuthPanel.tsx',
      'CheckoutPage.tsx',
      'GuestExtras.tsx',
      'ReservationPage.tsx',
      'MfaChallenge.tsx',
      'PasswordInput.tsx',
    ]) {
      const source = readFileSync(join(process.cwd(), 'src/components', file), 'utf8')
      expect(source, file).not.toContain("locale === 'ko' ?")
      expect(source, file).toContain("t('")
    }
  })

  it('검증·가격·기본 퇴실 항목 표시가 locale을 따르고 저장값은 유지된다', async () => {
    const { validateEmail, validateNewPassword, parseAuthHashError } = await import('./auth')
    const { validateCheckoutReport, validateFeedback, localizedCheckoutItem, reviewGuideForScore } =
      await import('./checkout')
    const { servicePriceLabel } = await import('./competitor')
    const { validateTotpCode } = await import('./mfa')
    expect(validateEmail('bad', 'en')).toContain('valid email')
    expect(validateNewPassword('stay-2026-home', 'other-2026-home', 'ja')).toContain('一致')
    expect(parseAuthHashError('#error_code=otp_expired', 'zh')).toContain('过期')
    expect(validateCheckoutReport({ checkedItems: [], note: '' }, 'en')).toContain('at least one')
    expect(
      validateFeedback({ overallScore: 5, cleanlinessScore: 9, comment: '' }, 'zh'),
    ).toContain('清洁')
    // 기본 항목만 표시 번역, 운영자가 고친 항목은 원문 유지
    expect(localizedCheckoutItem('창문을 닫았어요', 'en')).toBe('I closed the windows')
    expect(localizedCheckoutItem('창문을 닫았어요', 'ko')).toBe('창문을 닫았어요')
    expect(localizedCheckoutItem('베란다 문을 닫았어요', 'en')).toBe('베란다 문을 닫았어요')
    expect(reviewGuideForScore(1, 'ja').title).toBe(reviewGuideForScore(5, 'ja').title)
    expect(servicePriceLabel(0, 'en')).toBe('Free')
    expect(servicePriceLabel(15000, 'en')).toBe('₩15,000')
    expect(servicePriceLabel(-1, 'zh')).toBe('价格咨询')
    expect(validateTotpCode('12', 'en')).toContain('6 digits')
  })
})

describe('배치6 lib 오류 locale', () => {
  it('mfa·master·notifications 오류가 locale을 따른다', async () => {
    const { mfaErrorMessage } = await import('./mfa')
    const { validateReason, validateSubscription } = await import('./master')
    const { validateNotificationEmail, notificationErrorLabel } = await import(
      './notifications'
    )
    const { friendlyErrorMessage } = await import('./friendlyError')
    expect(mfaErrorMessage({ code: 'mfa_verification_failed' }, 'en')).toContain('does not match')
    expect(mfaErrorMessage({ code: 'mfa_challenge_expired' }, 'ja')).toContain('有効期限')
    expect(validateReason('', 'en')).toContain('at least 2')
    expect(validateSubscription({ status: 'FREE', propertyLimit: 1 }, 'zh')).toContain('订阅')
    expect(validateNotificationEmail('', 'ja')).toContain('メールアドレス')
    expect(notificationErrorLabel('email_not_configured: x', 'en')).toContain('not set up')
    // 번역된 MFA 문구는 friendlyErrorMessage를 거쳐도 그대로 나온다
    const mfaEn = mfaErrorMessage({ code: 'insufficient_aal' }, 'en')
    expect(friendlyErrorMessage(new Error(mfaEn), 'en')).toBe(mfaEn)
    // api.ts 한국어 오류는 종류별 문구로 바뀐다
    expect(
      friendlyErrorMessage(new Error('사진은 JPEG, PNG, WebP 파일만 올릴 수 있어요.'), 'en'),
    ).toContain('not supported')
  })
})
