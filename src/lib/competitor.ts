import { getMessages, type Locale } from './i18nCore'
/**
 * 경쟁사 기능(와이파이 QR·주변 장소·예약 안내·부가서비스·예약 메시지·다국어)
 * 순수 로직. DB·네트워크에 의존하지 않으며, 서버 RPC의 규칙과 같은 기준을 쓴다.
 * - 예약 비공개 안내 공개 구간: 체크인 24시간 전 ~ 체크아웃 6시간 후
 *   (supabase/migrations/20261217011000_competitor_features.sql 의
 *   get_reservation_guide 와 동일)
 * - 예약 메시지 발송 시각: create_reservation 의 scheduled_messages 생성과 동일
 */

export type WifiSecurity = 'WPA' | 'WEP' | 'nopass'

export type ReservationWindowState = 'before' | 'active' | 'after'

export type MessageTrigger =
  | 'checkin_minus_1d'
  | 'checkin_day'
  | 'checkout_minus_1d'
  | 'checkout_day'

export type ContentLocale = 'ko' | 'en' | 'ja' | 'zh'

/** 예약 안내 공개 구간 시작: 체크인 몇 시간 전부터 여는가 */
export const RESERVATION_GUIDE_OPENS_HOURS_BEFORE_CHECKIN = 24
/** 예약 안내 공개 구간 종료: 체크아웃 몇 시간 후까지 여는가 */
export const RESERVATION_GUIDE_CLOSES_HOURS_AFTER_CHECKOUT = 6

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

function toTime(value: string | Date): number {
  return value instanceof Date ? value.getTime() : new Date(value).getTime()
}

/**
 * 와이파이 접속 QR 페이로드(표준 WIFI: 형식, ZXing 규격).
 * SSID·비밀번호 안의 \ ; , : " 는 백슬래시로 이스케이프한다.
 * nopass(개방형)는 비밀번호를 넣지 않는다. SSID가 비면 빈 문자열을 반환해
 * 화면이 QR을 숨길 수 있게 한다.
 */
export function wifiQrPayload(
  ssid: string,
  password: string,
  security: WifiSecurity | string = 'WPA',
): string {
  const name = ssid.trim()
  if (!name) return ''
  const escape = (value: string) => value.replace(/([\\;,:"])/g, '\\$1')
  // DB·화면에서 온 문자열도 받아 표준 값으로 정규화한다(모르는 값은 WPA).
  const normalized = security.trim().toLowerCase()
  const type: WifiSecurity =
    normalized === 'nopass' ? 'nopass' : normalized === 'wep' ? 'WEP' : 'WPA'
  const passwordPart =
    type === 'nopass' ? '' : `P:${escape(password)};`
  return `WIFI:T:${type};S:${escape(name)};${passwordPart};`
}

export interface MapLinks {
  kakao: string
  naver: string
  google: string
}

/**
 * 장소 검색어로 지도 앱 검색 링크를 만든다. API 키가 필요 없는 검색 URL만 쓴다.
 * 검색어가 비면 빈 문자열들을 반환한다.
 */
export function mapLinks(query: string): MapLinks {
  const q = query.trim()
  if (!q) return { kakao: '', naver: '', google: '' }
  const encoded = encodeURIComponent(q)
  return {
    kakao: `https://map.kakao.com/?q=${encoded}`,
    naver: `https://map.naver.com/p/search/${encoded}`,
    google: `https://www.google.com/maps/search/?api=1&query=${encoded}`,
  }
}

/**
 * 지금이 예약 비공개 안내(출입 안내·도어 코드)를 보여줄 구간인지 판정한다.
 * 구간: 체크인 24시간 전 ~ 체크아웃 6시간 후(양끝 포함).
 * 날짜를 해석할 수 없으면 정보를 열지 않는 쪽인 'before'로 본다.
 */
export function reservationWindowState(
  now: string | Date,
  checkin: string | Date,
  checkout: string | Date,
): ReservationWindowState {
  const nowMs = toTime(now)
  const checkinMs = toTime(checkin)
  const checkoutMs = toTime(checkout)
  if (Number.isNaN(nowMs) || Number.isNaN(checkinMs) || Number.isNaN(checkoutMs)) {
    return 'before'
  }
  const opensAt = checkinMs - RESERVATION_GUIDE_OPENS_HOURS_BEFORE_CHECKIN * HOUR_MS
  const closesAt =
    checkoutMs + RESERVATION_GUIDE_CLOSES_HOURS_AFTER_CHECKOUT * HOUR_MS
  if (nowMs < opensAt) return 'before'
  if (nowMs > closesAt) return 'after'
  return 'active'
}

export interface SearchableContent {
  title: string
  body: string
  category: string
  sortOrder?: number
  /** 운영자가 입력한 번역. 검색할 때 제목·본문을 원문과 함께 본다. */
  translations?: readonly LocalizableContent[]
}

function normalizeText(value: string): string {
  return value.toLowerCase().trim()
}

function compactText(value: string): string {
  return normalizeText(value).replace(/\s+/g, '')
}

/**
 * 안내 콘텐츠 검색. 원문·번역 제목, 카테고리, 원문·번역 본문의
 * 부분일치(한국어 포함)를 점수순으로 돌려준다.
 * - 검색어는 공백으로 토큰을 나누고, 모든 토큰이 어딘가에 있어야 남는다(AND).
 *   토큰마다 원문과 번역 중 맞는 곳이 하나라도 있으면 된다.
 * - 띄어쓰기 차이(예: "세탁 기" ↔ "세탁기")는 공백 제거 비교로 흡수한다.
 * - 점수: 원문 제목 10, 번역 제목 9, 카테고리 6, 원문 본문 3, 번역 본문 2.
 *   같은 종류에서는 중복 가산하지 않고, 제목 앞부분 일치와 전체 구 일치는 가산점.
 * - 동점이면 sortOrder 오름차순, 그다음 원래 순서를 유지한다.
 * - 빈 검색어는 원래 순서 그대로 복사본을 돌려준다.
 */
export function searchContents<T extends SearchableContent>(
  contents: readonly T[],
  query: string,
): T[] {
  const phrase = normalizeText(query)
  if (!phrase) return [...contents]
  const tokens = phrase.split(/\s+/).filter(Boolean)

  const includesToken = (values: readonly string[], token: string) => {
    const compactToken = compactText(token)
    return values.some(
      (value) =>
        normalizeText(value).includes(token) ||
        compactText(value).includes(compactToken),
    )
  }

  const scored: { item: T; score: number; index: number }[] = []
  contents.forEach((item, index) => {
    const translatedTitles = (item.translations ?? [])
      .map((translation) => translation.title)
      .filter((title) => title.trim())
    const translatedBodies = (item.translations ?? [])
      .map((translation) => translation.body)
      .filter((body) => body.trim())

    let score = 0
    for (const token of tokens) {
      let tokenScore = 0
      if (includesToken([item.title], token)) {
        tokenScore += 10
        if (normalizeText(item.title).startsWith(token)) tokenScore += 5
      } else if (includesToken(translatedTitles, token)) {
        tokenScore += 9
        if (
          translatedTitles.some((title) => normalizeText(title).startsWith(token))
        ) {
          tokenScore += 5
        }
      }
      if (includesToken([item.category], token)) tokenScore += 6
      if (includesToken([item.body], token)) tokenScore += 3
      else if (includesToken(translatedBodies, token)) tokenScore += 2
      if (tokenScore === 0) return // 모든 토큰이 맞아야 한다
      score += tokenScore
    }
    if (tokens.length > 1) {
      if (
        includesToken([item.title], phrase) ||
        includesToken(translatedTitles, phrase)
      ) {
        score += 15
      } else if (
        includesToken([item.body], phrase) ||
        includesToken(translatedBodies, phrase)
      ) {
        score += 5
      }
    }
    scored.push({ item, score, index })
  })

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    const orderA = a.item.sortOrder ?? 0
    const orderB = b.item.sortOrder ?? 0
    if (orderA !== orderB) return orderA - orderB
    return a.index - b.index
  })
  return scored.map((entry) => entry.item)
}

/**
 * 예약 메시지 발송 예정 시각. 서버 create_reservation 과 같은 기준이다.
 * - checkin_minus_1d: 체크인 24시간 전
 * - checkin_day: 체크인 시각
 * - checkout_minus_1d: 체크아웃 24시간 전
 * - checkout_day: 체크아웃 시각
 * 날짜를 해석할 수 없으면 Invalid Date를 반환한다.
 */
export function scheduledSendAt(
  trigger: MessageTrigger,
  checkin: string | Date,
  checkout: string | Date,
): Date {
  const checkinMs = toTime(checkin)
  const checkoutMs = toTime(checkout)
  switch (trigger) {
    case 'checkin_minus_1d':
      return new Date(checkinMs - DAY_MS)
    case 'checkin_day':
      return new Date(checkinMs)
    case 'checkout_minus_1d':
      return new Date(checkoutMs - DAY_MS)
    case 'checkout_day':
      return new Date(checkoutMs)
  }
}

export interface LocalizableContent {
  title: string
  body: string
}

export interface ContentTranslation {
  locale: ContentLocale
  title: string
  body: string
}

export interface LocalizedContent {
  title: string
  body: string
  /** 실제로 사용한 언어. 번역이 없어 원문을 쓰면 'ko' */
  locale: ContentLocale
  isTranslated: boolean
}

/**
 * 콘텐츠를 요청 언어로 보여준다. 번역이 없으면 원문(한국어)을 그대로 쓴다.
 * 번역 제목·본문이 각각 비어 있으면 그 항목만 원문으로 채운다.
 * translations는 배열(content_translations 행)이나 언어별 객체 둘 다 받는다.
 */
export function localizedContent(
  item: LocalizableContent,
  translations:
    | readonly ContentTranslation[]
    | Partial<Record<ContentLocale, LocalizableContent>>,
  locale: ContentLocale,
): LocalizedContent {
  if (locale === 'ko') {
    return { title: item.title, body: item.body, locale: 'ko', isTranslated: false }
  }
  const found: LocalizableContent | undefined = Array.isArray(translations)
    ? translations.find((entry) => entry.locale === locale)
    : (translations as Partial<Record<ContentLocale, LocalizableContent>>)[locale]
  if (!found || (!found.title.trim() && !found.body.trim())) {
    return { title: item.title, body: item.body, locale: 'ko', isTranslated: false }
  }
  return {
    title: found.title.trim() ? found.title : item.title,
    body: found.body.trim() ? found.body : item.body,
    locale,
    isTranslated: true,
  }
}

/**
 * 부가서비스 가격 표시. 0원은 '무료', 음수·해석 불가 값은 '가격 문의'로 본다.
 */
export function servicePriceLabel(priceKrw: number, locale: Locale = 'ko'): string {
  const m = getMessages(locale)
  if (!Number.isFinite(priceKrw) || priceKrw < 0) return m.priceAsk
  if (priceKrw === 0) return m.priceFree
  const amount = new Intl.NumberFormat(
    locale === 'ko' ? 'ko-KR' : locale === 'ja' ? 'ja-JP' : locale === 'zh' ? 'zh-CN' : 'en-US',
  ).format(Math.round(priceKrw))
  return m.priceWon.replace('{amount}', amount)
}
