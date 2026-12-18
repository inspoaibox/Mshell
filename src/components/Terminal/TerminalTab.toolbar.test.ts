import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import ElementPlus from 'element-plus'
import { createPinia, setActivePinia } from 'pinia'
import i18n from '@/i18n'

const { stub } = vi.hoisted(() => {
  // vi.mock 会被提升到文件顶部，桩组件需要在 hoisted 中创建
  const { defineComponent, h } = require('vue') as typeof import('vue')
  return {
    stub: (name: string, className = name) =>
      defineComponent({
        name,
        props: ['active', 'connectionId', 'sessionId'],
        setup(props) {
          return () => h('div', { class: className, 'data-active': String(props.active) })
        }
      })
  }
})

vi.mock('./TerminalView.vue', () => ({ default: stub('TerminalView') }))
vi.mock('./TerminalSearch.vue', () => ({ default: stub('TerminalSearch') }))
vi.mock('./CommandAutocomplete.vue', () => ({ default: stub('CommandAutocomplete') }))
vi.mock('./CommandHistoryPanel.vue', () => ({ default: stub('CommandHistoryPanel', 'stub-history') }))
vi.mock('../Monitor/ServerMonitorPanel.vue', () => ({ default: stub('ServerMonitorPanel', 'stub-monitor') }))
vi.mock('../Docker/DockerPanel.vue', () => ({ default: stub('DockerPanel', 'stub-docker') }))
vi.mock('../Firewall/FirewallPanel.vue', () => ({ default: stub('FirewallPanel', 'stub-firewall') }))
vi.mock('../Fail2Ban/Fail2BanPanel.vue', () => ({ default: stub('Fail2BanPanel', 'stub-fail2ban') }))
vi.mock('../Ports/PortPanel.vue', () => ({ default: stub('PortPanel', 'stub-ports') }))
vi.mock('../AI/TerminalAIChatPanel.vue', () => ({ default: stub('TerminalAIChatPanel', 'stub-ai') }))
vi.mock('./TerminalFilePanel.vue', () => ({ default: stub('TerminalFilePanel', 'stub-file') }))
vi.mock('./QuickCommandPanel.vue', () => ({ default: stub('QuickCommandPanel', 'stub-quick') }))
vi.mock('./GhostText.vue', () => ({ default: stub('GhostText') }))
vi.mock('./AICommandSuggest.vue', () => ({ default: stub('AICommandSuggest') }))
vi.mock('./CommandExplain.vue', () => ({ default: stub('CommandExplain') }))

import TerminalTab from './TerminalTab.vue'
import { useAppStore } from '@/stores/app'
import { toolbarActions } from '@/utils/terminal-toolbar'

// 任意 electronAPI 调用都返回失败结果，事件订阅返回取消函数
const apiProxy = (): any =>
  new Proxy(function () {} as any, {
    get: (_target, prop) => (prop === 'then' ? undefined : apiProxy()),
    apply: (_target, _this, args) => {
      if (args.some((arg) => typeof arg === 'function')) return () => {}
      return Promise.resolve({ success: false, error: 'stub' })
    }
  })

const flush = async () => {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

describe('TerminalTab toolbar', () => {
  let app: App | undefined
  let host: HTMLElement
  let dockHost: HTMLElement

  const mount = async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useAppStore()
    store.activeTab = 'conn-1'
    store.activeView = 'sessions'
    app = createApp(TerminalTab, {
      connectionId: 'conn-1',
      session: { id: 's1', name: 'web', host: 'example.com', port: 22, username: 'root' }
    })
    app.use(pinia).use(ElementPlus).use(i18n).mount(host)
    await flush()
  }

  const buttons = () =>
    [...host.querySelectorAll('.header-actions .action-btn')].map(
      (button) => button.getAttribute('aria-label') || ''
    )
  const button = (label: string) =>
    [...host.querySelectorAll<HTMLButtonElement>('.header-actions .action-btn')].find((item) =>
      (item.getAttribute('aria-label') || '').startsWith(label)
    )!

  beforeEach(() => {
    localStorage.clear()
    toolbarActions.reload()
    vi.stubGlobal('electronAPI', apiProxy())
    dockHost = document.createElement('div')
    dockHost.id = 'app-tool-dock-host'
    host = document.createElement('div')
    document.body.append(dockHost, host)
  })

  afterEach(() => {
    app?.unmount()
    app = undefined
    host.remove()
    dockHost.remove()
    vi.unstubAllGlobals()
  })

  it('renders tools in the shared order and follows visibility changes', async () => {
    await mount()
    expect(buttons().slice(0, 3)).toEqual(['工具栏设置', '字体', '主题'])
    expect(buttons().some((label) => label.startsWith('端口管理'))).toBe(true)

    toolbarActions.setVisible('font', false)
    toolbarActions.move('ports', 0)
    await flush()
    expect(buttons()[1]).toMatch(/^端口管理/)
    expect(buttons()).not.toContain('字体')
  })

  it('disables SSH tools while disconnected and shows why', async () => {
    await mount()
    const ports = button('端口管理')
    expect(ports.classList.contains('is-unavailable')).toBe(true)
    expect(ports.getAttribute('aria-label')).toContain('SSH 未连接')
    expect(ports.getAttribute('aria-label')).toContain('Ctrl+Shift+P')
    ports.click()
    await flush()
    expect(dockHost.querySelector('.stub-ports')).toBeNull()

    // 不需要连接的工具仍可使用
    expect(button('命令历史').classList.contains('is-unavailable')).toBe(false)
  })

  it('keeps panels mounted when switching and opens them with shortcuts', async () => {
    await mount()
    button('命令历史').click()
    await flush()
    const history = dockHost.querySelector('.stub-history') as HTMLElement
    expect(history).not.toBeNull()

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Q', ctrlKey: true, shiftKey: true }))
    await flush()
    const quick = dockHost.querySelector('.stub-quick') as HTMLElement
    expect(quick).not.toBeNull()
    // 历史面板仍在（隐藏），状态得以保留
    expect(dockHost.querySelector('.stub-history')).toBe(history)
    expect((history.parentElement as HTMLElement).style.display).toBe('none')
    expect(button('关闭快捷命令').getAttribute('aria-pressed')).toBe('true')

    toolbarActions.setShortcuts(false)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'H', ctrlKey: true, shiftKey: true }))
    await flush()
    expect((history.parentElement as HTMLElement).style.display).toBe('none')
  })
})
