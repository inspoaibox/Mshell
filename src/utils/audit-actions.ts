/**
 * 审计日志操作名的安全翻译。
 * 操作名本身带点（如 session.create / mcp.tool_call），vue-i18n 会把点当成路径分隔符，
 * 因此不能直接 t(`audit.actions.${action}`)；这里通过 tm() 取出整个对象再按键查找。
 */

type Translate = (key: string, ...args: any[]) => string
type TranslateMessages = (key: string) => unknown
type ResolveMessage = (message: any) => string

export interface AuditLabelI18n {
  t: Translate
  te: (key: string) => boolean
  tm: TranslateMessages
  rt: ResolveMessage
}

export const AUDIT_TYPE_PREFIXES: Record<string, string[]> = {
  connection: ['session.'],
  command: ['command.'],
  file_transfer: ['file.'],
  authentication: ['auth.'],
  mcp: ['mcp.']
}

export const isMcpAuditAction = (action: string | undefined | null) =>
  typeof action === 'string' && action.startsWith('mcp.')

export function matchesAuditType(action: string | undefined | null, type: string): boolean {
  if (!type) return true
  const prefixes = AUDIT_TYPE_PREFIXES[type]
  if (!prefixes) return action === type
  return typeof action === 'string' && prefixes.some((prefix) => action.startsWith(prefix))
}

/** mcp.tool_call → "tool call"，用于未登记的新操作 */
export function humanizeAction(action: string): string {
  const rest = action.includes('.') ? action.slice(action.indexOf('.') + 1) : action
  return rest.replace(/[._-]+/g, ' ').trim() || action
}

export function getAuditActionLabel(action: string, i18n: AuditLabelI18n): string {
  if (!action) return ''
  if (isMcpAuditAction(action)) {
    const sub = action.slice(4).replace(/\./g, '_')
    const key = `agentMcp.auditActions.${sub}`
    if (sub && i18n.te(key)) return i18n.t(key)
    return i18n.t('agentMcp.auditActions.fallback', { name: humanizeAction(action) })
  }

  try {
    const messages = i18n.tm('audit.actions') as Record<string, unknown> | undefined
    const message = messages && typeof messages === 'object' ? messages[action] : undefined
    if (message !== undefined && message !== null) {
      return typeof message === 'string' ? message : i18n.rt(message)
    }
  } catch {
    // 回退到原始操作名
  }
  return action
}
