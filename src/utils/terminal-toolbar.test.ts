import { beforeEach, describe, expect, it } from 'vitest'
import {
  TOOLBAR_STORAGE_KEY,
  TOOLBAR_TOOL_IDS,
  formatToolShortcut,
  matchToolShortcut,
  migrateLegacyToolbarConfig,
  normalizeToolbarConfig,
  toolbarActions,
  toolbarConfig
} from './terminal-toolbar'
import { terminalShortcutsManager } from './terminal-shortcuts'
import zhCN from '@/i18n/locales/zh-CN'
import enUS from '@/i18n/locales/en-US'

const key = (key: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent('keydown', { key, ctrlKey: true, shiftKey: true, ...init })

describe('terminal toolbar config', () => {
  beforeEach(() => {
    localStorage.clear()
    terminalShortcutsManager.resetAll()
    toolbarActions.reload()
  })

  it('migrates the old per-tool flags and fills in new tools', () => {
    expect(migrateLegacyToolbarConfig({ font: false, docker: false, ai: true }).hidden).toEqual([
      'font',
      'docker'
    ])
    const normalized = normalizeToolbarConfig({ order: ['ports', 'bogus', 'ports', 'font'], hidden: ['x'] })
    expect(normalized.order.slice(0, 2)).toEqual(['ports', 'font'])
    expect(normalized.order).toHaveLength(TOOLBAR_TOOL_IDS.length)
    expect(normalized.hidden).toEqual([])
    expect(normalized.badges).toBe(true)

    localStorage.setItem('terminal-toolbar-config', JSON.stringify({ firewall: false }))
    toolbarActions.reload()
    expect(toolbarConfig.hidden).toEqual(['firewall'])
  })

  it('shares one persisted state for every tab', () => {
    toolbarActions.setVisible('docker', false)
    toolbarActions.move('ports', 0)
    expect(toolbarConfig.hidden).toEqual(['docker'])
    expect(toolbarConfig.order[0]).toBe('ports')
    const saved = JSON.parse(localStorage.getItem(TOOLBAR_STORAGE_KEY)!)
    expect(saved.order[0]).toBe('ports')
    expect(saved.hidden).toEqual(['docker'])

    toolbarActions.showAll()
    expect(toolbarConfig.hidden).toEqual([])
    toolbarActions.reset()
    expect(toolbarConfig.order).toEqual([...TOOLBAR_TOOL_IDS])
  })

  it('matches panel shortcuts and yields to terminal shortcuts', () => {
    expect(matchToolShortcut(key('e'), false)).toBe('file')
    expect(matchToolShortcut(key('M'), false)).toBe('monitor')
    expect(matchToolShortcut(key('c'), false)).toBeUndefined()
    expect(matchToolShortcut(key('e', { shiftKey: false }), false)).toBeUndefined()
    expect(matchToolShortcut(key('e', { altKey: true }), false)).toBeUndefined()
    expect(matchToolShortcut(key('e', { ctrlKey: false, metaKey: true }), true)).toBe('file')
    expect(formatToolShortcut('file', false)).toBe('Ctrl+Shift+E')
    expect(formatToolShortcut('file', true)).toBe('⌘⇧E')
    expect(formatToolShortcut('font', false)).toBe('')

    terminalShortcutsManager.replaceAll({
      copy: { key: 'E', ctrl: true, shift: true, alt: false, description: '终端复制' }
    })
    expect(matchToolShortcut(key('e'), false)).toBeUndefined()
  })

  it('uses unique shortcut keys that avoid reserved combinations', () => {
    const keys = TOOLBAR_TOOL_IDS.map((id) => formatToolShortcut(id, false)).filter(Boolean)
    expect(new Set(keys).size).toBe(keys.length)
    // Ctrl+Shift+C/V/A 为终端复制/粘贴/全选，Ctrl+Shift+I/R 为开发者工具/强制刷新
    for (const reserved of ['C', 'V', 'A', 'I', 'R']) {
      expect(keys).not.toContain(`Ctrl+Shift+${reserved}`)
    }
  })

  it('has every toolbar label in both locales', () => {
    const zh = (zhCN as any).toolbar
    const en = (enUS as any).toolbar
    expect(Object.keys(zh.tools).sort()).toEqual([...TOOLBAR_TOOL_IDS].sort())
    expect(Object.keys(en.tools).sort()).toEqual([...TOOLBAR_TOOL_IDS].sort())
    expect(Object.keys(en.badges).sort()).toEqual(Object.keys(zh.badges).sort())
    expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort())
  })
})
