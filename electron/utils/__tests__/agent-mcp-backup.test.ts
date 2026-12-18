import { describe, expect, it } from 'vitest'
import { stripAgentMcpForRestore, stripAgentMcpTokenForBackup } from '../agent-mcp-backup'

describe('backup handling of Agent MCP settings', () => {
  const settings = {
    general: { language: 'zh-CN' },
    agentMcp: { enabled: true, permissionMode: 'execute', port: 40000, token: 'secret-token' }
  }

  it('never restores agentMcp from a backup', () => {
    const restored = stripAgentMcpForRestore(settings)
    expect(restored).toEqual({ general: { language: 'zh-CN' } })
    expect(restored).not.toHaveProperty('agentMcp')
  })

  it('exports settings without the MCP token and without mutating the source', () => {
    const exported = stripAgentMcpTokenForBackup(settings)
    expect(exported.agentMcp).toEqual({ enabled: true, permissionMode: 'execute', port: 40000 })
    expect(exported.general).toEqual({ language: 'zh-CN' })
    expect(settings.agentMcp.token).toBe('secret-token')
  })
})
