/** 서버·브라우저 영어 오류를 쉬운 한국어로 바꾼다. */
export function friendlyErrorMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : ''
  const text = raw.trim()
  if (!text) return '알 수 없는 오류가 발생했어요. 잠시 후 다시 시도해 주세요.'
  const lower = text.toLowerCase()
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('load failed') ||
    lower.includes('network request failed')
  ) {
    return '인터넷 연결이 불안정해요. 연결을 확인하고 다시 시도해 주세요.'
  }
  if (lower.includes('invalid login credentials')) {
    return '이메일이나 비밀번호가 맞지 않아요.'
  }
  if (lower.includes('email not confirmed')) {
    return '이메일 인증이 아직 안 됐어요. 받은 메일의 인증 링크를 눌러 주세요.'
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return '이미 가입한 이메일이에요. 로그인해 주세요.'
  }
  if (lower.includes('password should be') || lower.includes('weak password')) {
    return '비밀번호가 조건에 맞지 않아요. 더 길고 복잡하게 정해 주세요.'
  }
  if (
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('over_email_send_rate_limit')
  ) {
    return '요청이 너무 많아 잠시 막혔어요. 잠시 후 다시 시도해 주세요.'
  }
  if (lower.includes('jwt expired') || lower.includes('token is expired') || lower.includes('invalid jwt')) {
    return '로그인이 만료됐어요. 다시 로그인해 주세요.'
  }
  if (
    lower.includes('row-level security') ||
    lower.includes('permission denied') ||
    lower.includes('not authorized') ||
    lower.includes('unauthorized')
  ) {
    return '이 작업을 할 권한이 없어요. 로그인 상태와 숙소 소유권을 확인해 주세요.'
  }
  if (lower.includes('duplicate key') || lower.includes('unique constraint')) {
    return '이미 같은 내용이 등록돼 있어요.'
  }
  if (lower.includes('payload too large') || lower.includes('exceeded the maximum allowed size')) {
    return '파일이 너무 커요. 더 작은 파일로 다시 시도해 주세요.'
  }
  if (lower.includes('mime type') || lower.includes('invalid file type')) {
    return '지원하지 않는 파일 형식이에요.'
  }
  if (lower.includes('bucket not found') || lower.includes('object not found')) {
    return '파일 저장소를 찾지 못했어요. 잠시 후 다시 시도해 주세요.'
  }
  // 이미 한국어 안내면 그대로, 영어 원문은 숨기고 일반 안내로 바꾼다.
  if (/[가-힣]/.test(text)) return text
  return '처리 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.'
}
