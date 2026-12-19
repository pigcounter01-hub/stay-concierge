import type { Locale } from './i18nCore'

/**
 * 운영자가 입력한 외부 URL을 공개 화면에 그대로 넣으면
 * javascript: 같은 스킴으로 클릭 XSS가 될 수 있다.
 * http/https만 허용하고, 그 외에는 null을 돌려 렌더링에서 제외한다.
 */
export function safeExternalUrl(url: string | null | undefined): string | null {
  const trimmed = (url ?? '').trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    return parsed.toString()
  } catch {
    return null
  }
}

const REFERENCE_MESSAGES: Record<Locale, string> = {
  ko: '참고 링크는 https:// 또는 http:// 주소만 사용할 수 있어요.',
  en: 'Reference links must start with https:// or http://.',
  ja: '参考リンクは https:// または http:// のアドレスのみ使用できます。',
  zh: '参考链接只能使用 https:// 或 http:// 地址。',
}

export function validateReferenceUrl(url: string, locale: Locale = 'ko'): string | null {
  if (!url.trim()) return null
  return safeExternalUrl(url) ? null : REFERENCE_MESSAGES[locale]
}

/** 운영자 이메일은 형식이 맞을 때만 mailto 링크로 만든다(?subject= 같은 주입 방지). */
export function safeMailtoHref(email: string | null | undefined): string | null {
  const trimmed = (email ?? '').trim()
  if (!/^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(trimmed)) return null
  return `mailto:${trimmed}`
}

/**
 * 공개 화면 이미지 주소는 http/https와 업로드 미리보기(blob:/data:image)만 허용한다.
 * javascript:·data:text/html 같은 값이 img src에 들어가지 않게 한다.
 */
export function safeImageUrl(url: string | null | undefined): string | null {
  const trimmed = (url ?? '').trim()
  if (!trimmed) return null
  if (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(trimmed)) return trimmed
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString()
    if (parsed.protocol === 'blob:') return trimmed
    return null
  } catch {
    return null
  }
}

/** document.write 등 HTML 문자열에 사용자 입력을 넣을 때 쓴다. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
