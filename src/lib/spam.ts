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
export function validateSpamRules(text: string): string | null {
  if (countLinks(text) > 2) return '링크는 최대 2개까지만 넣을 수 있어요.'
  if (BANNED_PATTERNS.some((pattern) => pattern.test(text))) {
    return '광고성으로 보이는 내용은 접수할 수 없어요. 숙소 이용 문제만 적어 주세요.'
  }
  return null
}
