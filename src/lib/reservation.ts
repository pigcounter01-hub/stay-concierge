/** 예약 날짜 상한: 오늘부터 10년 이내만 등록한다(서버 트리거와 같은 규칙). */
export const MAX_RESERVATION_YEARS = 10

export function maxReservationDate(now: Date = new Date()): Date {
  const max = new Date(now)
  max.setFullYear(max.getFullYear() + MAX_RESERVATION_YEARS)
  return max
}

export function isReservationTooFar(
  checkinAt: string,
  checkoutAt: string,
  now: Date = new Date(),
): boolean {
  const max = maxReservationDate(now).getTime()
  const checkin = Date.parse(checkinAt)
  const checkout = Date.parse(checkoutAt)
  if (Number.isNaN(checkin) || Number.isNaN(checkout)) return false
  return checkin > max || checkout > max
}
