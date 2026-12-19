import { describe, expect, it } from 'vitest'
import {
  guidePhotoPathMime,
  guidePhotoPathOwner,
  inspectPhotoStructure,
} from '../../supabase/functions/verify-photo/logic'

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9])
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
])
// RIFF 크기 = 전체 길이(16) - 8 = 8
const WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x08, 0x00, 0x00, 0x00,
  0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
])

describe('verify-photo 구조 검사', () => {
  it('정상 JPEG/PNG/WebP 구조를 통과시킨다', () => {
    expect(inspectPhotoStructure(JPEG, 'image/jpeg')).toEqual({
      ok: true,
      type: 'jpeg',
      reason: null,
    })
    expect(inspectPhotoStructure(PNG, 'image/png').ok).toBe(true)
    expect(inspectPhotoStructure(WEBP, 'image/webp').ok).toBe(true)
  })

  it('JPEG EOI가 없으면 거부한다', () => {
    const truncated = JPEG.slice(0, JPEG.length - 2)
    const result = inspectPhotoStructure(truncated, 'image/jpeg')
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('jpeg_missing_eoi')
  })

  it('PNG IEND가 없으면 거부한다', () => {
    const truncated = PNG.slice(0, PNG.length - 4)
    const result = inspectPhotoStructure(truncated, 'image/png')
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('png_missing_iend')
  })

  it('WebP RIFF 크기가 실제 길이와 다르면 거부한다', () => {
    const broken = new Uint8Array(WEBP)
    broken[4] = 0xff
    const result = inspectPhotoStructure(broken, 'image/webp')
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('webp_riff_size_mismatch')
  })

  it('헤더 위장과 타입 불일치를 거부한다', () => {
    expect(
      inspectPhotoStructure(new TextEncoder().encode('<html>x</html>')).reason,
    ).toBe('unknown_signature')
    expect(inspectPhotoStructure(JPEG, 'image/png').reason).toBe('mime_mismatch')
    expect(inspectPhotoStructure(new Uint8Array([])).reason).toBe('empty')
  })

  it('안내 사진 경로에서 소유자와 확장자 타입을 읽는다', () => {
    const path =
      '11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333/44444444-4444-4444-8444-444444444444.jpg'
    expect(guidePhotoPathOwner(path)).toBe('11111111-1111-4111-8111-111111111111')
    expect(guidePhotoPathMime(path)).toBe('image/jpeg')
    expect(guidePhotoPathOwner('../secret.jpg')).toBeNull()
    expect(
      guidePhotoPathOwner(
        '11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/cover/44444444-4444-4444-8444-444444444444.jpg',
      ),
    ).toBeNull()
  })
})
