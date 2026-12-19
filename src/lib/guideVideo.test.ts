import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  buildGuideVideoPath,
  extractGuideVideoPath,
  guideVideoMimeType,
  isGuideVideoPathFor,
  parseGuideVideoPath,
  sniffVideoType,
  validateGuideVideoDuration,
  validateGuideVideoFile,
  validateGuideVideoSignature,
  GUIDE_VIDEO_MAX_BYTES,
} from './guideVideo'

const ownerId = '11111111-1111-4111-8111-111111111111'
const propertyId = '22222222-2222-4222-8222-222222222222'
const contentId = '33333333-3333-4333-8333-333333333333'
const fileId = '44444444-4444-4444-8444-444444444444'

const MP4_HEAD = new Uint8Array([
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32,
])
const WEBM_HEAD = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x93, 0x42, 0x82, 0x88])

describe('안내 동영상 파일 검증', () => {
  it('MP4/WebM만 허용하고 MOV는 거부한다', () => {
    expect(validateGuideVideoFile({ name: 'a.mp4', type: 'video/mp4', size: 10 })).toBeNull()
    expect(validateGuideVideoFile({ name: 'a.webm', type: 'video/webm', size: 10 })).toBeNull()
    expect(
      validateGuideVideoFile({ name: 'a.mov', type: 'video/quicktime', size: 10 }),
    ).not.toBeNull()
  })

  it('타입이 비어 있으면 확장자로 보완하되 위장 확장자는 막는다', () => {
    expect(guideVideoMimeType({ name: 'clip.MP4', type: '' })).toBe('video/mp4')
    expect(guideVideoMimeType({ name: 'clip.mp4', type: 'text/html' })).toBeNull()
  })

  it('30MB 상한과 빈 파일을 적용한다', () => {
    expect(
      validateGuideVideoFile({
        name: 'a.mp4',
        type: 'video/mp4',
        size: GUIDE_VIDEO_MAX_BYTES + 1,
      }),
    ).not.toBeNull()
    expect(
      validateGuideVideoFile({ name: 'a.mp4', type: 'video/mp4', size: GUIDE_VIDEO_MAX_BYTES }),
    ).toBeNull()
    expect(validateGuideVideoFile({ name: 'a.mp4', type: 'video/mp4', size: 0 })).not.toBeNull()
  })

  it('길이 120초 상한을 적용하고 알 수 없는 길이는 막는다', () => {
    expect(validateGuideVideoDuration(120)).toBeNull()
    expect(validateGuideVideoDuration(120.1)).not.toBeNull()
    expect(validateGuideVideoDuration(Number.NaN)).not.toBeNull()
    expect(validateGuideVideoDuration(Number.POSITIVE_INFINITY)).not.toBeNull()
    expect(validateGuideVideoDuration(0)).not.toBeNull()
  })
})

describe('안내 동영상 매직바이트', () => {
  it('MP4 ftyp와 WebM EBML을 판정한다', () => {
    expect(sniffVideoType(MP4_HEAD)).toBe('video/mp4')
    expect(sniffVideoType(WEBM_HEAD)).toBe('video/webm')
    expect(sniffVideoType(new TextEncoder().encode('<html>video</html>'))).toBeNull()
  })

  it('선언 타입과 실제 형식이 다르면 막는다', async () => {
    const mp4 = new File([MP4_HEAD], 'a.mp4', { type: 'video/mp4' })
    await expect(validateGuideVideoSignature(mp4)).resolves.toBeNull()
    const disguised = new File([WEBM_HEAD], 'a.mp4', { type: 'video/mp4' })
    await expect(validateGuideVideoSignature(disguised)).resolves.not.toBeNull()
  })
})

describe('안내 동영상 저장 경로', () => {
  const path = buildGuideVideoPath({ ownerId, propertyId, contentId, fileId, extension: 'mp4' })

  it('owner/property/content/file 규칙으로 만들고 되읽는다', () => {
    expect(path).toBe(`${ownerId}/${propertyId}/${contentId}/${fileId}.mp4`)
    expect(parseGuideVideoPath(path)).toEqual({
      ownerId,
      propertyId,
      contentId,
      fileId,
      extension: 'mp4',
    })
    expect(isGuideVideoPathFor(path, { ownerId, propertyId, contentId })).toBe(true)
  })

  it('다른 운영자 경로와 임의 경로는 거부한다', () => {
    expect(
      isGuideVideoPathFor(path, {
        ownerId: '99999999-9999-4999-8999-999999999999',
        propertyId,
        contentId,
      }),
    ).toBe(false)
    expect(parseGuideVideoPath('../secret.mp4')).toBeNull()
    expect(parseGuideVideoPath(`${ownerId}/${propertyId}/${contentId}/clip.mov`)).toBeNull()
  })

  it('공개 주소에서 업로드 경로만 꺼낸다', () => {
    expect(
      extractGuideVideoPath(
        `https://example.supabase.co/storage/v1/object/public/guide-videos/${path}`,
      ),
    ).toBe(path)
    expect(extractGuideVideoPath('https://example.com/clip.mp4')).toBeNull()
  })
})

describe('마이그레이션 20261219070000', () => {
  const migration = readFileSync(
    new URL(
      '../../supabase/migrations/20261219070000_guide_video_photo_verify.sql',
      import.meta.url,
    ),
    'utf8',
  )
  const api = readFileSync(new URL('./api.ts', import.meta.url), 'utf8')

  it('guide-videos 버킷을 공개·30MB·mp4/webm으로 만든다', () => {
    expect(migration).toContain("'guide-videos'")
    expect(migration).toContain('31457280')
    expect(migration).toContain("array['video/mp4', 'video/webm']")
    expect(migration).not.toContain('guide_videos_select_anon')
  })

  it('경로 검증 트리거와 can_manage_guide_video 정책을 사진 패턴으로 만든다', () => {
    expect(migration).toContain('add column if not exists video_storage_path')
    expect(migration).toContain('validate_guide_video_path')
    expect(migration).toContain('can_manage_guide_video')
    expect(migration).toContain('guide_videos_insert_owner')
    expect(migration).toContain('guide_videos_delete_owner')
    expect(migration).toContain(
      'revoke select (video_storage_path) on public.content_items from anon',
    )
  })

  it('검수 초기화·탈퇴·내보내기에 동영상 경로를 포함한다', () => {
    expect(migration).toContain(
      'new.video_storage_path is distinct from old.video_storage_path',
    )
    expect(migration).toContain("'guide_video_storage_paths'")
    expect(migration).toContain("- 'image_storage_path' - 'video_storage_path'")
  })

  it('앱이 동영상 업로드와 사진 서버 검증을 연결한다', () => {
    expect(api).toContain('uploadGuideVideo')
    expect(api).toContain('copyGuideVideo')
    expect(api).toContain("functions.invoke('verify-photo'")
    // 공개 조회 컬럼에는 storage_path가 들어가지 않는다
    const publicColumns = api.slice(api.indexOf('PUBLIC_CONTENT_COLUMNS'))
    expect(publicColumns.slice(0, 200)).not.toContain('video_storage_path')
  })

  it('docs 분할본이 순서대로 있고 각 250줄 이하다', () => {
    const docsDir = new URL('../../docs/', import.meta.url)
    const parts = readdirSync(docsDir)
      .filter((name) => name.startsWith('migration-20261219070000-guide-video-part'))
      .sort()
    expect(parts).toEqual([
      'migration-20261219070000-guide-video-part1.sql',
      'migration-20261219070000-guide-video-part2.sql',
      'migration-20261219070000-guide-video-part3.sql',
      'migration-20261219070000-guide-video-part4.sql',
    ])
    for (const part of parts) {
      const sql = readFileSync(new URL(part, docsDir), 'utf8')
      expect(sql.split('\n').length, part).toBeLessThanOrEqual(250)
      expect(sql).toContain('begin;')
      expect(sql.trimEnd().endsWith('commit;')).toBe(true)
    }
    const joined = parts
      .map((part) => readFileSync(new URL(part, docsDir), 'utf8'))
      .join('\n')
    for (const marker of [
      'video_storage_path',
      'can_manage_guide_video',
      'guide-videos',
      'guide_video_storage_paths',
      'export_my_data',
    ]) {
      expect(joined).toContain(marker)
    }
  })
})
