import { describe, expect, it } from 'vitest'
import { getMessages, isLocaleLoaded, loadLocale } from './i18nCore'
import { ko } from './locales/ko'
import { messageText } from './messageText'

describe('i18n 지연 로딩', () => {
  it('로드 전에는 한국어 폴백, 로드 후에는 해당 언어를 쓴다', async () => {
    expect(isLocaleLoaded('ko')).toBe(true)
    expect(isLocaleLoaded('ja')).toBe(false)
    expect(getMessages('ja')).toBe(ko)
    expect(messageText('ja', 'language')).toBe(ko.language)

    const ja = await loadLocale('ja')
    expect(isLocaleLoaded('ja')).toBe(true)
    expect(getMessages('ja')).toBe(ja)
    expect(ja.language).not.toBe(ko.language)
    // 동적 키 인덱스도 새 사전으로 교체된다
    expect(messageText('ja', 'language')).toBe(ja.language)
    // 다시 불러도 같은 사전을 돌려준다
    expect(await loadLocale('ja')).toBe(ja)
  })
})
