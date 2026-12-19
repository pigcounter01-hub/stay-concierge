import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LEGAL_DRAFT_NOTICE, PRIVACY_SECTIONS, TERMS_SECTIONS } from './legal'
import { LOG_PURGE_OPTIONS } from './logPurge'

// 운영 문서·약관 화면·백업 스크립트가 서로 어긋나지 않는지 확인한다.
// 보존 기간을 바꾸면 docs/data-retention.md, docs/privacy-terms-draft.md,
// src/lib/legal.ts를 함께 바꿔야 이 테스트가 통과한다.

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf8')
}

const retention = read('../../docs/data-retention.md')
const backup = read('../../docs/backup-restore.md')
const onboarding = read('../../docs/operator-onboarding.md')
const privacyDraft = read('../../docs/privacy-terms-draft.md')
const launchChecklist = read('../../docs/launch-checklist.md')
const backupDbScript = read('../../scripts/backup-db.sh')
const backupStorageScript = read('../../scripts/backup-storage.mjs')
const legalText = [...TERMS_SECTIONS, ...PRIVACY_SECTIONS]
  .flatMap((section) => [section.title, ...section.body])
  .join('\n')

describe('데이터 보존 정책 문서', () => {
  it('수동 로그 정리 기준과 같은 기간을 쓴다', () => {
    expect(LOG_PURGE_OPTIONS.error).toContainEqual({ olderThanDays: 90 })
    expect(LOG_PURGE_OPTIONS.audit).toContainEqual({ olderThanDays: 365 })
    expect(LOG_PURGE_OPTIONS.notification).toEqual([{ olderThanDays: 90 }])
    expect(retention).toContain('오류 로그 `error_logs` | 90일')
    expect(retention).toContain('감사 로그 `audit_logs` | 1년(365일)')
    expect(retention).toContain('발송 완료(`sent`) | 90일')
    expect(retention).toContain('대기(`pending`)·실패(`failed`)는 재발송 대상이라 자동 삭제하지 않는다')
  })

  it('업무 데이터는 자동 삭제하지 않고 법률 검토 대상으로 남긴다', () => {
    expect(retention).toContain('자동 삭제하지 않는다')
    expect(retention).toContain('법률 검토 후 확정')
    expect(privacyDraft).toContain('법률 검토를 받아')
    expect(LEGAL_DRAFT_NOTICE).toContain('법률 검토 전 초안')
  })

  it('확인 링크 만료를 종류별로 명문화한다', () => {
    expect(retention).toContain('접수 후 30일')
    expect(retention).toContain('체크인 24시간 전 ~ 체크아웃 6시간 후')
    expect(retention).toContain('최대 발급 +30일')
    expect(retention).toContain('부가서비스 신청 확인')
    expect(retention).toContain('만료 없음')
  })

  it('약관 화면 문구가 문서와 같은 기간·수집 항목을 말한다', () => {
    expect(legalText).toContain('오류 로그는 90일')
    expect(legalText).toContain('감사 로그는 1년')
    expect(legalText).toContain('청소 담당자 이름·연락처')
    expect(legalText).toContain('예약 게스트 표시 이름')
    expect(privacyDraft).toContain('오류 로그 90일, 감사 로그 1년')
  })
})

describe('백업·복원 문서와 스크립트', () => {
  it('네 버킷을 모두 백업 대상으로 적는다', () => {
    for (const bucket of ['guide-photos', 'guide-videos', 'request-photos', 'cleaning-photos']) {
      expect(backup).toContain(bucket)
      expect(backupStorageScript).toContain(`'${bucket}'`)
    }
  })

  it('스크립트는 비밀값을 환경변수로만 받고 출력하지 않는다', () => {
    expect(backupDbScript).toContain('DATABASE_URL')
    expect(backupDbScript).toContain('pg_dump --format=custom')
    expect(backupDbScript).toContain('pg_restore --list')
    expect(backupDbScript).not.toMatch(/echo[^"]*"\$DATABASE_URL"/)
    expect(backupStorageScript).toContain('SUPABASE_SERVICE_ROLE_KEY')
    expect(backupStorageScript).not.toMatch(/console\.log.*serviceKey/)
  })

  it('복원 테스트 미실시를 숨기지 않는다', () => {
    expect(backup).toContain('실제 백업·복원 테스트 미실시')
    expect(launchChecklist).toContain('백업 복구 | 미충족')
  })
})

describe('운영자 온보딩 가이드', () => {
  it('가입부터 요청 처리까지 실제 화면 이름으로 안내한다', () => {
    for (const label of ['내 숙소', '도움 요청', '퇴실·만족도', '청소', '장소·예약·부가서비스', '설정']) {
      expect(onboarding).toContain(label)
    }
    expect(onboarding).toContain('/sample')
    expect(onboarding).toContain('샘플이라 이용할 수 없어요')
    expect(onboarding).toContain('확인 링크는 접수 후 30일간')
  })
})
