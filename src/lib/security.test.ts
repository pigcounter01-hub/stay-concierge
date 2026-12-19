import { describe, expect, it } from 'vitest'
import { escapeHtml, safeExternalUrl, safeImageUrl, safeMailtoHref, validateReferenceUrl } from './security'
import { sanitizeErrorText } from './errors'

describe('safeExternalUrl', () => {
  it('https/http만 허용한다', () => {
    expect(safeExternalUrl('https://example.com/a?b=1')).toBe('https://example.com/a?b=1')
    expect(safeExternalUrl(' http://example.com ')).toBe('http://example.com/')
  })

  it('javascript/data 등 위험 스킴과 상대 경로는 막는다', () => {
    expect(safeExternalUrl('javascript:alert(1)')).toBeNull()
    expect(safeExternalUrl('JaVaScRiPt:alert(1)')).toBeNull()
    expect(safeExternalUrl('data:text/html,<script>1</script>')).toBeNull()
    expect(safeExternalUrl('//evil.example.com')).toBeNull()
    expect(safeExternalUrl('/g/room')).toBeNull()
    expect(safeExternalUrl('')).toBeNull()
    expect(safeExternalUrl(null)).toBeNull()
  })
})

describe('validateReferenceUrl', () => {
  it('빈 값과 https는 통과, javascript는 오류', () => {
    expect(validateReferenceUrl('')).toBeNull()
    expect(validateReferenceUrl('https://example.com')).toBeNull()
    expect(validateReferenceUrl('javascript:alert(1)')).not.toBeNull()
    expect(validateReferenceUrl('not-a-url', 'en')).toContain('https://')
  })
})

describe('escapeHtml', () => {
  it('HTML 특수문자를 이스케이프한다', () => {
    expect(escapeHtml('<img src=x onerror="alert(1)">')).toBe(
      '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;',
    )
    expect(escapeHtml("a & b's")).toBe('a &amp; b&#39;s')
  })
})

describe('safeMailtoHref', () => {
  it('정상 이메일만 mailto로 만든다', () => {
    expect(safeMailtoHref('host@example.com')).toBe('mailto:host@example.com')
    expect(safeMailtoHref(' host@example.com ')).toBe('mailto:host@example.com')
    expect(safeMailtoHref('a@b.com?subject=x')).toBeNull()
    expect(safeMailtoHref('a@b.com&body=x')).toBeNull()
    expect(safeMailtoHref('not-an-email')).toBeNull()
    expect(safeMailtoHref('')).toBeNull()
    expect(safeMailtoHref(null)).toBeNull()
  })
})

describe('safeImageUrl', () => {
  it('http/https·blob·data:image만 허용한다', () => {
    expect(safeImageUrl('https://example.com/a.jpg')).toBe('https://example.com/a.jpg')
    expect(safeImageUrl('blob:https://example.com/123')).toBe('blob:https://example.com/123')
    expect(safeImageUrl('data:image/png;base64,iVBORw0=')).toBe('data:image/png;base64,iVBORw0=')
    expect(safeImageUrl('javascript:alert(1)')).toBeNull()
    expect(safeImageUrl('data:text/html,<script>1</script>')).toBeNull()
    expect(safeImageUrl('data:image/svg+xml,<svg onload=alert(1)>')).toBeNull()
    expect(safeImageUrl('')).toBeNull()
    expect(safeImageUrl(null)).toBeNull()
  })
})

describe('sanitizeErrorText', () => {
  it('확인 링크 토큰(64자리 hex)을 가린다', () => {
    const token = 'a'.repeat(64)
    expect(sanitizeErrorText(`failed #${token}`)).not.toContain(token)
  })
})
