/**
 * 备份与 Agent/MCP 本机安全配置的边界：
 * - 导出：不包含 MCP 访问令牌；
 * - 恢复：完全忽略 agentMcp（权限模式、令牌、端口都是本机配置），
 *   避免从其它机器的备份静默切到执行模式或替换令牌。
 */
export function stripAgentMcpTokenForBackup<T extends Record<string, any>>(settings: T): T {
  if (!settings || typeof settings !== 'object' || !settings.agentMcp) return settings
  const { token: _ignoredToken, ...agentMcp } = settings.agentMcp
  return { ...settings, agentMcp }
}

export function stripAgentMcpForRestore<T extends Record<string, any>>(settings: T): Omit<T, 'agentMcp'> {
  const { agentMcp: _ignoredAgentMcp, ...rest } = settings || ({} as T)
  return rest
}
