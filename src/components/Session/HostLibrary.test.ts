import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useAppStore } from '@/stores/app'
import { applyAppearance } from '@/utils/app-appearance'
import { installDomTranslator } from '@/i18n/dom-translator'
import i18n from '@/i18n'
import HostLibrary from './HostLibrary.vue'
import ElementPlus from 'element-plus'
import type { SessionConfig } from '@/types/session'

function host(id: string, name: string): SessionConfig {
  return {
    id,
    name,
    host: `${id}.example.test`,
    username: 'demo',
    port: 22,
    authType: 'password',
    createdAt: new Date(),
    updatedAt: new Date()
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.removeItem('mshell.favoriteHosts')
  applyAppearance('modern')
  i18n.global.locale.value = 'zh-CN'
})

describe('desktop workspaces', () => {
  it('filters real groups, keeps favorites separate from pins and preserves user names across layouts', async () => {
    const pinia = createPinia()
    const store = useAppStore(pinia)
    const a = host('one', '设置'),
      b = host('two', 'Other')
    store.sessions = [a, b]
    store.groups = [{ id: 'group', name: 'Staging', sessions: ['one'] }]
    store.tabs = [
      { id: 'a', name: a.name, session: a, status: 'connected' },
      { id: 'b', name: a.name, session: a, status: 'error' }
    ]
    const connect = vi.fn()
    const app = createApp(HostLibrary, { onConnect: connect })
    const el = document.createElement('div')
    document.body.append(el)
    i18n.global.locale.value = 'en-US'
    applyAppearance('orbit')
    const stop = installDomTranslator(el)
    try {
      app.use(pinia).use(i18n).use(ElementPlus).mount(el)
      const click = (selector: string) => el.querySelector<HTMLButtonElement>(selector)!.click()
      click('.folders button')
      await nextTick()
      expect(el.querySelectorAll('.host')).toHaveLength(1)
      expect(el.querySelector('.host strong')?.textContent).toBe('设置')
      expect(el.querySelector('.state')?.textContent).toBe('Connected')
      click('.favorite')
      click('.folders button')
      click('.filters button:nth-child(2)')
      await nextTick()
      expect(el.querySelectorAll('.host')).toHaveLength(1)
      expect(a.isPinned).toBeUndefined()
      applyAppearance('zen')
      await nextTick()
      expect(el.querySelector('.zen .hosts.list')).toBeTruthy()
      const input = el.querySelector('input')!
      input.value = 'staging'
      input.dispatchEvent(new Event('input'))
      await nextTick()
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
      expect(connect).toHaveBeenCalledWith(store.sessions[0])
    } finally {
      stop()
      app.unmount()
      el.remove()
    }
  })

  it('closes the same session if tabs move during SSH disconnect', async () => {
    setActivePinia(createPinia())
    const store = useAppStore()
    store.tabs = ['a', 'b', 'c'].map((id) => ({ id, name: id, session: host(id, id) }))
    store.activeTab = 'b'
    vi.stubGlobal('electronAPI', { ssh: { disconnect: async () => {} } })
    const pending = store.removeTab('b')
    store.tabs.unshift(store.tabs.pop()!)
    await pending
    expect(store.tabs.map((tab) => tab.id)).toEqual(['c', 'a'])
    expect(store.activeTab).toBe('a')
  })
})
