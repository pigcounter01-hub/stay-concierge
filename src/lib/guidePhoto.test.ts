import { describe, expect, it } from 'vitest'
import {
  buildCoverPhotoPath,
  buildGuidePhotoPath,
  extractCoverPhotoPath,
  extractGuidePhotoPath,
  guidePhotoMimeType,
  isCoverPhotoPathFor,
  isGuidePhotoPathFor,
  parseCoverPhotoPath,
  parseGuidePhotoPath,
  validateGuidePhotoFile,
  GUIDE_PHOTO_MAX_ORIGINAL_BYTES,
  GUIDE_PHOTO_MAX_UPLOAD_BYTES,
} from './guidePhoto'

const ownerId = '11111111-1111-4111-8111-111111111111'
const propertyId = '22222222-2222-4222-8222-222222222222'
const contentId = '33333333-3333-4333-8333-333333333333'
const fileId = '44444444-4444-4444-8444-444444444444'

describe('안내 사진 파일 검증', () => {
  it('JPEG/PNG/WebP만 허용한다', () => {
    expect(validateGuidePhotoFile({ name: 'a.jpg', type: 'image/jpeg', size: 10 })).toBeNull()
    expect(validateGuidePhotoFile({ name: 'a.png', type: 'image/png', size: 10 })).toBeNull()
    expect(validateGuidePhotoFile({ name: 'a.webp', type: 'image/webp', size: 10 })).toBeNull()
    expect(validateGuidePhotoFile({ name: 'a.gif', type: 'image/gif', size: 10 })).not.toBeNull()
    expect(validateGuidePhotoFile({ name: 'a.svg', type: 'image/svg+xml', size: 10 })).not.toBeNull()
  })

  it('타입이 비어 있으면 확장자로 보완하되 위장 확장자는 막는다', () => {
    expect(guidePhotoMimeType({ name: 'photo.JPEG', type: '' })).toBe('image/jpeg')
    expect(guidePhotoMimeType({ name: 'photo.jpg', type: 'text/html' })).toBeNull()
  })

  it('원본 15MB, 압축 후 5MB 상한을 적용한다', () => {
    expect(
      validateGuidePhotoFile({
        name: 'a.jpg',
        type: 'image/jpeg',
        size: GUIDE_PHOTO_MAX_ORIGINAL_BYTES + 1,
      }),
    ).not.toBeNull()
    expect(
      validateGuidePhotoFile(
        { name: 'a.jpg', type: 'image/jpeg', size: GUIDE_PHOTO_MAX_UPLOAD_BYTES + 1 },
        'upload',
      ),
    ).not.toBeNull()
    expect(validateGuidePhotoFile({ name: 'a.jpg', type: 'image/jpeg', size: 0 })).not.toBeNull()
  })
})

describe('안내 사진 저장 경로', () => {
  const path = buildGuidePhotoPath({ ownerId, propertyId, contentId, fileId, extension: 'jpg' })

  it('owner/property/content/file 규칙으로 만들고 되읽는다', () => {
    expect(path).toBe(`${ownerId}/${propertyId}/${contentId}/${fileId}.jpg`)
    expect(parseGuidePhotoPath(path)).toEqual({
      ownerId,
      propertyId,
      contentId,
      fileId,
      extension: 'jpg',
    })
    expect(isGuidePhotoPathFor(path, { ownerId, propertyId, contentId })).toBe(true)
  })

  it('다른 운영자·숙소·안내 경로와 임의 경로는 거부한다', () => {
    expect(
      isGuidePhotoPathFor(path, {
        ownerId: '99999999-9999-4999-8999-999999999999',
        propertyId,
        contentId,
      }),
    ).toBe(false)
    expect(parseGuidePhotoPath('../secret.jpg')).toBeNull()
    expect(parseGuidePhotoPath(`${ownerId}/${propertyId}/${contentId}/photo.jpg`)).toBeNull()
    expect(() =>
      buildGuidePhotoPath({ ownerId: 'me', propertyId, contentId, fileId, extension: 'jpg' }),
    ).toThrow()
  })

  it('공개 URL에서만 업로드 경로를 추출한다', () => {
    const url = `https://example.supabase.co/storage/v1/object/public/guide-photos/${path}`
    expect(extractGuidePhotoPath(url)).toBe(path)
    expect(extractGuidePhotoPath('https://example.com/photo.jpg')).toBeNull()
    expect(
      extractGuidePhotoPath(
        'https://example.supabase.co/storage/v1/object/public/request-photos/a/b.jpg',
      ),
    ).toBeNull()
  })
})

describe('숙소 대표사진 저장 경로', () => {
  const path = buildCoverPhotoPath({ ownerId, propertyId, fileId, extension: 'jpg' })

  it('owner/property/cover/file 규칙으로 만들고 되읽는다', () => {
    expect(path).toBe(`${ownerId}/${propertyId}/cover/${fileId}.jpg`)
    expect(parseCoverPhotoPath(path)).toEqual({ ownerId, propertyId, fileId, extension: 'jpg' })
    expect(isCoverPhotoPathFor(path, { ownerId, propertyId })).toBe(true)
    // 안내 사진 경로와 서로 섞이지 않는다
    expect(parseGuidePhotoPath(path)).toBeNull()
    expect(parseCoverPhotoPath(`${ownerId}/${propertyId}/${contentId}/${fileId}.jpg`)).toBeNull()
  })

  it('다른 운영자·숙소 경로와 임의 경로는 거부한다', () => {
    expect(
      isCoverPhotoPathFor(path, {
        ownerId: '99999999-9999-4999-8999-999999999999',
        propertyId,
      }),
    ).toBe(false)
    expect(parseCoverPhotoPath(`${ownerId}/${propertyId}/cover/photo.jpg`)).toBeNull()
    expect(() =>
      buildCoverPhotoPath({ ownerId: 'me', propertyId, fileId, extension: 'jpg' }),
    ).toThrow()
  })

  it('공개 URL에서만 대표사진 경로를 추출한다', () => {
    const url = `https://example.supabase.co/storage/v1/object/public/guide-photos/${path}`
    expect(extractCoverPhotoPath(url)).toBe(path)
    expect(extractCoverPhotoPath('https://example.com/photo.jpg')).toBeNull()
    expect(
      extractCoverPhotoPath(
        `https://example.supabase.co/storage/v1/object/public/guide-photos/${ownerId}/${propertyId}/${contentId}/${fileId}.jpg`,
      ),
    ).toBeNull()
  })
})
