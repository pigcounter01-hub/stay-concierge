import { MESSAGES, type Locale, type MessageParams } from './i18n'

// 동적 키는 상태값(received 등)을 그대로 붙여 만들므로, 사전 키의
// 대소문자(oprStatusReceived)와 어긋날 수 있어 소문자 인덱스로 찾는다.
const lowerIndex = new Map<Locale, Map<string, string>>()

function indexFor(locale: Locale): Map<string, string> {
  let index = lowerIndex.get(locale)
  if (!index) {
    index = new Map(
      Object.entries(MESSAGES[locale]).map(([key, value]) => [key.toLowerCase(), value]),
    )
    lowerIndex.set(locale, index)
  }
  return index
}

/** 동적 키(상태·분류 등) 조회. 없으면 undefined라 호출 쪽 fallback(??)을 쓸 수 있다. */
export function messageText(
  locale: Locale,
  key: string,
  params?: MessageParams,
): string | undefined {
  const template = indexFor(locale).get(key.toLowerCase())
  if (template === undefined) return undefined
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name] ?? '') : match,
  )
}
