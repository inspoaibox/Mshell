import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'
import ElementPlus from 'element-plus'
import i18n from '@/i18n'
import McpApprovalDialog from './McpApprovalDialog.vue'
import type { McpApprovalRequest } from '@/types/mcp'

const makeRequest = (overrides: Partial<McpApprovalRequest> = {}): McpApprovalRequest => {
  const now = Date.now()
  return {
    approvalId: 'approval-1',
    tool: 'execute_command',
    connectionId: 'conn-1',
    target: { host: '10.0.0.2', port: 22, username: 'root', sessionName: 'prod-web' },
    summary: 'systemctl restart nginx',
    content: 'systemctl restart nginx',
    requestedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 120_000).toISOString(),
    warnings: [],
    dangers: [],
    queueLength: 1,
    clientName: 'claude-code',
    ...overrides
  }
}

const flush = async () => {
  await nextTick()
  await nextTick()
}

const findButton = (selector: string) =>
  document.body.querySelector(selector) as HTMLButtonElement | null

describe('McpApprovalDialog', () => {
  let app: App | null = null
  let host: HTMLElement
  const request = ref<McpApprovalRequest | null>(null)
  const decide = vi.fn()

  const mount = (props: Record<string, unknown> = {}) => {
    host = document.createElement('div')
    document.body.append(host)
    app = createApp({
      render: () =>
        h(McpApprovalDialog, {
          request: request.value,
          localQueueLength: 1,
          pendingApprovals: 0,
          onDecide: decide,
          ...props
        })
    })
    app.use(ElementPlus).use(i18n).mount(host)
  }

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: false })
    decide.mockReset()
    request.value = makeRequest()
  })

  afterEach(() => {
    app?.unmount()
    app = null
    host.remove()
    document.body.innerHTML = ''
    vi.useRealTimers()
  })

  it('shows target, client, countdown and queue indicator', async () => {
    request.value = makeRequest({ queueLength: 3 })
    mount({ pendingApprovals: 2 })
    await flush()
    const text = document.body.textContent || ''
    expect(text).toContain('prod-web')
    expect(text).toContain('root@10.0.0.2:22')
    expect(text).toContain('claude-code')
    expect(text).toContain('120 秒后自动拒绝')
    expect(text).toContain('另有 2 个请求等待确认')

    vi.advanceTimersByTime(10_000)
    await flush()
    expect(document.body.textContent).toContain('110 秒后自动拒绝')
  })

  it('keeps the allow button disabled for the first 1.5 seconds', async () => {
    mount()
    await flush()
    const allow = findButton('.mcp-allow')!
    expect(allow.disabled).toBe(true)
    expect(allow.textContent).toContain('允许（')
    allow.click()
    expect(decide).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1600)
    await flush()
    expect(findButton('.mcp-allow')!.disabled).toBe(false)
    findButton('.mcp-allow')!.click()
    expect(decide).toHaveBeenCalledWith(true, {})
  })

  it('does not approve on Enter and denies on Escape', async () => {
    mount()
    await flush()
    vi.advanceTimersByTime(2000)
    await flush()
    const allow = findButton('.mcp-allow')!
    allow.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(decide).not.toHaveBeenCalled()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(decide).toHaveBeenCalledWith(false, {})
  })

  it('passes remember and deny reason options', async () => {
    mount()
    await flush()
    const checkbox = document.body.querySelector('.mcp-remember input') as HTMLInputElement
    checkbox.click()
    const reason = document.body.querySelector('.mcp-deny-reason input') as HTMLInputElement
    reason.value = '  不允许重启  '
    reason.dispatchEvent(new Event('input'))
    await flush()
    findButton('.mcp-deny')!.click()
    expect(decide).toHaveBeenCalledWith(false, { rememberForSession: true, reason: '不允许重启' })

    vi.advanceTimersByTime(2000)
    await flush()
    findButton('.mcp-allow')!.click()
    expect(decide).toHaveBeenLastCalledWith(true, { rememberForSession: true })
  })

  it('renders invisible characters, dangers and warnings visibly', async () => {
    request.value = makeRequest({
      content: 'echo ok\u202E; rm -rf /',
      dangers: ['rm -rf 删除根目录'],
      warnings: ['包含双向控制符']
    })
    mount()
    await flush()
    const text = document.body.textContent || ''
    expect(text).toContain('⟨U+202E⟩')
    expect(document.body.querySelector('.mcp-invisible')).not.toBeNull()
    expect(text).toContain('rm -rf 删除根目录')
    expect(text).toContain('包含双向控制符')
    expect(text).toContain('1 个不可见或控制字符')
    expect(document.body.querySelector('.mcp-approval-dangers.el-alert--error')).not.toBeNull()
  })

  it('shows a diff for write_remote_file and the new-file notice', async () => {
    request.value = makeRequest({
      tool: 'write_remote_file',
      summary: '/etc/app.conf',
      content: 'a=1\nb=3\n',
      previousContent: 'a=1\nb=2\n'
    })
    mount()
    await flush()
    expect(document.body.querySelectorAll('.mcp-code-line.is-add').length).toBe(1)
    expect(document.body.querySelectorAll('.mcp-code-line.is-remove').length).toBe(1)
    expect(document.body.textContent).toContain('+1 行 / -1 行')

    request.value = makeRequest({
      approvalId: 'approval-2',
      tool: 'write_remote_file',
      content: 'new\n',
      previousContent: undefined
    })
    app!.unmount()
    host.remove()
    mount()
    await flush()
    expect(document.body.textContent).toContain('原文件不存在（新建）')
  })
})
