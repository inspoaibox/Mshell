import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import ElementPlus from 'element-plus'
import i18n from '@/i18n'
import StatusBar from './StatusBar.vue'
import type { McpStatus } from '@/types/mcp'

const status = (overrides: Partial<McpStatus> = {}): McpStatus => ({
  enabled: true,
  permissionMode: 'query',
  allowWriteEnabled: false,
  running: true,
  host: '127.0.0.1',
  port: 47821,
  endpoint: 'http://127.0.0.1:47821/mcp',
  token: 'secret',
  protectSecrets: true,
  activeRequests: 0,
  pendingApprovals: 0,
  ...overrides
})

describe('StatusBar MCP chip', () => {
  let app: App | null = null
  let host: HTMLElement
  const onOpen = vi.fn()

  const mount = (mcpStatus: McpStatus | null) => {
    host = document.createElement('div')
    document.body.append(host)
    app = createApp({ render: () => h(StatusBar, { mcpStatus, onOpenMcpSettings: onOpen }) })
    app.use(ElementPlus).use(i18n).mount(host)
  }

  beforeEach(() => {
    vi.stubGlobal('electronAPI', { app: { getVersion: vi.fn().mockResolvedValue('1.2.3') } })
  })

  afterEach(() => {
    app?.unmount()
    app = null
    host.remove()
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('renders nothing when the service is disabled', async () => {
    mount(status({ enabled: false, running: false }))
    await nextTick()
    expect(host.querySelector('.mcp-chip')).toBeNull()
    app?.unmount()
    host.remove()
    mount(null)
    await nextTick()
    expect(host.querySelector('.mcp-chip')).toBeNull()
  })

  it('shows the permission mode for a running service', async () => {
    mount(status({ permissionMode: 'confirm' }))
    await nextTick()
    const chip = host.querySelector('.mcp-chip')!
    expect(chip.textContent).toContain('Agent · 确认')
    expect(chip.classList.contains('mcp-chip--confirm')).toBe(true)
    expect(chip.querySelector('.mcp-chip-badge')).toBeNull()
  })

  it('highlights execute mode with the remaining time', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    mount(
      status({ permissionMode: 'execute', executeUntil: new Date('2026-01-01T00:30:00Z').toISOString() })
    )
    await nextTick()
    const chip = host.querySelector('.mcp-chip')!
    expect(chip.classList.contains('mcp-chip--execute')).toBe(true)
    expect(chip.textContent).toContain('Agent · 执行')
    expect(chip.textContent).toContain('30:00')
    vi.advanceTimersByTime(61_000)
    await nextTick()
    expect(host.querySelector('.mcp-chip')!.textContent).toContain('28:59')
  })

  it('shows a badge for pending approvals and an error tone when not running', async () => {
    mount(status({ running: false, pendingApprovals: 2, lastError: 'EADDRINUSE' }))
    await nextTick()
    const chip = host.querySelector('.mcp-chip')!
    expect(chip.classList.contains('mcp-chip--error')).toBe(true)
    expect(chip.querySelector('.mcp-chip-badge')?.textContent).toBe('2')
  })
})
