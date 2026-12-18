import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from './index'
import * as legacy from './legacy'
import { installDomTranslator } from './dom-translator'

const flush = async () => {
  for (let i = 0; i < 3; i++) await Promise.resolve()
}

describe('DOM translator', () => {
  let root: HTMLElement
  let uninstall: (() => void) | undefined

  beforeEach(() => {
    root = document.createElement('div')
    document.body.append(root)
  })

  afterEach(() => {
    uninstall?.()
    uninstall = undefined
    root.remove()
    i18n.global.locale.value = 'zh-CN'
    vi.restoreAllMocks()
  })

  it('translates existing, added and updated text and attributes in English', async () => {
    i18n.global.locale.value = 'en-US'
    root.innerHTML = '<button title="设置">保存设置</button><pre>设置</pre>'
    uninstall = installDomTranslator(root)
    expect(root.querySelector('button')!.textContent).toBe('Save settings')
    expect(root.querySelector('button')!.getAttribute('title')).toBe('Settings')
    expect(root.querySelector('pre')!.textContent).toBe('设置')

    const added = document.createElement('span')
    added.textContent = '关于'
    root.append(added)
    await flush()
    expect(added.textContent).toBe('About')

    added.firstChild!.nodeValue = '设置'
    await flush()
    expect(added.textContent).toBe('Settings')

    root.querySelector('button')!.setAttribute('title', '关于')
    await flush()
    expect(root.querySelector('button')!.getAttribute('title')).toBe('About')
  })

  it('leaves Chinese text alone in Chinese mode', async () => {
    root.innerHTML = '<span>已暂停</span><span> 5 秒前更新</span>'
    uninstall = installDomTranslator(root)
    expect(root.textContent).toBe('已暂停 5 秒前更新')
  })

  it('only re-translates the node that changed when a timer ticks', async () => {
    i18n.global.locale.value = 'en-US'
    root.innerHTML = Array.from({ length: 500 }, (_, i) => `<div>设置 ${i}</div>`).join('') + '<span id="t">1 秒前更新</span>'
    uninstall = installDomTranslator(root)
    const spy = vi.spyOn(legacy, 'translateLegacy')
    const timer = root.querySelector('#t')!
    for (let i = 2; i < 12; i++) {
      timer.textContent = `${i} 秒前更新`
      await flush()
    }
    // 每次只处理变化的那个节点（以及写回翻译后触发的一次复查），不会重新扫描 500 个节点
    expect(spy.mock.calls.length).toBeGreaterThan(0)
    expect(spy.mock.calls.length).toBeLessThan(40)
  })

  it('never loops when a translation keeps changing its own output', async () => {
    root.innerHTML = '<span title="提示">文本</span>'
    const spy = vi.spyOn(legacy, 'translateLegacy').mockImplementation((value) => `${value}!`)
    uninstall = installDomTranslator(root)
    for (let i = 0; i < 10; i++) await flush()
    expect(root.textContent).toBe('文本!')
    expect(root.querySelector('span')!.getAttribute('title')).toBe('提示!')
    expect(spy.mock.calls.length).toBeLessThan(10)
  })

  it('keeps country names stable in the session form region list', async () => {
    root.innerHTML = '<li>瑞典 (Sweden)</li><li>爱尔兰 (Ireland)</li><li>日本 (Japan)</li>'
    uninstall = installDomTranslator(root)
    for (let i = 0; i < 5; i++) await flush()
    expect(root.textContent).toBe('瑞典 (Sweden)爱尔兰 (Ireland)日本 (Japan)')
  })

  it('re-translates everything when the language changes', async () => {
    root.innerHTML = '<span>设置</span>'
    uninstall = installDomTranslator(root)
    expect(root.textContent).toBe('设置')
    i18n.global.locale.value = 'en-US'
    window.dispatchEvent(new Event('mshell-locale-changed'))
    await flush()
    expect(root.textContent).toBe('Settings')
  })
})
