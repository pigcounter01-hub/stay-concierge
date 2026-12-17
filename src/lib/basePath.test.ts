import { describe, expect, it } from 'vitest'
import { appRootUrl, appUrl, normalizeBasePath, stripBasePath } from './basePath'
import { guideContentUrl, guideUrl, parseRoute } from './publicGuide'
import { requestFormUrl, requestStatusUrl } from './requests'
import { checkoutUrl, feedbackUrl } from './checkout'

const PAGES_BASE = '/stay-concierge/'

describe('base 경로 정규화', () => {
  it('빈 값과 루트는 / 로 만든다', () => {
    expect(normalizeBasePath(undefined)).toBe('/')
    expect(normalizeBasePath('')).toBe('/')
    expect(normalizeBasePath('/')).toBe('/')
  })

  it('앞뒤 슬래시를 보장한다', () => {
    expect(normalizeBasePath('stay-concierge')).toBe(PAGES_BASE)
    expect(normalizeBasePath('/stay-concierge')).toBe(PAGES_BASE)
    expect(normalizeBasePath(PAGES_BASE)).toBe(PAGES_BASE)
  })
})

describe('base 경로 제거와 라우트 해석', () => {
  it('GitHub Pages 경로에서 앱 경로만 남긴다', () => {
    expect(stripBasePath('/stay-concierge/', PAGES_BASE)).toBe('/')
    expect(stripBasePath('/stay-concierge', PAGES_BASE)).toBe('/')
    expect(stripBasePath('/stay-concierge/g/room', PAGES_BASE)).toBe('/g/room')
    expect(stripBasePath('/g/room', '/')).toBe('/g/room')
  })

  it('base가 있어도 공개 라우트를 해석한다', () => {
    expect(parseRoute('/stay-concierge/g/room', PAGES_BASE)).toEqual({
      kind: 'guide',
      slug: 'room',
    })
    expect(parseRoute('/stay-concierge/g/room/checkout', PAGES_BASE)).toEqual({
      kind: 'checkout',
      slug: 'room',
    })
    expect(parseRoute('/stay-concierge/', PAGES_BASE)).toEqual({ kind: 'operator' })
  })
})

describe('base 경로 URL 생성', () => {
  it('QR·공유 URL에 base를 포함한다', () => {
    const origin = 'https://pigcounter01-hub.github.io'
    expect(appUrl(origin, '/g/room', PAGES_BASE)).toBe(`${origin}/stay-concierge/g/room`)
    expect(appRootUrl(origin, PAGES_BASE)).toBe(`${origin}/stay-concierge/`)
    expect(guideUrl(origin, 'room', PAGES_BASE)).toBe(`${origin}/stay-concierge/g/room`)
    expect(guideContentUrl(origin, 'room', 'c1', PAGES_BASE)).toBe(
      `${origin}/stay-concierge/g/room/c/c1`,
    )
    expect(checkoutUrl(origin, 'room', PAGES_BASE)).toBe(
      `${origin}/stay-concierge/g/room/checkout`,
    )
    expect(feedbackUrl(origin, 'room', PAGES_BASE)).toBe(
      `${origin}/stay-concierge/g/room/feedback`,
    )
    expect(requestFormUrl(origin, 'room', undefined, PAGES_BASE)).toBe(
      `${origin}/stay-concierge/g/room/request`,
    )
    expect(requestStatusUrl(origin, 'room', 'a'.repeat(64), PAGES_BASE)).toBe(
      `${origin}/stay-concierge/g/room/my-request#${'a'.repeat(64)}`,
    )
  })

  it('루트 배포에서는 기존 URL과 같다', () => {
    expect(guideUrl('https://example.com', 'room', '/')).toBe('https://example.com/g/room')
    expect(appRootUrl('https://example.com', '/')).toBe('https://example.com/')
  })
})
