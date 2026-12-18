import { onUnmounted, reactive, watch, type Ref } from 'vue'
import type { DockerContainer } from '@/types/docker'
import type { Fail2BanOverview } from '@/types/fail2ban'
import type { SecuritySummary } from '@/types/security'
import { collectSourceIps, loadTrustRules } from '@/utils/security-trust'
import type { ToolbarToolId } from '@/utils/terminal-toolbar'

export type ToolBadgeType = 'danger' | 'warning' | 'info'

export type ToolBadgeReason =
  | 'untrustedIps'
  | 'authFailures'
  | 'abnormalContainers'
  | 'fail2banStopped'
  | 'sshdOff'
  | 'banned'
  | 'transfers'

export interface ToolBadge {
  type: ToolBadgeType
  /** 有数字时显示数字，否则显示圆点 */
  count?: number
  /** 提示文字的 locale key：toolbar.badges.<reason>，参数 { count } */
  reason: ToolBadgeReason
  value?: number
  /** 构成角标的具体对象（非信任 IP、异常容器），用于判断是否出现了新的情况 */
  items?: string[]
}

/** 用户打开面板时“已查看”的角标快照 */
export interface ToolBadgeAck {
  reason: ToolBadgeReason
  value?: number
  items?: string[]
}

/**
 * 已查看的角标是否仍覆盖当前情况：
 * - 有具体对象时：没有出现新的 IP / 容器
 * - 计数类（封禁数、认证失败）：数值没有增加
 * - 状态类（服务未运行、SSH 防护未启用）：原因相同即可
 */
export const isBadgeAcknowledged = (badge: ToolBadge, ack: ToolBadgeAck | undefined): boolean => {
  if (!ack || ack.reason !== badge.reason) return false
  if (badge.items) return badge.items.every((item) => ack.items?.includes(item))
  if (badge.value !== undefined) return ack.value !== undefined && badge.value <= ack.value
  return true
}

const ACK_STORAGE_KEY = 'mshell-toolbar-badge-acks'
type AckStore = Record<string, Partial<Record<ToolbarToolId, ToolBadgeAck>>>

const readAcks = (): AckStore => {
  try {
    const parsed = JSON.parse(localStorage.getItem(ACK_STORAGE_KEY) || '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

const writeAcks = (store: AckStore) => {
  try {
    // 只保留最近 200 台服务器
    const keys = Object.keys(store)
    for (const key of keys.slice(0, Math.max(0, keys.length - 200))) delete store[key]
    localStorage.setItem(ACK_STORAGE_KEY, JSON.stringify(store))
  } catch {}
}

type PolledTool = 'monitor' | 'docker' | 'fail2ban'

/** 后台检测间隔：安全信息较轻量，Docker/Fail2Ban 检测脚本较重，频率更低 */
export const BADGE_INTERVALS: Record<PolledTool, number> = {
  monitor: 60_000,
  docker: 120_000,
  fail2ban: 180_000
}
const FIRST_DELAYS: Record<PolledTool, number> = { monitor: 2_000, docker: 6_000, fail2ban: 10_000 }

export const securityBadge = (summary: SecuritySummary, rules: string[]): ToolBadge | undefined => {
  const untrusted = collectSourceIps(summary, rules).filter((source) => source.level === 'untrusted')
  if (untrusted.length) {
    return {
      type: 'danger',
      count: untrusted.length,
      reason: 'untrustedIps',
      value: untrusted.length,
      items: untrusted.map((source) => source.ip).sort()
    }
  }
  if ((summary.failedLastHour ?? 0) >= 10) {
    return { type: 'warning', reason: 'authFailures', value: summary.failedLastHour ?? 0 }
  }
  return undefined
}

/** 异常容器：正在重启、已损坏，或以非 0 退出码退出 */
export const isAbnormalContainer = (container: Pick<DockerContainer, 'state' | 'status'>) => {
  const state = container.state.toLowerCase()
  if (state === 'restarting' || state === 'dead') return true
  return state === 'exited' && !/^Exited \(0\)/i.test(container.status)
}

export const dockerBadge = (
  containers: Array<Pick<DockerContainer, 'state' | 'status'> & { id?: string; name?: string }>
) => {
  const abnormal = containers.filter(isAbnormalContainer)
  if (!abnormal.length) return undefined
  return {
    type: 'danger',
    count: abnormal.length,
    reason: 'abnormalContainers',
    value: abnormal.length,
    // 同一容器再次异常退出（状态文字变化）也算新情况
    items: abnormal.map((item) => `${item.id || item.name || ''}|${item.status}`).sort()
  } as ToolBadge
}

export const fail2banBadge = (overview: Fail2BanOverview): ToolBadge | undefined => {
  if (!overview.installed) return undefined
  if (!overview.running) return { type: 'warning', reason: 'fail2banStopped' }
  if (!overview.sshd?.active) return { type: 'warning', reason: 'sshdOff' }
  if (overview.totalCurrentlyBanned > 0) {
    return {
      type: 'info',
      count: overview.totalCurrentlyBanned,
      reason: 'banned',
      value: overview.totalCurrentlyBanned
    }
  }
  return undefined
}

export const transferBadge = (count: number): ToolBadge | undefined =>
  count > 0 ? { type: 'info', count, reason: 'transfers', value: count } : undefined

/**
 * 终端工具栏的状态角标。
 * - 文件传输：监听 SFTP 事件，实时统计当前连接的进行中任务。
 * - 监控 / Docker / Fail2Ban：仅在标签可见、已连接且对应工具显示在工具栏时后台低频检测。
 */
export function useTerminalToolBadges(options: {
  connectionId: Ref<string>
  /** 当前标签可见、已连接且开启了角标 */
  enabled: Ref<boolean>
  visibleTools: Ref<ToolbarToolId[]>
  hostKey: Ref<string | undefined>
  /** 对应面板当前是否打开：打开期间的新情况直接视为已查看 */
  isToolOpen?: (tool: ToolbarToolId) => boolean
}) {
  // 检测得到的原始角标；badges 是去掉“已查看”后实际显示的角标
  const rawBadges: Partial<Record<ToolbarToolId, ToolBadge>> = {}
  const badges = reactive<Partial<Record<ToolbarToolId, ToolBadge>>>({})
  const ackKey = () => options.hostKey.value || options.connectionId.value
  const syncBadge = (tool: ToolbarToolId) => {
    const badge = rawBadges[tool]
    const ack = readAcks()[ackKey()]?.[tool]
    if (badge && !isBadgeAcknowledged(badge, ack)) badges[tool] = badge
    else delete badges[tool]
  }
  const setBadge = (tool: ToolbarToolId, badge: ToolBadge | undefined) => {
    if (badge) rawBadges[tool] = badge
    else delete rawBadges[tool]
    if (badge && tool !== 'file' && options.isToolOpen?.(tool)) acknowledge(tool)
    else syncBadge(tool)
  }
  const timers: Partial<Record<PolledTool, ReturnType<typeof setTimeout>>> = {}
  const running = new Set<PolledTool>()
  let generation = 0
  let disposed = false

  // 文件传输：taskId → connectionId
  const transfers = new Map<string, string>()
  const updateTransferBadge = () => {
    const count = [...transfers.values()].filter((id) => id === options.connectionId.value).length
    setBadge('file', transferBadge(count))
  }
  const finishTransfer = (taskId: string) => {
    if (transfers.delete(taskId)) updateTransferBadge()
  }
  const sftp = window.electronAPI?.sftp
  const unsubscribers = [
    sftp?.onStarted?.((taskId, record) => {
      if (record?.connectionId) {
        transfers.set(taskId, record.connectionId)
        updateTransferBadge()
      }
    }),
    sftp?.onComplete?.(finishTransfer),
    sftp?.onError?.((taskId) => finishTransfer(taskId)),
    sftp?.onPaused?.(finishTransfer),
    sftp?.onCancelled?.(finishTransfer)
  ].filter((item): item is () => void => typeof item === 'function')

  const fetchers: Record<PolledTool, (id: string) => Promise<ToolBadge | undefined>> = {
    monitor: async (id) => {
      const result = await window.electronAPI.serverMonitor?.getSecurity(id)
      if (!result?.success || !result.data) throw new Error(result?.error)
      return securityBadge(result.data, loadTrustRules(options.hostKey.value || id))
    },
    docker: async (id) => {
      const result = await window.electronAPI.docker.getOverview(id)
      if (!result.success || !result.data) throw new Error(result.error)
      if (!result.data.environment.socketAccessible) return undefined
      return dockerBadge(result.data.containers)
    },
    fail2ban: async (id) => {
      const result = await window.electronAPI.fail2ban.getOverview(id)
      if (!result.success || !result.data) throw new Error(result.error)
      return fail2banBadge(result.data)
    }
  }

  const shouldPoll = (tool: PolledTool) =>
    !disposed && options.enabled.value && options.visibleTools.value.includes(tool)

  const schedule = (tool: PolledTool, delay: number) => {
    clearTimeout(timers[tool])
    timers[tool] = undefined
    if (!shouldPoll(tool)) return
    timers[tool] = setTimeout(() => void refresh(tool), delay)
  }

  const refresh = async (tool: PolledTool) => {
    clearTimeout(timers[tool])
    timers[tool] = undefined
    if (!shouldPoll(tool) || running.has(tool)) return
    const id = options.connectionId.value
    const version = generation
    running.add(tool)
    try {
      const badge = await fetchers[tool](id)
      if (version !== generation || id !== options.connectionId.value) return
      setBadge(tool, badge)
    } catch {
      // 检测失败时不显示角标，避免误报
      if (version === generation) setBadge(tool, undefined)
    } finally {
      running.delete(tool)
      if (version === generation) schedule(tool, BADGE_INTERVALS[tool])
    }
  }

  const stopAll = () => {
    for (const tool of Object.keys(BADGE_INTERVALS) as PolledTool[]) {
      clearTimeout(timers[tool])
      timers[tool] = undefined
    }
  }

  watch(
    () => [options.enabled.value, options.visibleTools.value.join(',')] as const,
    () => {
      for (const tool of Object.keys(BADGE_INTERVALS) as PolledTool[]) {
        if (!options.visibleTools.value.includes(tool)) setBadge(tool, undefined)
        if (shouldPoll(tool)) {
          if (!timers[tool] && !running.has(tool)) schedule(tool, FIRST_DELAYS[tool])
        } else {
          clearTimeout(timers[tool])
          timers[tool] = undefined
          // 进行中的检测结束后不会再重新计时
        }
      }
    },
    { immediate: true }
  )

  watch(options.connectionId, () => {
    generation++
    stopAll()
    running.clear()
    for (const tool of Object.keys(BADGE_INTERVALS) as PolledTool[]) setBadge(tool, undefined)
    updateTransferBadge()
    for (const tool of Object.keys(BADGE_INTERVALS) as PolledTool[]) schedule(tool, FIRST_DELAYS[tool])
  })

  onUnmounted(() => {
    disposed = true
    generation++
    stopAll()
    unsubscribers.forEach((unsubscribe) => unsubscribe())
  })

  /**
   * 打开面板即视为已查看：隐藏当前角标，直到出现新的情况。
   * 文件传输角标表示进行中的任务，不参与“已查看”。
   */
  function acknowledge(tool: ToolbarToolId) {
    if (tool === 'file') return
    const badge = rawBadges[tool]
    if (!badge) return
    const store = readAcks()
    const key = ackKey()
    store[key] = { ...store[key], [tool]: { reason: badge.reason, value: badge.value, items: badge.items } }
    writeAcks(store)
    syncBadge(tool)
  }

  return {
    badges,
    acknowledge,
    /** 关闭对应面板后立即重新检测（面板里可能刚做了修改） */
    refresh: (tool: ToolbarToolId) => {
      if (tool === 'monitor' || tool === 'docker' || tool === 'fail2ban') void refresh(tool)
    }
  }
}
