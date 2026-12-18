import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick, ref, type App } from 'vue'
import {
  BADGE_INTERVALS,
  dockerBadge,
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
      value: 1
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
