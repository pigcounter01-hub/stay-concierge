import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import PasswordInput from './PasswordInput'
import { nextPasswordVisibility, passwordInputType } from '../lib/passwordInput'

describe('비밀번호 보기 토글', () => {
  it('기본은 가려진 상태(password)이고 누르면 보인다(text)', () => {
    expect(passwordInputType(false)).toBe('password')
    expect(passwordInputType(true)).toBe('text')
    expect(nextPasswordVisibility(false)).toBe(true)
    expect(nextPasswordVisibility(true)).toBe(false)
  })

  it('초기 렌더링은 password 타입 + 비밀번호 보기 버튼(aria-pressed=false)', () => {
    const html = renderToStaticMarkup(
      <PasswordInput
        value="secret123"
        onChange={() => {}}
        placeholder="비밀번호"
        autoComplete="current-password"
        className="w-full rounded-lg border p-3"
      />,
    )
    expect(html).toContain('type="password"')
    expect(html).toContain('aria-label="비밀번호 보기"')
    expect(html).toContain('aria-pressed="false"')
    expect(html).toContain('autoComplete="current-password"')
    expect(html).toContain('placeholder="비밀번호"')
    // 44px 터치 영역(h-11 w-11)
    expect(html).toContain('h-11 w-11')
  })
})
