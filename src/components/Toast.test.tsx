import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import Toast from './Toast'

describe('Toast', () => {
  it('하단 고정으로 메시지와 닫기 버튼을 보여준다', () => {
    const html = renderToStaticMarkup(
      <Toast message="저장했어요." onClose={() => {}} />,
    )
    expect(html).toContain('저장했어요.')
    expect(html).toContain('fixed')
    expect(html).toContain('bottom-4')
    expect(html).toContain('닫기')
    expect(html).toContain('role="status"')
  })

  it('메시지가 비면 아무것도 그리지 않는다', () => {
    expect(renderToStaticMarkup(<Toast message="" onClose={() => {}} />)).toBe('')
  })
})
