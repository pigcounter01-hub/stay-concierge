import type { Locale } from './i18nCore'
const LINK_PATTERN = /(https?:\/\/|www\.)[^\s]+/gi
const BANNED_PATTERNS = [
  /카지노|바카라|토토|스포츠\s*베팅/i,
  /성인\s*(광고|채팅|만남)/i,
  /대출\s*(상담|문의).{0,20}(카톡|텔레그램|문자)/i,
  /무료\s*(코인|포인트).{0,20}(가입|클릭)/i,
]

export function countLinks(text: string): number {
  return text.match(LINK_PATTERN)?.length ?? 0
}

/** 공개 접수 스팸 규칙. 서버 트리거도 같은 기준(링크 2개 초과·금칙 패턴)을 강제한다. */
const SPAM_MESSAGES: Record<Locale, { links: string; banned: string }> = {
  ko: {
    links: '링크는 최대 2개까지만 넣을 수 있어요.',
    banned: '광고성으로 보이는 내용은 접수할 수 없어요. 숙소 이용 문제만 적어 주세요.',
  },
  en: {
    links: 'You can include at most 2 links.',
    banned: 'Content that looks like advertising cannot be submitted. Please describe only stay-related issues.',
  },
  ja: {
    links: 'リンクは最大2つまで入れられます。',
    banned: '広告に見える内容は受け付けられません。宿の利用に関する問題のみ書いてください。',
  },
  zh: {
    links: '最多只能包含 2 个链接。',
    banned: '疑似广告的内容无法受理。请只描述住宿相关问题。',
  },
}

export function validateSpamRules(text: string, locale: Locale = 'ko'): string | null {
  const m = SPAM_MESSAGES[locale]
  if (countLinks(text) > 2) return m.links
  if (BANNED_PATTERNS.some((pattern) => pattern.test(text))) {
    return m.banned
  }
  return null
}
