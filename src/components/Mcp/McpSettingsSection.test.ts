import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import ElementPlus from 'element-plus'
import { createPinia } from 'pinia'
import i18n from '@/i18n'
import McpSettingsSection from './McpSettingsSection.vue'
import type { McpStatus } from '@/types/mcp'

const baseStatus = (overrides: Partial<McpStatus> = {}): McpStatus => ({
  enabled: true,
  permissionMode: 'query',
  allowWriteEnabled: false,
  running: false,
  lastError: '端口 47821 已被占用',
  host: '127.0.0.1',
  port: 47821,
  endpoint: 'http://127.0.0.1:47821/mcp',
  token: 'tok_1234567890abcdef',
  protectSecrets: true,
  activeRequests: 0,
  pendingApprovals: 0,
  ...overrides
})

describe('McpSettingsSection', () => {
  let app: App
  let host: HTMLElement
  let statusListener: ((status: McpStatus) => void) | undefined
  const api = {
    getStatus: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    setPermissionMode: vi.fn(),
    setPort: vi.fn(),
    testConnection: vi.fn(),
    getClientSnippets: vi.fn().mockResolvedValue({ success: false, error: 'n/a' }),
    onStatusChange: vi.fn((cb: (status: McpStatus) => void) => {
      statusListener = cb
      return () => {
        statusListener = undefined
      }
    })
  }

  beforeEach(() => {
    Object.values(api).forEach((fn) => (fn as any).mockClear?.())
    api.getStatus.mockResolvedValue({ success: true, data: baseStatus() })
    api.start.mockResolvedValue({ success: true })
    api.setPermissionMode.mockResolvedValue({ success: true })
    api.setPort.mockResolvedValue({ success: false, error: '端口已被占用' })
    vi.stubGlobal('electronAPI', { mcp: api })
    host = document.createElement('div')
    document.body.append(host)
    app = createApp(McpSettingsSection)
    app.use(ElementPlus).use(i18n).use(createPinia()).mount(host)
  })

  afterEach(() => {
    app.unmount()
    host.remove()
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
  })

  it('shows a failed state with the last error and a retry button', async () => {
    await vi.waitFor(() => expect(host.textContent).toContain('启动失败'))
    expect(host.textContent).toContain('端口 47821 已被占用')
    ;(host.querySelector('.mcp-retry') as HTMLButtonElement).click()
    await vi.waitFor(() => expect(api.start).toHaveBeenCalled())
  })

  it('reacts to main-process status changes and unsubscribes on unmount', async () => {
    await vi.waitFor(() => expect(api.onStatusChange).toHaveBeenCalled())
    statusListener?.(baseStatus({ running: true, lastError: undefined }))
    await nextTick()
    expect(host.querySelector('.mcp-status-tag')?.textContent).toContain('运行中')
    expect(host.querySelector('.mcp-test')).not.toBeNull()
    app.unmount()
    expect(statusListener).toBeUndefined()
    app = createApp({ render: () => null })
    app.mount(host)
  })

  it('asks for confirmation and a duration before switching to execute', async () => {
    await vi.waitFor(() => expect(api.getStatus).toHaveBeenCalled())
    const execute = Array.from(host.querySelectorAll('.mcp-permission-group input')).find(
      (input) => (input as HTMLInputElement).value === 'execute'
    ) as HTMLInputElement
    execute.click()
    await nextTick()
    expect(api.setPermissionMode).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(document.body.querySelector('.mcp-confirm-execute')).not.toBeNull())
    ;(document.body.querySelector('.mcp-confirm-execute') as HTMLButtonElement).click()
    await vi.waitFor(() =>
      expect(api.setPermissionMode).toHaveBeenCalledWith('execute', { durationMinutes: 60 })
    )
  })

  it('saves the port and shows backend errors', async () => {
    await vi.waitFor(() => expect(api.getStatus).toHaveBeenCalled())
    const input = host.querySelector('.mcp-port-input input') as HTMLInputElement
    input.value = '48000'
    input.dispatchEvent(new Event('input'))
    input.dispatchEvent(new Event('change'))
    await nextTick()
    ;(host.querySelector('.mcp-port-save') as HTMLButtonElement).click()
    await vi.waitFor(() => expect(api.setPort).toHaveBeenCalledWith(48000))
    await vi.waitFor(() => expect(host.querySelector('.mcp-field-error')?.textContent).toContain('端口已被占用'))
  })
})
