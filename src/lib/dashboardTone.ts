export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

/** 구독 상태 → 배지 색상. 유료=정상, 체험=주의, 만료=위험. */
export function subscriptionTone(status: string): Tone {
  if (status === 'ACTIVE') return 'success'
  if (status === 'TRIAL') return 'warning'
  if (status === 'EXPIRED') return 'danger'
  return 'neutral'
}

/** 도움 요청 상태 → 배지 색상. 접수=주의, 처리 중=정보, 완료=정상. */
export function requestTone(status: string): Tone {
  if (status === 'received') return 'warning'
  if (status === 'processing' || status === 'in_progress') return 'info'
  if (status === 'done' || status === 'completed') return 'success'
  return 'neutral'
}

