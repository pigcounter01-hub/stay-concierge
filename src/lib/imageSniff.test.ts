import { describe, expect, it } from 'vitest'
import {
  imageBytesMatchMime,
  imageFileMatchesMime,
  sniffImageType,
} from './imageSniff'
import { compressImage } from './image'

const JPEG_HEAD = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
const PNG_HEAD = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
])
const WEBP_HEAD = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
])

describe('사진 매직바이트 스니핑', () => {
  it('JPEG/PNG/WebP 헤더를 판정한다', () => {
    expect(sniffImageType(JPEG_HEAD)).toBe('jpeg')
    expect(sniffImageType(PNG_HEAD)).toBe('png')
    expect(sniffImageType(WEBP_HEAD)).toBe('webp')
  })

  it('위장 파일과 짧은 바이트는 거부한다', () => {
    expect(sniffImageType(new TextEncoder().encode('<html>hello</html>'))).toBeNull()
    expect(sniffImageType(new Uint8Array([0xff, 0xd8]))).toBeNull()
    expect(sniffImageType(new Uint8Array([]))).toBeNull()
    // RIFF이지만 WEBP가 아닌 경우(WAV 등)
    expect(
      sniffImageType(
        new Uint8Array([
          0x52, 0x49, 0x46, 0x46, 0x10, 0, 0, 0, 0x57, 0x41, 0x56, 0x45,
        ]),
      ),
    ).toBeNull()
  })

  it('선언 타입과 실제 형식이 일치해야 한다', () => {
    expect(imageBytesMatchMime(JPEG_HEAD, 'image/jpeg')).toBe(true)
    expect(imageBytesMatchMime(JPEG_HEAD, 'image/png')).toBe(false)
    expect(imageBytesMatchMime(PNG_HEAD, 'image/png')).toBe(true)
    expect(imageBytesMatchMime(WEBP_HEAD, 'image/webp')).toBe(true)
  })

  it('파일 앞부분만 읽어 일치 여부를 확인한다', async () => {
    const file = new File([JPEG_HEAD], 'a.jpg', { type: 'image/jpeg' })
    await expect(imageFileMatchesMime(file, 'image/jpeg')).resolves.toBe(true)
    await expect(imageFileMatchesMime(file, 'image/webp')).resolves.toBe(false)
  })
})

describe('compressImage 원본 대체 제거', () => {
  it('매직바이트가 선언 타입과 다르면 원본을 올리지 않고 막는다', async () => {
    const disguised = new File(['<html>not a photo</html>'], 'a.jpg', {
      type: 'image/jpeg',
    })
    await expect(compressImage(disguised)).rejects.toThrow('사진을 읽지 못했어요')
  })

  it('허용 타입이 아니면 막는다', async () => {
    const gif = new File([new Uint8Array([0x47, 0x49, 0x46])], 'a.gif', {
      type: 'image/gif',
    })
    await expect(compressImage(gif)).rejects.toThrow('JPEG, PNG, WebP')
  })
})
