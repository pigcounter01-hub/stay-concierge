import { describe, expect, it, vi } from 'vitest'
import {
  STICKY_SAVE_BAR_CLASS,
  loadGuideWithFallback,
  scrollToFormAndFocus,
} from './formUx'

describe('scrollToFormAndFocus', () => {
  it('폼으로 스크롤하고 입력칸에 포커스를 준다', () => {
    const form = { scrollIntoView: vi.fn() }
    const input = { focus: vi.fn() }
    scrollToFormAndFocus(form, input)
    expect(form.scrollIntoView).toHaveBeenCalledWith(
      expect.objectContaining({ block: 'start' }),
    )
    expect(input.focus).toHaveBeenCalledWith({ preventScroll: true })
  })

  it('getter로 넘기면 실행 시점에 요소를 찾는다 (숨겨진 폼)', () => {
    const form = { scrollIntoView: vi.fn() }
    const input = { focus: vi.fn() }
    scrollToFormAndFocus(
      () => form,
      () => input,
    )
    expect(form.scrollIntoView).toHaveBeenCalled()
    expect(input.focus).toHaveBeenCalled()
  })

  it('요소가 없어도 오류 없이 넘어간다', () => {
    expect(() => scrollToFormAndFocus(null, null)).not.toThrow()
    expect(() => scrollToFormAndFocus(null)).not.toThrow()
  })

  it('저장 바는 하단 고정(sticky)이다', () => {
    expect(STICKY_SAVE_BAR_CLASS).toContain('sticky')
    expect(STICKY_SAVE_BAR_CLASS).toContain('bottom-')
  })
})

describe('loadGuideWithFallback (퇴실·만족도 부분 허용)', () => {
  it('전체 조회 성공이면 partial=false', async () => {
    const result = await loadGuideWithFallback(
      async () => ({ name: '숙소' }),
      async () => ({ name: '기본' }),
    )
    expect(result).toEqual({ guide: { name: '숙소' }, partial: false })
  })

  it('안내 본문만 실패(contentsLoadFailed)면 partial=true로 계속 진행', async () => {
    const result = await loadGuideWithFallback(
      async () => ({ name: '숙소', contentsLoadFailed: true }),
      async () => ({ name: '기본' }),
    )
    expect(result.partial).toBe(true)
    expect(result.guide?.name).toBe('숙소')
  })

  it('전체 조회 실패 시 숙소 기본 정보로 대체한다', async () => {
    const result = await loadGuideWithFallback(
      async () => {
        throw new Error('contents failed')
      },
      async () => ({ name: '기본' }),
    )
    expect(result).toEqual({ guide: { name: '기본' }, partial: true })
  })

  it('기본 정보도 없으면 숙소 없음(null)으로 본다', async () => {
    const result = await loadGuideWithFallback(
      async () => {
        throw new Error('failed')
      },
      async () => null,
    )
    expect(result).toEqual({ guide: null, partial: false })
  })

  it('기본 정보까지 실패하면 오류를 던진다', async () => {
    await expect(
      loadGuideWithFallback(
        async () => {
          throw new Error('full failed')
        },
        async () => {
          throw new Error('basic failed')
        },
      ),
    ).rejects.toThrow('basic failed')
  })
})
