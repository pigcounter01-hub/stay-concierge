import { describe, expect, it } from 'vitest'
import { resolveAppEnv } from './env'
import { detectLocale } from './i18nCore'
import { ko } from './locales/ko'
import en from './locales/en'

const MESSAGES = { ko, en }
import { formatDateTime } from './format'
import { validateSpamRules, countLinks } from './spam'
import { checkAndMarkCooldown } from './rateLimit'
import { validateVideoUrl, contentMedia } from './media'
import { scaledDimensions } from './image'
import { sanitizeErrorText, sanitizePath } from './errors'
import { isFeatureEnabled } from './features'

describe('환경 구분', () => {
  it('prod만 운영으로 본다', () => {
    expect(resolveAppEnv(true, 'prod')).toBe('prod')
    expect(resolveAppEnv(true, undefined)).toBe('dev')
    expect(resolveAppEnv(false, 'prod')).toBe('demo')
  })
})

describe('i18n', () => {
  it('저장값이 우선하고 없으면 브라우저 언어를 따른다', () => {
    expect(detectLocale('en', 'ko-KR')).toBe('en')
    expect(detectLocale(null, 'ko-KR')).toBe('ko')
    expect(detectLocale(null, 'en-US')).toBe('ko')
    expect(detectLocale(null, 'en-US', '/g/room')).toBe('en')
    expect(detectLocale(null, undefined)).toBe('ko')
  })
  it('한국어와 영어 키가 같다', () => {
    expect(Object.keys(MESSAGES.en).sort()).toEqual(Object.keys(MESSAGES.ko).sort())
  })
})

describe('날짜 형식', () => {
  it('로케일과 시간대를 반영한다', () => {
    const value = '2026-12-17T00:00:00Z'
    expect(formatDateTime(value, 'ko', 'Asia/Seoul')).toContain('2026')
    expect(formatDateTime(value, 'en', 'UTC')).toContain('2026')
    expect(formatDateTime('invalid')).toBe('')
  })
})

describe('스팸 규칙', () => {
  it('링크 3개와 금칙 패턴을 막는다', () => {
    expect(countLinks('a https://x.com b www.y.com')).toBe(2)
    expect(validateSpamRules('https://a.com https://b.com https://c.com')).not.toBeNull()
    expect(validateSpamRules('카지노 광고입니다')).not.toBeNull()
    expect(validateSpamRules('세탁기가 안 돌아가요')).toBeNull()
  })
})

describe('클라이언트 쿨다운', () => {
  it('쿨다운 안에서는 남은 시간을 돌려준다', () => {
    expect(checkAndMarkCooldown('test-key', 1000, 0)).toBe(0)
    expect(checkAndMarkCooldown('test-key', 1000, 400)).toBe(600)
    expect(checkAndMarkCooldown('test-key', 1000, 1500)).toBe(0)
  })
})

describe('동영상 URL', () => {
  it('https MP4/WebM/MOV만 허용한다', () => {
    expect(validateVideoUrl('')).toBeNull()
    expect(validateVideoUrl('https://cdn.example.com/a.mp4')).toBeNull()
    expect(validateVideoUrl('http://cdn.example.com/a.mp4')).not.toBeNull()
    expect(validateVideoUrl('https://example.com/watch?v=1')).not.toBeNull()
  })
  it('미디어 목록을 타입과 함께 만든다', () => {
    expect(contentMedia({ imageUrl: 'i', videoUrl: 'v' })).toEqual([
      { type: 'image', url: 'i' },
      { type: 'video', url: 'v' },
    ])
  })
})

describe('이미지 축소', () => {
  it('긴 변을 1920 이하로 줄인다', () => {
    expect(scaledDimensions(4000, 2000)).toEqual({ width: 1920, height: 960 })
    expect(scaledDimensions(800, 600)).toEqual({ width: 800, height: 600 })
  })
})

describe('오류 정제', () => {
  it('이메일과 토큰을 가린다', () => {
    expect(sanitizeErrorText('fail user@example.com token=abc123')).not.toContain(
      'user@example.com',
    )
    expect(sanitizeErrorText('token=abc123')).toContain('[redacted]')
  })
  it('경로에서 slug를 가린다', () => {
    expect(sanitizePath('/g/my-house/request')).toBe('/g/:slug/request')
  })
})

describe('기능 플래그', () => {
  it('환경변수가 기본값을 덮는다', () => {
    expect(isFeatureEnabled('videoGuide', {})).toBe(true)
    expect(isFeatureEnabled('videoGuide', { VITE_FEATURE_VIDEO_GUIDE: 'off' })).toBe(false)
    expect(isFeatureEnabled('pwaInstall', { VITE_FEATURE_PWA_INSTALL: 'on' })).toBe(true)
  })
})
