import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  CLIENT_KEY_STORAGE_KEY,
  formatReceiptCode,
  generateReceiptCode,
  getOrCreateClientKey,
  isReceiptCodeFormat,
  normalizeReceiptCode,
  validateRecoveryPin,
  type ClientKeyStorage,
} from './guestRecovery'
import { myRequestUrl } from './requests'

describe('재발급 PIN 검증', () => {
  it('정상 PIN을 허용한다', () => {
    expect(validateRecoveryPin('739201')).toBeNull()
    expect(validateRecoveryPin('481516')).toBeNull()
    expect(validateRecoveryPin('902104')).toBeNull()
  })
  it('6자리 숫자가 아니면 format이다', () => {
    expect(validateRecoveryPin('12345')).toBe('format')
    expect(validateRecoveryPin('1234567')).toBe('format')
    expect(validateRecoveryPin('12a456')).toBe('format')
    expect(validateRecoveryPin('')).toBe('format')
  })
  it('연속·반복·회문·흔한 PIN을 막는다', () => {
    for (const pin of [
      '123456',
      '654321',
      '012345',
      '543210',
      '901234',
      '111111',
      '121212',
      '123123',
      '123321',
      '112233',
      '000000',
    ]) {
      expect(validateRecoveryPin(pin), pin).toBe('weak')
    }
  })
})

describe('접수번호', () => {
  it('생성 코드는 base32 10자 형식이다', () => {
    for (let i = 0; i < 50; i++) {
      expect(isReceiptCodeFormat(generateReceiptCode())).toBe(true)
    }
  })
  it('소문자·하이픈·헷갈리는 글자를 정규화한다', () => {
    expect(normalizeReceiptCode('obcd-2345-ef')).toBe('0BCD2345EF')
    expect(normalizeReceiptCode('i1cd 2345ef')).toBe('11CD2345EF')
    expect(isReceiptCodeFormat('abcd-2345-ef')).toBe(true)
    expect(isReceiptCodeFormat('ABCD2345E')).toBe(false)
    expect(isReceiptCodeFormat('ABCD2345EFG')).toBe(false)
  })
  it('표시용으로 4-4-2 묶는다', () => {
    expect(formatReceiptCode('0BCD2345EF')).toBe('0BCD-2345-EF')
  })
  it('토큰 없는 내 요청 주소는 재발급 폼으로 간다', () => {
    expect(myRequestUrl('https://example.com', 'room-1')).toBe(
      'https://example.com/g/room-1/my-request',
    )
  })
})

describe('기기 키', () => {
  function memoryStorage(): ClientKeyStorage & { value: string | null } {
    return {
      value: null,
      getItem() {
        return this.value
      },
      setItem(_key, value) {
        this.value = value
      },
    }
  }
  it('한 번 만들면 저장소에서 같은 키를 재사용한다', () => {
    const storage = memoryStorage()
    const first = getOrCreateClientKey(storage)
    expect(first).toMatch(/^[A-Za-z0-9_-]{16,128}$/)
    expect(storage.value).toBe(first)
    expect(getOrCreateClientKey(storage)).toBe(first)
    expect(CLIENT_KEY_STORAGE_KEY).toContain('client-key')
  })
  it('저장된 값이 형식에 맞지 않으면 새로 만든다', () => {
    const storage = memoryStorage()
    storage.value = '짧음'
    const key = getOrCreateClientKey(storage)
    expect(key).not.toBe('짧음')
    expect(storage.value).toBe(key)
  })
})

describe('마이그레이션 20261219060000', () => {
  const migration = readFileSync(
    new URL(
      '../../supabase/migrations/20261219060000_guest_recovery_rate_limit.sql',
      import.meta.url,
    ),
    'utf8',
  )
  const api = readFileSync(new URL('./api.ts', import.meta.url), 'utf8')
  const page = readFileSync(
    new URL('../components/GuestRequestPage.tsx', import.meta.url),
    'utf8',
  )

  it('PIN 해시는 별도 테이블에 두고 권한을 회수한다', () => {
    expect(migration).toContain('create table if not exists public.guest_request_recovery')
    expect(migration).toContain("extensions.crypt(p_pin, extensions.gen_salt('bf', 10))")
    expect(migration).toContain('revoke all on public.guest_request_recovery')
    expect(migration).toContain('alter table public.guest_request_recovery enable row level security')
    expect(migration).toContain('revoke all on public.guest_recovery_attempts')
  })

  it('v2 접수와 본인 재발급 RPC를 anon에 연다', () => {
    expect(migration).toContain('create or replace function public.submit_guest_request_v2(')
    expect(migration).toContain('create or replace function public.reissue_guest_request_token(')
    expect(migration).toContain('grant execute on function public.submit_guest_request_v2(')
    expect(migration).toContain('to anon, authenticated;')
    // 구 RPC는 유지한다(정의·권한 회수 없음)
    expect(migration).not.toContain('drop function public.submit_guest_request(')
    expect(migration).not.toContain('revoke execute on function public.submit_guest_request(')
  })

  it('속도 제한 버킷과 advisory lock이 있다', () => {
    expect(migration).toContain('pg_advisory_xact_lock')
    expect(migration).toContain('client_key_hash = v_client_key_hash')
    expect(migration).toContain('least(120, greatest(30, coalesce(v_max_guests, 0) * 6))')
    expect(migration).toContain('body_hash = v_body_hash')
    expect(migration).toContain('request_ip_hash_or_null')
  })

  it('재발급 제한·유예·만료 상한이 있다', () => {
    expect(migration).toContain("v_request.expires_at >= now() - interval '7 days'")
    expect(migration).toContain("v_request.created_at + interval '90 days'")
    expect(migration).toContain('v_failures >= 5')
    expect(migration).toContain('v_ip_attempts >= 10')
    expect(migration).toContain('v_successes >= 3')
    expect(migration).toContain('v_request.revoked_at is null')
  })

  it('export와 운영자 조회에서 접수번호·해시를 뺀다', () => {
    expect(migration).toContain("- 'receipt_code' - 'client_key_hash' - 'body_hash'")
    expect(migration).toContain('revoke select on public.guest_requests from authenticated;')
    expect(migration).toContain('v_request.receipt_code := null;')
  })

  it('앱이 v2 RPC와 재발급 RPC를 호출한다', () => {
    expect(api).toContain("rpc('submit_guest_request_v2'")
    expect(api).toContain("rpc('reissue_guest_request_token'")
    expect(page).toContain('getOrCreateClientKey()')
    expect(page).toContain('validateRecoveryPin(pin)')
    expect(page).toContain('formatReceiptCode(receiptCode)')
  })

  it('docs 분할본이 순서대로 있고 각 250줄 이하다', () => {
    const docsDir = new URL('../../docs/', import.meta.url)
    const parts = readdirSync(docsDir)
      .filter((name) =>
        name.startsWith('migration-20261219060000-guest-recovery-part'),
      )
      .sort()
    expect(parts).toEqual([
      'migration-20261219060000-guest-recovery-part1.sql',
      'migration-20261219060000-guest-recovery-part2.sql',
      'migration-20261219060000-guest-recovery-part3.sql',
      'migration-20261219060000-guest-recovery-part4.sql',
      'migration-20261219060000-guest-recovery-part5.sql',
    ])
    for (const part of parts) {
      const sql = readFileSync(new URL(part, docsDir), 'utf8')
      expect(sql.split('\n').length, part).toBeLessThanOrEqual(250)
      expect(sql).toContain('begin;')
      expect(sql.trimEnd().endsWith('commit;')).toBe(true)
    }
    // 분할본을 합치면 원본의 핵심 정의가 모두 들어 있다
    const joined = parts
      .map((part) => readFileSync(new URL(part, docsDir), 'utf8'))
      .join('\n')
    for (const marker of [
      'guest_request_recovery',
      'submit_guest_request_v2',
      'reissue_guest_request_token',
      'export_my_data',
      'purge_expired_logs',
    ]) {
      expect(joined).toContain(marker)
    }
  })
})
