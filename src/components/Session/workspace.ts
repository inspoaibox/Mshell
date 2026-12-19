import type { Tab } from '@/stores/app'
import type { SessionConfig } from '@/types/session'

export const statusKeys = {
  connecting: 'session.connecting',
  connected: 'session.connected',
  disconnected: 'session.disconnected',
  error: 'session.connectionFailed',
  reconnecting: 'session.reconnecting',
  open: 'workspace.opened',
  idle: 'workspace.idle'
} as const
export type HostState = keyof typeof statusKeys

// Multiple tabs can point to the same saved host. One live session takes precedence.
export function hostStates(tabs: Tab[]) {
  const states = new Map<string, HostState>()
  for (const tab of tabs) {
    if (states.get(tab.session.id) !== 'connected') {
      states.set(tab.session.id, tab.status ?? 'open')
    }
  }
  return states
}

export function matchesHost(host: SessionConfig, search: string, group?: string) {
  return (
    !search ||
    [
      host.name,
      host.host,
      host.username,
      host.provider,
      host.region,
      host.notes,
      host.type || 'ssh',
      group
    ].some((value) => value?.toLowerCase().includes(search))
  )
}
