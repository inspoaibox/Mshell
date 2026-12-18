import type { McpStatus } from '@/types/mcp'

export type McpStatusState = 'running' | 'failed' | 'stopped'

/** 启用且运行 → running；启用但未运行 → failed；未启用 → stopped */
export function getMcpStatusState(
  status: Pick<McpStatus, 'enabled' | 'running'> | null | undefined
): McpStatusState {
  if (!status?.enabled) return 'stopped'
  return status.running ? 'running' : 'failed'
}

/** 限时执行剩余时间：1:02:03 / 12:34；无期限或已过期返回空串 */
export function formatRemaining(until: string | undefined, now = Date.now()): string {
  if (!until) return ''
  const end = new Date(until).getTime()
  if (!Number.isFinite(end)) return ''
  const totalSeconds = Math.max(0, Math.floor((end - now) / 1000))
  if (totalSeconds <= 0) return ''
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const pad = (value: number) => String(value).padStart(2, '0')
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`
}
