import { ipcMain } from 'electron'
import * as os from 'node:os'
import type { AgentMcpPermissionMode } from '../utils/app-settings'
import { mcpServerManager } from '../managers/MCPServerManager'
import { buildMcpClientSnippets, writeMcpClientConfig } from '../utils/mcp-client-config'
import type { McpApprovalDecisionOptions, McpClientKind } from '../../src/types/mcp'

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error))

const clientConfigInput = () => {
  const status = mcpServerManager.getStatus()
  return {
    endpoint: status.endpoint,
    token: status.token,
    platform: process.platform,
    homeDir: os.homedir()
  }
}

export function registerMCPHandlers() {
  ipcMain.handle('mcp:getStatus', async () => {
    return { success: true, data: mcpServerManager.getStatus() }
  })

  // 启用；已启用但未运行（如端口被占用）时重新尝试启动
  ipcMain.handle('mcp:start', async () => {
    return mcpServerManager.setEnabled(true)
  })

  ipcMain.handle('mcp:stop', async () => {
    return mcpServerManager.setEnabled(false)
  })

  ipcMain.handle('mcp:setWriteEnabled', async (_event, enabled: boolean) => {
    return mcpServerManager.setWriteEnabled(enabled === true)
  })

  ipcMain.handle(
    'mcp:setPermissionMode',
    async (_event, mode: AgentMcpPermissionMode, options?: { durationMinutes?: number }) => {
      const durationMinutes =
        options && typeof options === 'object' && options.durationMinutes !== undefined
          ? options.durationMinutes
          : undefined
      return mcpServerManager.setPermissionMode(
        mode,
        durationMinutes !== undefined ? { durationMinutes } : {}
      )
    }
  )

  ipcMain.handle(
    'mcp:resolveApproval',
    async (_event, approvalId: string, approved: boolean, options?: McpApprovalDecisionOptions) => ({
      success: mcpServerManager.resolveApproval(
        String(approvalId || ''),
        approved === true,
        options && typeof options === 'object'
          ? {
              rememberForSession: options.rememberForSession === true,
              reason: typeof options.reason === 'string' ? options.reason : undefined
            }
          : undefined
      )
    })
  )

  ipcMain.handle('mcp:regenerateToken', async () => {
    return mcpServerManager.regenerateToken()
  })

  ipcMain.handle('mcp:setPort', async (_event, port: number) => {
    return mcpServerManager.setPort(Number(port))
  })

  ipcMain.handle('mcp:setProtectSecrets', async (_event, enabled: boolean) => {
    return mcpServerManager.setProtectSecrets(enabled === true)
  })

  ipcMain.handle('mcp:testConnection', async () => {
    return mcpServerManager.testConnection()
  })

  ipcMain.handle('mcp:getActivity', async () => {
    return { success: true, data: mcpServerManager.getActivity() }
  })

  ipcMain.handle('mcp:clearActivity', async () => {
    mcpServerManager.clearActivity()
    return { success: true }
  })

  ipcMain.handle('mcp:getClients', async () => {
    return { success: true, data: mcpServerManager.getClients() }
  })

  ipcMain.handle('mcp:getClientSnippets', async () => {
    try {
      return { success: true, data: buildMcpClientSnippets(clientConfigInput()) }
    } catch (error) {
      return { success: false, error: errorMessage(error) }
    }
  })

  ipcMain.handle(
    'mcp:writeClientConfig',
    async (_event, client: McpClientKind, options?: { dryRun?: boolean }) => {
      if (client !== 'claude' && client !== 'codex' && client !== 'cursor') {
        return { success: false, error: '不支持的客户端类型' }
      }
      try {
        const data = await writeMcpClientConfig(client, clientConfigInput(), {
          dryRun: options?.dryRun === true
        })
        return { success: true, data }
      } catch (error) {
        return { success: false, error: errorMessage(error) }
      }
    }
  )

  // 兼容旧调用：与 getStatus 相同
  ipcMain.handle('mcp:getConfig', async () => {
    return { success: true, data: mcpServerManager.getStatus() }
  })
}
