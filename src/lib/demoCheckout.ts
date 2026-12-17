import type { CheckoutReport, CheckoutStatus, Feedback } from './checkout'

/** 로컬 데모 모드 전용 퇴실 신고·만족도 저장소. 실제 모드에서는 서버 RPC를 쓴다. */
export const DEMO_CHECKOUT_KEY = 'stay-concierge-demo-checkout-reports'
export const DEMO_FEEDBACK_KEY = 'stay-concierge-demo-feedback'

function load<T>(key: string): T[] {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '[]') as T[]
  } catch {
    return []
  }
}

export function loadDemoCheckoutReports(): CheckoutReport[] {
  return load<CheckoutReport>(DEMO_CHECKOUT_KEY)
}

export function createDemoCheckoutReport(input: {
  propertyId: string
  checkedItems: string[]
  note: string
}): CheckoutReport {
  const now = new Date().toISOString()
  const report: CheckoutReport = {
    id: crypto.randomUUID(),
    propertyId: input.propertyId,
    status: 'reported',
    checkedItems: input.checkedItems,
    note: input.note,
    createdAt: now,
    updatedAt: now,
    confirmedAt: null,
    cancelledAt: null,
    cancelReason: '',
  }
  localStorage.setItem(
    DEMO_CHECKOUT_KEY,
    JSON.stringify([report, ...loadDemoCheckoutReports()]),
  )
  return report
}

export function updateDemoCheckoutReport(
  id: string,
  status: Extract<CheckoutStatus, 'confirmed' | 'cancelled'>,
  reason: string,
): CheckoutReport[] {
  const now = new Date().toISOString()
  const next = loadDemoCheckoutReports().map((r) =>
    r.id === id
      ? {
          ...r,
          status,
          updatedAt: now,
          confirmedAt: status === 'confirmed' ? now : r.confirmedAt,
          cancelledAt: status === 'cancelled' ? now : r.cancelledAt,
          cancelReason: status === 'cancelled' ? reason : r.cancelReason,
        }
      : r,
  )
  localStorage.setItem(DEMO_CHECKOUT_KEY, JSON.stringify(next))
  return next
}

export function loadDemoFeedback(): Feedback[] {
  return load<Feedback>(DEMO_FEEDBACK_KEY)
}

export function createDemoFeedback(input: Omit<Feedback, 'id' | 'createdAt'>): Feedback {
  const feedback: Feedback = {
    ...input,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  }
  localStorage.setItem(DEMO_FEEDBACK_KEY, JSON.stringify([feedback, ...loadDemoFeedback()]))
  return feedback
}
