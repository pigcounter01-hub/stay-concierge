import { describe, expect, it } from 'vitest'
import {
  dedupeNotifications,
  notificationDedupeKey,
  notificationErrorLabel,
  summarizeNotificationDelivery,
  type NotificationLog,
} from './notifications'
import {
  isEmailAddress,
  isRetryableProviderStatus,
  isScheduledExpired,
  notificationEmailContent,
  retryDelayMs,
  scheduledEmailContent,
  type ClaimedNotification,
} from '../../supabase/functions/send-notifications/logic'

function log(partial: Partial<NotificationLog>): NotificationLog {
  return {
    id: 'n1',
    requestId: 'r1',
    eventType: 'new_request',
    channel: 'email',
    status: 'pending',
    attempts: 0,
    errorMessage: null,
    createdAt: '2026-12-19T00:00:00Z',
    updatedAt: '2026-12-19T00:00:00Z',
    ...partial,
  }
}

function claimed(partial: Partial<ClaimedNotification>): ClaimedNotification {
  return {
    notification_id: 'n1',
    request_id: 'r1',
    checkout_report_id: null,
    event_type: 'new_request',
    recipient: 'host@example.com',
    property_name: '테스트 숙소',
    property_slug: 'test',
    request_type: '수건',
    request_body: '수건이 더 필요해요',
    request_created_at: '2026-12-19T00:00:00Z',
    ...partial,
  }
}

describe('알림 출처별 중복 방지 키', () => {
  it('퇴실·부가서비스·청소 알림은 서로 다른 키를 쓴다', () => {
    const checkout = log({
      id: 'c1',
      requestId: null,
      checkoutReportId: 'co1',
      eventType: 'checkout_report',
    })
    const checkout2 = log({
      id: 'c2',
      requestId: null,
      checkoutReportId: 'co2',
      eventType: 'checkout_report',
    })
    const cleaning = log({
      id: 'cl1',
      requestId: null,
      cleaningJobId: 'job1',
      eventType: 'cleaning_submitted',
    })
    expect(notificationDedupeKey(checkout)).toBe('co1:checkout_report:email')
    expect(dedupeNotifications([checkout, checkout2, cleaning])).toHaveLength(3)
  })
})

describe('발송 연결 상태 요약', () => {
  const now = Date.parse('2026-12-19T02:00:00Z')

  it('오래된 pending이 있으면 키 미설정 의심(stalled)으로 본다', () => {
    const summary = summarizeNotificationDelivery(
      [log({ createdAt: '2026-12-19T00:00:00Z' })],
      now,
    )
    expect(summary.state).toBe('stalled')
    expect(summary.pendingCount).toBe(1)
  })

  it('최근 성공이 있고 오래된 대기가 없으면 connected', () => {
    const summary = summarizeNotificationDelivery(
      [
        log({
          status: 'sent',
          sentAt: '2026-12-19T01:00:00Z',
          updatedAt: '2026-12-19T01:00:00Z',
        }),
        log({ id: 'n2', requestId: 'r2', createdAt: '2026-12-19T01:50:00Z' }),
      ],
      now,
    )
    expect(summary.state).toBe('connected')
    expect(summary.lastSentAt).toBe('2026-12-19T01:00:00Z')
  })

  it('실패만 있으면 failing, 기록이 없으면 unknown', () => {
    expect(
      summarizeNotificationDelivery([log({ status: 'failed' })], now).state,
    ).toBe('failing')
    expect(summarizeNotificationDelivery([], now).state).toBe('unknown')
  })

  it('새 실패 사유를 운영자 문구로 바꾼다', () => {
    expect(notificationErrorLabel('sms_not_configured: x')).toContain('SMS')
    expect(notificationErrorLabel('invalid_recipient: x')).toContain('올바르지')
    expect(notificationErrorLabel('expired: x')).toContain('오래 지나')
  })
})

describe('Edge Function 발송 로직', () => {
  it('이벤트별로 제목을 구분한다(부가서비스·청소가 도움 요청으로 나가지 않음)', () => {
    expect(notificationEmailContent(claimed({}), '').subject).toContain(
      '새 도움 요청 (수건)',
    )
    expect(
      notificationEmailContent(
        claimed({ event_type: 'checkout_report', request_type: '퇴실 신고' }),
        '',
      ).subject,
    ).toContain('퇴실 신고')
    expect(
      notificationEmailContent(
        claimed({ event_type: 'service_request', request_type: '부가서비스 신청' }),
        '',
      ).subject,
    ).toContain('부가서비스 신청')
    expect(
      notificationEmailContent(
        claimed({
          event_type: 'cleaning_submitted',
          request_type: '청소 완료 제출',
        }),
        '',
      ).subject,
    ).toContain('청소 완료 제출')
  })

  it('숙소명·본문의 HTML을 이스케이프한다', () => {
    const content = notificationEmailContent(
      claimed({ property_name: '<script>x</script>', request_body: '<b>hi</b>' }),
      'https://example.com/app/',
    )
    expect(content.html).not.toContain('<script>')
    expect(content.html).toContain('&lt;b&gt;hi&lt;/b&gt;')
    expect(content.text).toContain('https://example.com/app/')
  })

  it('자동 메시지는 제목 기본값과 문단 HTML을 만든다', () => {
    const content = scheduledEmailContent({
      id: 'm1',
      reservation_id: 'rv1',
      template_id: 't1',
      channel: 'email',
      recipient: 'guest@example.com',
      subject: '  ',
      body: '첫 문단\n둘째 줄\n\n<다음> 문단',
      send_at: '2026-12-19T00:00:00Z',
      attempts: 1,
    })
    expect(content.subject).toContain('숙소 안내')
    expect(content.html).toContain('첫 문단<br>둘째 줄')
    expect(content.html).toContain('&lt;다음&gt;')
  })

  it('429·5xx만 재시도하고 Retry-After 상한을 둔다', () => {
    expect(isRetryableProviderStatus(429)).toBe(true)
    expect(isRetryableProviderStatus(500)).toBe(true)
    expect(isRetryableProviderStatus(422)).toBe(false)
    expect(isRetryableProviderStatus(403)).toBe(false)
    expect(retryDelayMs(0, '2')).toBe(2000)
    expect(retryDelayMs(0, '3600')).toBe(10_000)
    expect(retryDelayMs(1, null)).toBe(1000)
  })

  it('48시간 지난 자동 메시지는 만료로 본다', () => {
    const now = Date.parse('2026-12-21T00:00:01Z')
    expect(isScheduledExpired('2026-12-19T00:00:00Z', now)).toBe(true)
    expect(isScheduledExpired('2026-12-20T00:00:00Z', now)).toBe(false)
    expect(isScheduledExpired('not-a-date', now)).toBe(true)
  })

  it('수신처 이메일 형식을 검증한다', () => {
    expect(isEmailAddress('host@example.com')).toBe(true)
    expect(isEmailAddress('')).toBe(false)
    expect(isEmailAddress(null)).toBe(false)
    expect(isEmailAddress('010-1234-5678')).toBe(false)
  })
})
