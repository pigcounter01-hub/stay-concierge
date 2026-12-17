import { describe, expect, it } from 'vitest'
import { MESSAGES, detectLocale } from './i18n'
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
    expect(detectLocale(null, 'zh-CN')).toBe('zh')
    expect(detectLocale(null, 'fr-FR')).toBe('en')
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

  it('운영자·마스터·설정 화면이 4개 언어 라벨을 갖는다', () => {
    for (const file of operatorFiles) {
      const source = readFileSync(join(process.cwd(), 'src/components', file), 'utf8')
      expect(source, file).toMatch(/Record<\s*Locale/)
      for (const locale of ['ko:', 'en:', 'ja:', 'zh:']) {
        expect(source, `${file} ${locale}`).toContain(locale)
      }
      expect(source, file).toContain('useI18n()')
    }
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
