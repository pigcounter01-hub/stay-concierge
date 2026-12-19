import { describe, expect, it } from 'vitest'
import {
  localizedContent,
  mapLinks,
  reservationWindowState,
  scheduledSendAt,
  searchContents,
  servicePriceLabel,
  wifiQrPayload,
} from './competitor'

describe('와이파이 QR 페이로드', () => {
  it('표준 WIFI: 형식을 만든다', () => {
    expect(wifiQrPayload('StayRoom', 'secret123', 'WPA')).toBe(
      'WIFI:T:WPA;S:StayRoom;P:secret123;;',
    )
    expect(wifiQrPayload('OldNet', 'abcde', 'WEP')).toBe(
      'WIFI:T:WEP;S:OldNet;P:abcde;;',
    )
  })

  it('특수문자를 이스케이프한다', () => {
    expect(wifiQrPayload('a;b,c:d"e\\f', 'p;,:', 'WPA')).toBe(
      'WIFI:T:WPA;S:a\\;b\\,c\\:d\\"e\\\\f;P:p\\;\\,\\:;;',
    )
  })

  it('nopass는 비밀번호를 넣지 않고, SSID가 비면 빈 문자열이다', () => {
    expect(wifiQrPayload('OpenNet', 'ignored', 'nopass')).toBe(
      'WIFI:T:nopass;S:OpenNet;;',
    )
    expect(wifiQrPayload('  ', 'secret', 'WPA')).toBe('')
  })
})

describe('지도 링크', () => {
  it('카카오·네이버·구글 검색 URL을 인코딩해 만든다', () => {
    const links = mapLinks('신촌역 편의점')
    expect(links.kakao).toBe(
      `https://map.kakao.com/?q=${encodeURIComponent('신촌역 편의점')}`,
    )
    expect(links.naver).toBe(
      `https://map.naver.com/p/search/${encodeURIComponent('신촌역 편의점')}`,
    )
    expect(links.google).toBe(
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('신촌역 편의점')}`,
    )
  })

  it('빈 검색어는 빈 링크를 돌려준다', () => {
    expect(mapLinks(' ')).toEqual({ kakao: '', naver: '', google: '' })
  })
})

describe('예약 안내 구간', () => {
  const checkin = '2026-12-20T15:00:00+09:00'
  const checkout = '2026-12-22T11:00:00+09:00'

  it('체크인 24시간 전부터 체크아웃 6시간 후까지 active다', () => {
    expect(reservationWindowState('2026-12-19T14:59:59+09:00', checkin, checkout)).toBe('before')
    expect(reservationWindowState('2026-12-19T15:00:00+09:00', checkin, checkout)).toBe('active')
    expect(reservationWindowState('2026-12-20T15:00:00+09:00', checkin, checkout)).toBe('active')
    expect(reservationWindowState('2026-12-22T17:00:00+09:00', checkin, checkout)).toBe('active')
    expect(reservationWindowState('2026-12-22T17:00:01+09:00', checkin, checkout)).toBe('after')
  })

  it('날짜를 해석할 수 없으면 열지 않는다', () => {
    expect(reservationWindowState('not-a-date', checkin, checkout)).toBe('before')
    expect(reservationWindowState(checkin, 'not-a-date', checkout)).toBe('before')
  })
})

describe('콘텐츠 검색', () => {
  const contents = [
    { id: 'trash', title: '분리수거 안내', body: '세탁실 옆에 버려 주세요', category: '생활', sortOrder: 3 },
    { id: 'washer', title: '세탁기 사용법', body: '세제는 넣어 두었어요', category: '세탁', sortOrder: 1 },
    { id: 'dryer', title: '건조기', body: '건조 후 사용해 주세요', category: '세탁', sortOrder: 2 },
    { id: 'wifi', title: '와이파이', body: '비밀번호는 안내 첫 화면에 있어요', category: '인터넷', sortOrder: 0 },
  ]

  it('제목 일치가 본문 일치보다 앞에 온다', () => {
    const result = searchContents(contents, '세탁')
    expect(result.map((item) => item.id)).toEqual(['washer', 'dryer', 'trash'])
  })

  it('여러 토큰은 모두 맞아야 하고 띄어쓰기 차이를 흡수한다', () => {
    expect(searchContents(contents, '세탁 기 사용법').map((item) => item.id)).toEqual(['washer'])
    expect(searchContents(contents, '세탁 주차')).toEqual([])
  })

  it('빈 검색어는 원래 순서를 유지하고, 대소문자를 가리지 않는다', () => {
    expect(searchContents(contents, '  ').map((item) => item.id)).toEqual(
      contents.map((item) => item.id),
    )
    const english = [
      { id: 'a', title: 'WiFi Guide', body: '', category: 'Internet', sortOrder: 0 },
    ]
    expect(searchContents(english, 'wifi').map((item) => item.id)).toEqual(['a'])
  })

  it('번역 제목과 본문으로도 찾고 원문·번역 토큰을 함께 맞춘다', () => {
    const translated = [
      {
        id: 'washer',
        title: '세탁기 사용법',
        body: '세제는 넣어 두었어요',
        category: '세탁',
        sortOrder: 1,
        translations: [
          {
            title: 'Washing machine',
            body: 'Detergent is provided in the laundry room.',
          },
          { title: '洗濯機の使い方', body: '洗剤を用意しています。' },
        ],
      },
      {
        id: 'trash',
        title: '분리수거 안내',
        body: '세탁실 옆에 버려 주세요',
        category: '생활',
        sortOrder: 2,
        translations: [{ title: 'Recycling', body: 'Sort bottles and cans.' }],
      },
    ]
    expect(
      searchContents(translated, 'washing machine').map((item) => item.id),
    ).toEqual(['washer'])
    expect(
      searchContents(translated, 'laundry detergent').map((item) => item.id),
    ).toEqual(['washer'])
    expect(searchContents(translated, '洗濯機').map((item) => item.id)).toEqual([
      'washer',
    ])
    expect(
      searchContents(translated, '세탁기 detergent').map((item) => item.id),
    ).toEqual(['washer'])
    expect(searchContents(translated, 'parking')).toEqual([])
  })

  it('번역 제목 일치가 번역 본문 일치보다 앞에 온다', () => {
    const translated = [
      {
        id: 'body',
        title: '생활 안내',
        body: '자세한 내용은 본문을 보세요',
        category: '생활',
        sortOrder: 0,
        translations: [{ title: 'House guide', body: 'Use the washer gently.' }],
      },
      {
        id: 'title',
        title: '세탁 안내',
        body: '자세한 내용은 본문을 보세요',
        category: '생활',
        sortOrder: 1,
        translations: [{ title: 'Washer guide', body: 'Read this first.' }],
      },
    ]
    expect(searchContents(translated, 'washer').map((item) => item.id)).toEqual([
      'title',
      'body',
    ])
  })
})

describe('예약 메시지 발송 시각', () => {
  const checkin = '2026-12-20T15:00:00+09:00'
  const checkout = '2026-12-22T11:00:00+09:00'

  it('트리거별 기준 시각을 계산한다', () => {
    expect(scheduledSendAt('checkin_minus_1d', checkin, checkout).toISOString()).toBe(
      '2026-12-19T06:00:00.000Z',
    )
    expect(scheduledSendAt('checkin_day', checkin, checkout).toISOString()).toBe(
      '2026-12-20T06:00:00.000Z',
    )
    expect(scheduledSendAt('checkout_minus_1d', checkin, checkout).toISOString()).toBe(
      '2026-12-21T02:00:00.000Z',
    )
    expect(scheduledSendAt('checkout_day', checkin, checkout).toISOString()).toBe(
      '2026-12-22T02:00:00.000Z',
    )
  })
})

describe('다국어 콘텐츠', () => {
  const item = { title: '세탁기', body: '버튼을 눌러 주세요' }
  const translations = [
    { locale: 'en' as const, title: 'Washer', body: 'Press the button' },
    { locale: 'ja' as const, title: '', body: 'ボタンを押してください' },
  ]

  it('번역이 있으면 번역을, 없으면 원문을 쓴다', () => {
    expect(localizedContent(item, translations, 'en')).toEqual({
      title: 'Washer',
      body: 'Press the button',
      locale: 'en',
      isTranslated: true,
    })
    expect(localizedContent(item, translations, 'zh')).toEqual({
      title: '세탁기',
      body: '버튼을 눌러 주세요',
      locale: 'ko',
      isTranslated: false,
    })
    expect(localizedContent(item, translations, 'ko').isTranslated).toBe(false)
  })

  it('번역 항목이 비어 있으면 그 항목만 원문으로 채우고 객체 형태도 받는다', () => {
    expect(localizedContent(item, translations, 'ja')).toEqual({
      title: '세탁기',
      body: 'ボタンを押してください',
      locale: 'ja',
      isTranslated: true,
    })
    expect(
      localizedContent(item, { en: { title: 'Washer', body: '' } }, 'en').body,
    ).toBe('버튼을 눌러 주세요')
  })
})

describe('부가서비스 가격 표시', () => {
  it('원 단위와 무료·가격 문의를 표시한다', () => {
    expect(servicePriceLabel(15000)).toBe('15,000원')
    expect(servicePriceLabel(0)).toBe('무료')
    expect(servicePriceLabel(-1)).toBe('가격 문의')
    expect(servicePriceLabel(Number.NaN)).toBe('가격 문의')
  })
})
