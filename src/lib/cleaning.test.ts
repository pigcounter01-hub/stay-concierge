import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  canRevokeCleaningLink,
  canTransitionCleaning,
  checkedCount,
  cleaningAlertItems,
  cleaningCounts,
  cleaningLinkState,
  cleaningTaskUrl,
  cleaningTone,
  defaultCleaningItems,
  defaultLinkExpiresAt,
  isChecklistComplete,
  isCleanerEditable,
  isOperatorEditable,
  linkExpiryForChoice,
  normalizeChecklist,
  parseChecklistText,
  sortCleaningJobs,
  toChecklist,
  validateChecklistItems,
  validateCleanerMemo,
  validateCleaningJobInput,
  validateCleaningPhotos,
  validateRejectReason,
  type CleaningJob,
} from './cleaning'
import { parseRoute } from './publicGuide'
import { detectLocale } from './i18nCore'

function job(partial: Partial<CleaningJob>): CleaningJob {
  return {
    id: 'job-1',
    propertyId: 'prop-1',
    scheduledAt: '2026-12-20T11:00:00+09:00',
    assigneeName: '김청소',
    assigneeContact: '010-0000-0000',
    instructions: '',
    checklist: toChecklist(['침구 교체', '욕실 청소']),
    shareAddress: false,
    shareAccess: false,
    status: 'scheduled',
    cleanerMemo: '',
    startedAt: null,
    submittedAt: null,
    reviewedAt: null,
    reviewReason: '',
    linkIssuedAt: null,
    linkExpiresAt: null,
    linkRevokedAt: null,
    createdAt: '2026-12-18T09:00:00+09:00',
    updatedAt: '2026-12-18T09:00:00+09:00',
    ...partial,
  }
}

describe('청소 상태 전이', () => {
  it('예정 → 진행 → 제출 → 확인/반려 → 재작업만 허용한다', () => {
    expect(canTransitionCleaning('scheduled', 'in_progress')).toBe(true)
    expect(canTransitionCleaning('scheduled', 'submitted')).toBe(true)
    expect(canTransitionCleaning('in_progress', 'submitted')).toBe(true)
    expect(canTransitionCleaning('submitted', 'confirmed')).toBe(true)
    expect(canTransitionCleaning('submitted', 'rejected')).toBe(true)
    expect(canTransitionCleaning('rejected', 'in_progress')).toBe(true)
    expect(canTransitionCleaning('rejected', 'submitted')).toBe(true)
  })

  it('제출 뒤 담당자 수정과 확인 완료 뒤 전이는 막는다', () => {
    expect(canTransitionCleaning('submitted', 'in_progress')).toBe(false)
    expect(canTransitionCleaning('confirmed', 'rejected')).toBe(false)
    expect(canTransitionCleaning('confirmed', 'in_progress')).toBe(false)
    expect(canTransitionCleaning('scheduled', 'confirmed')).toBe(false)
    expect(isCleanerEditable('scheduled')).toBe(true)
    expect(isCleanerEditable('in_progress')).toBe(true)
    expect(isCleanerEditable('rejected')).toBe(true)
    expect(isCleanerEditable('submitted')).toBe(false)
    expect(isCleanerEditable('confirmed')).toBe(false)
    expect(isOperatorEditable('submitted')).toBe(false)
    expect(isOperatorEditable('confirmed')).toBe(false)
  })

  it('상태 배지 색은 제출을 가장 눈에 띄게 한다', () => {
    expect(cleaningTone('submitted')).toBe('danger')
    expect(cleaningTone('confirmed')).toBe('success')
    expect(cleaningTone('scheduled')).toBe('info')
  })
})

describe('체크리스트', () => {
  it('기본 항목을 언어별로 제공한다', () => {
    expect(defaultCleaningItems('ko')).toContain('침구 교체')
    expect(defaultCleaningItems('en')).toContain('Change bedding')
    expect(defaultCleaningItems('ja').length).toBe(defaultCleaningItems('ko').length)
    expect(defaultCleaningItems('zh').length).toBe(defaultCleaningItems('ko').length)
  })

  it('텍스트를 항목으로 바꾸며 빈 줄과 중복을 제거한다', () => {
    expect(parseChecklistText(' 침구 교체 \n\n욕실 청소\n침구 교체\n')).toEqual([
      '침구 교체',
      '욕실 청소',
    ])
  })

  it('서버 jsonb를 정규화한다', () => {
    expect(
      normalizeChecklist([
        { label: ' 침구 교체 ', done: true },
        { label: '', done: true },
        '문자열',
        null,
        { label: '욕실 청소' },
      ]),
    ).toEqual([
      { label: '침구 교체', done: true },
      { label: '욕실 청소', done: false },
    ])
    expect(normalizeChecklist('nope')).toEqual([])
  })

  it('완료 판정은 항목이 있고 전부 체크됐을 때만 참이다', () => {
    expect(isChecklistComplete([])).toBe(false)
    expect(isChecklistComplete(toChecklist(['a']))).toBe(false)
    expect(isChecklistComplete([{ label: 'a', done: true }])).toBe(true)
    expect(
      checkedCount([
        { label: 'a', done: true },
        { label: 'b', done: false },
      ]),
    ).toBe(1)
  })

  it('항목 수와 길이를 검증한다', () => {
    expect(validateChecklistItems([])).toBeTruthy()
    expect(validateChecklistItems(Array(51).fill('항목'))).toBeTruthy()
    expect(validateChecklistItems(['가'.repeat(201)])).toBeTruthy()
    expect(validateChecklistItems(['침구 교체'])).toBeNull()
    expect(validateChecklistItems([], 'en')).toContain('at least one')
  })
})

describe('링크 만료·폐기 판정', () => {
  const now = new Date('2026-12-18T12:00:00+09:00')

  it('발급 전/활성/만료/폐기를 구분한다', () => {
    expect(cleaningLinkState(job({}), now)).toBe('none')
    expect(
      cleaningLinkState(
        job({
          linkIssuedAt: '2026-12-18T09:00:00+09:00',
          linkExpiresAt: '2026-12-20T11:00:00+09:00',
        }),
        now,
      ),
    ).toBe('active')
    expect(
      cleaningLinkState(
        job({
          linkIssuedAt: '2026-12-16T09:00:00+09:00',
          linkExpiresAt: '2026-12-18T11:00:00+09:00',
        }),
        now,
      ),
    ).toBe('expired')
    expect(
      cleaningLinkState(
        job({
          linkIssuedAt: '2026-12-18T09:00:00+09:00',
          linkExpiresAt: '2026-12-20T11:00:00+09:00',
          linkRevokedAt: '2026-12-18T10:00:00+09:00',
        }),
        now,
      ),
    ).toBe('revoked')
  })

  it('확인 완료 뒤에도 유효한 링크는 폐기할 수 있다', () => {
    const active = {
      status: 'confirmed' as const,
      linkIssuedAt: '2026-12-18T09:00:00+09:00',
      linkExpiresAt: '2026-12-20T11:00:00+09:00',
    }
    expect(canRevokeCleaningLink(job(active), now)).toBe(true)
    expect(
      canRevokeCleaningLink(
        job({ ...active, linkRevokedAt: '2026-12-18T10:00:00+09:00' }),
        now,
      ),
    ).toBe(false)
    expect(canRevokeCleaningLink(job({ status: 'confirmed' }), now)).toBe(false)
  })

  it('기본 만료는 일정+48시간, 최소 발급+24시간, 최대 발급+30일이다', () => {
    // 일정이 내일이면 일정+48시간
    expect(
      defaultLinkExpiresAt('2026-12-19T11:00:00+09:00', now).toISOString(),
    ).toBe(new Date('2026-12-21T11:00:00+09:00').toISOString())
    // 일정이 이미 지났으면 발급+24시간
    expect(
      defaultLinkExpiresAt('2026-12-17T11:00:00+09:00', now).toISOString(),
    ).toBe(new Date('2026-12-19T12:00:00+09:00').toISOString())
    // 일정이 아주 멀면 발급+30일에서 자른다
    expect(
      defaultLinkExpiresAt('2027-06-01T11:00:00+09:00', now).toISOString(),
    ).toBe(new Date(now.getTime() + 30 * 24 * 3600_000).toISOString())
  })

  it('운영자 만료 선택을 절대 시각으로 바꾼다', () => {
    expect(linkExpiryForChoice('default', now)).toBeNull()
    expect(linkExpiryForChoice('3d', now)).toBe(
      new Date(now.getTime() + 3 * 24 * 3600_000).toISOString(),
    )
  })

  it('담당자 링크는 토큰을 해시에 둔다', () => {
    expect(cleaningTaskUrl('https://example.com', 'abc123', '/')).toBe(
      'https://example.com/cleaning#abc123',
    )
    expect(cleaningTaskUrl('https://example.com', undefined, '/stay-concierge/')).toBe(
      'https://example.com/stay-concierge/cleaning',
    )
    expect(parseRoute('/cleaning')).toEqual({ kind: 'cleaning' })
    expect(parseRoute('/stay-concierge/cleaning', '/stay-concierge/')).toEqual({
      kind: 'cleaning',
    })
  })

  it('담당자 링크는 브라우저 언어를 따른다', () => {
    expect(detectLocale(null, 'ja-JP', '/cleaning')).toBe('ja')
    expect(detectLocale(null, 'zh-CN', '/stay-concierge/cleaning')).toBe('zh')
    expect(detectLocale(null, 'fr-FR', '/cleaning')).toBe('en')
  })
})

describe('게시판 정렬·건수·새 알림', () => {
  it('확인 대기(제출)를 먼저, 그다음 일정 순으로 정렬한다', () => {
    const jobs = [
      job({ id: 'confirmed', status: 'confirmed', scheduledAt: '2026-12-17T11:00:00+09:00' }),
      job({ id: 'scheduled', status: 'scheduled', scheduledAt: '2026-12-19T11:00:00+09:00' }),
      job({ id: 'submitted', status: 'submitted', scheduledAt: '2026-12-20T11:00:00+09:00' }),
      job({ id: 'in-progress', status: 'in_progress', scheduledAt: '2026-12-18T11:00:00+09:00' }),
    ]
    expect(sortCleaningJobs(jobs).map((j) => j.id)).toEqual([
      'submitted',
      'in-progress',
      'scheduled',
      'confirmed',
    ])
    expect(cleaningCounts(jobs)).toEqual({
      scheduled: 1,
      in_progress: 1,
      submitted: 1,
      confirmed: 1,
      rejected: 0,
    })
  })

  it('새 알림 대상은 제출 상태 업무의 제출 시각이다', () => {
    const items = cleaningAlertItems([
      job({ status: 'submitted', submittedAt: '2026-12-18T13:00:00+09:00' }),
      job({ status: 'confirmed', submittedAt: '2026-12-17T13:00:00+09:00' }),
      job({ status: 'scheduled', submittedAt: null }),
    ])
    expect(items).toEqual([{ createdAt: '2026-12-18T13:00:00+09:00' }])
  })
})

describe('입력 검증', () => {
  const base = {
    propertyId: 'prop-1',
    scheduledAt: '2026-12-20T11:00:00+09:00',
    assigneeName: '김청소',
    assigneeContact: '010-0000-0000',
    instructions: '',
    checklistItems: ['침구 교체'],
  }

  it('정상 입력은 통과한다', () => {
    expect(validateCleaningJobInput(base)).toBeNull()
    // 담당자 이름·연락처는 선택 입력이다
    expect(
      validateCleaningJobInput({ ...base, assigneeName: '', assigneeContact: '' }),
    ).toBeNull()
  })

  it('숙소·일정·길이 오류를 잡는다', () => {
    expect(validateCleaningJobInput({ ...base, propertyId: '' })).toBeTruthy()
    expect(validateCleaningJobInput({ ...base, scheduledAt: '' })).toBeTruthy()
    expect(validateCleaningJobInput({ ...base, scheduledAt: 'not-a-date' })).toBeTruthy()
    expect(
      validateCleaningJobInput({ ...base, assigneeName: '가'.repeat(101) }),
    ).toBeTruthy()
    expect(
      validateCleaningJobInput({ ...base, instructions: '가'.repeat(2001) }),
    ).toBeTruthy()
    expect(validateCleaningJobInput({ ...base, checklistItems: [] })).toBeTruthy()
  })

  it('반려 사유는 필수다', () => {
    expect(validateRejectReason('')).toBeTruthy()
    expect(validateRejectReason('   ')).toBeTruthy()
    expect(validateRejectReason('욕실 거울 다시 닦아 주세요')).toBeNull()
    expect(validateRejectReason('가'.repeat(1001))).toBeTruthy()
  })

  it('메모 길이를 검증한다', () => {
    expect(validateCleanerMemo('')).toBeNull()
    expect(validateCleanerMemo('가'.repeat(1001))).toBeTruthy()
  })

  it('사진은 전/후 각 10장, 5MB, JPEG/PNG/WebP만 허용한다', () => {
    const photo = { type: 'image/jpeg', size: 1024 }
    expect(validateCleaningPhotos([photo], 9)).toBeNull()
    expect(validateCleaningPhotos([photo], 10)).toBeTruthy()
    expect(validateCleaningPhotos([photo, photo], 9)).toBeTruthy()
    expect(validateCleaningPhotos([{ type: 'image/gif', size: 1024 }], 0)).toBeTruthy()
    expect(
      validateCleaningPhotos([{ type: 'image/jpeg', size: 6 * 1024 * 1024 }], 0),
    ).toBeTruthy()
    expect(validateCleaningPhotos([{ type: 'image/png', size: 0 }], 0)).toBeTruthy()
  })
})

describe('마이그레이션 보안 패턴', () => {
  const migration = readFileSync(
    new URL(
      '../../supabase/migrations/20261218050000_cleaning.sql',
      import.meta.url,
    ),
    'utf8',
  )

  it('트랜잭션으로 묶고 토큰 해시만 저장한다', () => {
    expect(migration).toContain('begin;')
    expect(migration.trimEnd().endsWith('commit;')).toBe(true)
    expect(migration).toContain("encode(extensions.digest(v_token, 'sha256'), 'hex')")
    expect(migration).toContain('token_hash text unique')
  })

  it('anon에 청소 테이블 권한을 주지 않고 정책은 헬퍼만 호출한다', () => {
    expect(migration).toContain(
      'revoke all on public.cleaning_jobs from public, anon, authenticated;',
    )
    expect(migration).toContain('public.is_cleaning_photo_upload_path(name)')
    expect(migration).toContain('public.can_view_cleaning_photo(name)')
    // Storage 정책이 청소 테이블을 직접 참조하면 permission denied 패턴이 재발한다.
    const storageSection = migration.slice(
      migration.indexOf('drop policy if exists cleaning_photos_anon_upload'),
      migration.indexOf('-- 7. 회원 탈퇴'),
    )
    expect(storageSection).not.toContain('from public.cleaning_photos')
    expect(storageSection).not.toContain('from public.cleaning_jobs')
  })

  it('담당자 연락처와 token_hash를 노출하지 않는다', () => {
    // 운영자 컬럼 grant에 token_hash가 없다
    const grantSection = migration.slice(
      migration.indexOf('grant select (\n  id, property_id, scheduled_at'),
      migration.indexOf(') on public.cleaning_jobs to authenticated;'),
    )
    expect(grantSection).not.toContain('token_hash')
    // 담당자 조회 응답에 연락처가 없다
    const getSection = migration.slice(
      migration.indexOf('create or replace function public.get_cleaning_job'),
      migration.indexOf('create or replace function public.start_cleaning_job'),
    )
    expect(getSection).not.toContain('assignee_contact')
    expect(getSection).not.toContain('token_hash')
  })

  it('주소·출입 정보는 일정별 공개 선택으로만 나간다', () => {
    expect(migration).toContain('when v_job.share_address then')
    expect(migration).toContain('when v_job.share_access then v_property.access_guide')
    expect(migration).toContain('share_address boolean not null default false')
    expect(migration).toContain('share_access boolean not null default false')
  })

  it('제출 뒤 수정 차단과 반려 사유 필수가 서버에 있다', () => {
    expect(migration).toContain("v_job.status not in ('scheduled', 'in_progress', 'rejected')")
    expect(migration).toContain("p_decision = 'rejected' and char_length(v_reason) not between 1 and 1000")
    expect(migration).toContain('cleaning_assert_same_items')
  })
})
