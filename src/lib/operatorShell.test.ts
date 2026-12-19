import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { OPERATOR_MENUS } from '../components/OperatorShell'

const appSource = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')
const authSource = readFileSync(new URL('../components/AuthPanel.tsx', import.meta.url), 'utf8')

describe('운영자 화면 관리자 분리', () => {
  it('운영자 화면에 관리자 카드·링크가 없다', () => {
    expect(appSource).not.toContain('adminGoDashboard')
    expect(appSource).not.toContain('adminEntryTitle')
    expect(appSource).not.toContain('adminUrl')
    expect(authSource).not.toContain('adminEntryTitle')
    expect(authSource).not.toContain('adminUrl')
  })

  it('상단 제목이 현재 메뉴를 따른다', () => {
    expect(appSource).toContain('t(OPERATOR_MENU_LABEL_KEYS[opMenu])')
    expect(OPERATOR_MENUS).toEqual([
      'summary',
      'properties',
      'requests',
      'community',
      'checkout',
      'cleaning',
      'extras',
      'settings',
    ])
  })
})
