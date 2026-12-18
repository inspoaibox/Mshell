import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick, ref, type App } from 'vue'
import {
  BADGE_INTERVALS,
  dockerBadge,
  isBadgeAcknowledged,
  fail2banBadge,
  securityBadge,
  useTerminalToolBadges
} from './useTerminalToolBadges'
import type { SecuritySummary } from '@/types/security'
import type { Fail2BanOverview } from '@/types/fail2ban'
import type { ToolbarToolId } from '@/utils/terminal-toolbar'

const summary = (overrides: Partial<SecuritySummary> = {}): SecuritySummary => ({
  collectedAt: new Date().toISOString(),
  hostname: 'web',
  selfIp: '203.0.113.9',
  sshPort: 22,
  privileged: true,
  sessions: [],
  connections: [
    { ip: '203.0.113.9', port: 1, localPort: 22 },
    { ip: '198.51.100.7', port: 2, localPort: 22 }
  ],
  failedLastHour: 0,
  warnings: [],
  ...overrides
})

const f2b = (overrides: Partial<Fail2BanOverview> = {}): Fail2BanOverview =>
  ({
    installed: true,
    running: true,
    sshd: { active: true, managedConfig: true, ignoreIps: [], sshPorts: '22' },
    totalCurrentlyBanned: 0,
    ...overrides
  }) as Fail2BanOverview

describe('tool badge rules', () => {
  it('flags untrusted IPs before authentication failures', () => {
    expect(securityBadge(summary(), [])).toEqual({
      type: 'danger',
      count: 1,
      reason: 'untrustedIps',
      value: 1,
      items: ['198.51.100.7']
    })
    expect(securityBadge(summary(), ['198.51.100.0/24'])).toBeUndefined()
    expect(securityBadge(summary({ failedLastHour: 25 }), ['198.51.100.7'])).toMatchObject({
      type: 'warning',
      reason: 'authFailures',
      value: 25
    })
  })

  it('counts only abnormal containers', () => {
    expect(
      dockerBadge([
        { state: 'running', status: 'Up 2 hours' },
        { state: 'exited', status: 'Exited (0) 3 days ago' },
        { state: 'exited', status: 'Exited (137) 2 minutes ago' },
        { state: 'restarting', status: 'Restarting (1) 5 seconds ago' }
      ])
    ).toMatchObject({ type: 'danger', count: 2 })
    expect(dockerBadge([{ state: 'exited', status: 'Exited (0) 1 hour ago' }])).toBeUndefined()
  })

  it('summarizes Fail2Ban state', () => {
    expect(fail2banBadge(f2b({ installed: false }))).toBeUndefined()
    expect(fail2banBadge(f2b({ running: false }))?.reason).toBe('fail2banStopped')
    expect(
      fail2banBadge(f2b({ sshd: { active: false, managedConfig: false, ignoreIps: [], sshPorts: '' } }))
        ?.reason
    ).toBe('sshdOff')
    expect(fail2banBadge(f2b({ totalCurrentlyBanned: 4 }))).toMatchObject({ type: 'info', count: 4 })
    expect(fail2banBadge(f2b())).toBeUndefined()
  })
})

describe('badge acknowledgement', () => {
  it('stays hidden until something new happens', () => {
    const ips = { type: 'danger' as const, reason: 'untrustedIps' as const, value: 1, items: ['1.1.1.1'] }
    expect(isBadgeAcknowledged(ips, undefined)).toBe(false)
    expect(isBadgeAcknowledged(ips, { reason: 'untrustedIps', items: ['1.1.1.1'] })).toBe(true)
    expect(
      isBadgeAcknowledged({ ...ips, items: ['1.1.1.1', '2.2.2.2'] }, { reason: 'untrustedIps', items: ['1.1.1.1'] })
    ).toBe(false)

    const banned = { type: 'info' as const, reason: 'banned' as const, value: 3, count: 3 }
    expect(isBadgeAcknowledged(banned, { reason: 'banned', value: 3 })).toBe(true)
    expect(isBadgeAcknowledged({ ...banned, value: 2 }, { reason: 'banned', value: 3 })).toBe(true)
    expect(isBadgeAcknowledged({ ...banned, value: 5 }, { reason: 'banned', value: 3 })).toBe(false)

    expect(isBadgeAcknowledged({ type: 'warning', reason: 'sshdOff' }, { reason: 'sshdOff' })).toBe(true)
    expect(isBadgeAcknowledged({ type: 'warning', reason: 'sshdOff' }, { reason: 'banned', value: 1 })).toBe(false)
  })
})

describe('useTerminalToolBadges', () => {
  let app: App | undefined
  const listeners: Record<string, Function> = {}
  const getSecurity = vi.fn()
  const dockerOverview = vi.fn()
  const fail2banOverview = vi.fn()

  const mount = (options: { enabled?: boolean; tools?: ToolbarToolId[] } = {}) => {
    const enabled = ref(options.enabled ?? true)
    const tools = ref<ToolbarToolId[]>(options.tools ?? ['monitor', 'file'])
    const connectionId = ref('conn-1')
    let result!: ReturnType<typeof useTerminalToolBadges>
    app = createApp(
      defineComponent({
        setup() {
          result = useTerminalToolBadges({
            connectionId,
            enabled,
            visibleTools: tools,
            hostKey: ref('web:22')
          })
          return () => null
        }
      })
    )
    app.mount(document.createElement('div'))
    return { result, enabled, tools, connectionId }
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    localStorage.clear()
    getSecurity.mockResolvedValue({ success: true, data: summary() })
    const on = (name: string) => (callback: Function) => {
      listeners[name] = callback
      return () => delete listeners[name]
    }
    vi.stubGlobal('electronAPI', {
      sftp: {
        onStarted: on('started'),
        onComplete: on('complete'),
        onError: on('error'),
        onPaused: on('paused'),
        onCancelled: on('cancelled')
      },
      serverMonitor: { getSecurity },
      docker: { getOverview: dockerOverview },
      fail2ban: { getOverview: fail2banOverview }
    })
  })

  afterEach(() => {
    app?.unmount()
    app = undefined
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('counts active transfers of this connection from SFTP events', async () => {
    const { result } = mount({ enabled: false })
    listeners.started('t1', { connectionId: 'conn-1' })
    listeners.started('t2', { connectionId: 'conn-1' })
    listeners.started('t3', { connectionId: 'other' })
    expect(result.badges.file).toMatchObject({ count: 2, reason: 'transfers' })
    listeners.complete('t1')
    listeners.cancelled('t2')
    expect(result.badges.file).toBeUndefined()
  })

  it('polls only visible tools while enabled and stops when disabled', async () => {
    const { result, enabled, tools } = mount()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(getSecurity).toHaveBeenCalledTimes(1)
    expect(dockerOverview).not.toHaveBeenCalled()
    expect(result.badges.monitor).toMatchObject({ type: 'danger', count: 1 })

    await vi.advanceTimersByTimeAsync(BADGE_INTERVALS.monitor)
    expect(getSecurity).toHaveBeenCalledTimes(2)

    enabled.value = false
    await nextTick()
    await vi.advanceTimersByTimeAsync(BADGE_INTERVALS.monitor * 3)
    expect(getSecurity).toHaveBeenCalledTimes(2)

    enabled.value = true
    await nextTick()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(getSecurity).toHaveBeenCalledTimes(3)

    tools.value = ['file']
    await nextTick()
    expect(result.badges.monitor).toBeUndefined()
  })

  it('hides an acknowledged badge until a new untrusted IP appears, across restarts', async () => {
    const { result } = mount()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(result.badges.monitor?.count).toBe(1)

    result.acknowledge('monitor')
    expect(result.badges.monitor).toBeUndefined()

    // 重新挂载（模拟重启）后仍保持已查看
    app!.unmount()
    const remounted = mount()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(remounted.result.badges.monitor).toBeUndefined()

    getSecurity.mockResolvedValue({
      success: true,
      data: summary({
        connections: [
          { ip: '203.0.113.9', port: 1, localPort: 22 },
          { ip: '198.51.100.7', port: 2, localPort: 22 },
          { ip: '192.0.2.99', port: 3, localPort: 22 }
        ]
      })
    })
    remounted.result.refresh('monitor')
    await vi.advanceTimersByTimeAsync(0)
    expect(remounted.result.badges.monitor?.count).toBe(2)
  })

  it('treats updates while the panel is open as seen and never hides transfers', async () => {
    let open = true
    const enabled = ref(true)
    let result!: ReturnType<typeof useTerminalToolBadges>
    app = createApp(
      defineComponent({
        setup() {
          result = useTerminalToolBadges({
            connectionId: ref('conn-1'),
            enabled,
            visibleTools: ref<ToolbarToolId[]>(['monitor', 'file']),
            hostKey: ref('web:22'),
            isToolOpen: (tool) => open && tool === 'monitor'
          })
          return () => null
        }
      })
    )
    app.mount(document.createElement('div'))
    await vi.advanceTimersByTimeAsync(5_000)
    expect(result.badges.monitor).toBeUndefined()
    open = false

    listeners.started('t1', { connectionId: 'conn-1' })
    result.acknowledge('file')
    expect(result.badges.file?.count).toBe(1)
  })

  it('clears a badge when the check fails instead of showing stale data', async () => {
    const { result } = mount()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(result.badges.monitor).toBeDefined()
    getSecurity.mockResolvedValueOnce({ success: false, error: 'boom' })
    result.refresh('monitor')
    await vi.advanceTimersByTimeAsync(0)
    expect(result.badges.monitor).toBeUndefined()
  })
})
