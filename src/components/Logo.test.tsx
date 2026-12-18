import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import Logo, { BRAND_COLORS, LOGO_SYMBOL_PATH, LogoSymbol } from './Logo'

describe('CI 로고', () => {
  it('브랜드 컬러가 CI 값과 같다', () => {
    expect(BRAND_COLORS).toEqual({
      black: '#000000',
      gray: '#4A4A4A',
      background: '#F2F2F2',
    })
  })

  it('심볼 패스에 모자·B·나비넥타이가 모두 있다', () => {
    // 모자 챙, B 본체, 나비넥타이 좌우 날개
    expect(LOGO_SYMBOL_PATH).toContain('M7 19h50')
    expect(LOGO_SYMBOL_PATH).toContain('M15 33h25')
    expect(LOGO_SYMBOL_PATH).toContain('M13 89.5')
    expect(LOGO_SYMBOL_PATH).toContain('M51 89.5')
  })

  it('가로형 로고는 심볼과 이름·한글 표기를 함께 보여준다', () => {
    const html = renderToStaticMarkup(<Logo />)
    expect(html).toContain('Stay')
    expect(html).toContain('Concierge')
    expect(html).toContain('스테이 컨시어지')
    expect(html).toContain('aria-label="Stay Concierge 스테이 컨시어지"')
  })

  it('흰색 반전은 흰 글자색을 쓴다', () => {
    const html = renderToStaticMarkup(<Logo tone="light" />)
    expect(html).toContain('text-white')
  })

  it('심볼만 렌더링할 수 있다', () => {
    const html = renderToStaticMarkup(<LogoSymbol title="Stay Concierge" />)
    expect(html).toContain('viewBox="0 0 64 104"')
    expect(html).toContain('aria-label="Stay Concierge"')
  })
})
