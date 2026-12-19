import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import OperatorShell from './OperatorShell'

const shellSource = readFileSync(new URL('./OperatorShell.tsx', import.meta.url), 'utf8')
const masterSource = readFileSync(new URL('./MasterShell.tsx', import.meta.url), 'utf8')

describe('운영자 모바일 상단 삼지창 메뉴', () => {
  it('하단 탭 없이 상단 삼지창 버튼과 현재 메뉴를 보여준다', () => {
    const html = renderToStaticMarkup(
      <OperatorShell menu="requests" onMenu={() => {}} title="도움 요청">
        <p>본문</p>
      </OperatorShell>,
    )
    expect(html).toContain('메뉴 열기')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).toContain('도움 요청')
    // 하단 고정 탭이 없어야 한다.
    expect(html).not.toContain('inset-x-0 bottom-0')
    expect(html).not.toContain('grid-cols-8')
    // 드로어는 닫힌 상태로 시작한다.
    expect(html).not.toContain('role="dialog"')
  })

  it('새 알림이 있으면 삼지창에 점·노란 강조와 안내가 붙는다', () => {
    const html = renderToStaticMarkup(
      <OperatorShell
        menu="summary"
        onMenu={() => {}}
        title="요약"
        newCounts={{ requests: 2, community: 1 }}
        counts={{ requests: 3 }}
      >
        <p>본문</p>
      </OperatorShell>,
    )
    expect(html).toContain('bg-red-600')
    expect(html).toContain('bg-amber-100')
    expect(html).toContain('새 알림 3건')
    // 드로어/사이드바 항목에도 새 배지가 유지된다.
    expect(html).toContain('새 2')
  })

  it('현재 메뉴 항목은 aria-current로 표시된다', () => {
    const html = renderToStaticMarkup(
      <OperatorShell menu="cleaning" onMenu={() => {}} title="청소">
        <p>본문</p>
      </OperatorShell>,
    )
    expect(html).toContain('aria-current="page"')
  })

  it('드로어 닫기·포커스 관리는 관리자 화면과 같은 방식을 쓴다', () => {
    for (const source of [shellSource, masterSource]) {
      expect(source).toContain('useFocusTrap')
      expect(source).toContain("aria-label={t('dashMenuClose')}")
      expect(source).toContain('setDrawerOpen(false)')
      expect(source).toContain('role="dialog"')
      expect(source).toContain('aria-modal="true"')
    }
    // 항목을 고르면 드로어가 닫힌다.
    expect(shellSource).toContain('onMenu(next)')
  })
})
