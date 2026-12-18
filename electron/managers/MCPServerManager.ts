import { createHash, timingSafeEqual, randomBytes, randomUUID, webcrypto } from 'node:crypto'
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type Server,
  type ServerResponse
} from 'node:http'
import { app, BrowserWindow, Notification } from 'electron'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import * as z from 'zod/v4'
import { auditLogManager, AuditAction } from './AuditLogManager'
import { sshConnectionManager, type SSHConnection } from './SSHConnectionManager'
import { sftpManager } from './SFTPManager'
import { portManager } from './PortManager'
import { firewallManager } from './FirewallManager'
import { fail2banManager } from './Fail2BanManager'
import { serverSecurityManager } from './ServerSecurityManager'
import { dockerManager } from './DockerManager'
import {
  appSettingsManager,
  type AgentMcpPermissionMode,
  type AgentMcpSettings
} from '../utils/app-settings'
import { logger } from '../utils/logger'
import {
  buildMcpDatabaseDiscoveryCommand,
  buildMcpDatabaseQuery,
  classifyMcpDatabaseError,
  parseMcpDatabaseDiscovery
} from '../utils/mcp-database-query'
import {
  MCP_READ_ONLY_QUERY_PROGRAMS,
  parseMcpReadOnlyCommand
} from '../utils/mcp-readonly-command'
import {
  normalizeRemotePath,
  REDACTION_NOTE,
  redactSecrets,
  SENSITIVE_PATH_HINT,
  sensitivePathReason
} from '../utils/mcp-sensitive'
import { analyzeApprovalWarnings, detectApprovalDangers } from '../utils/mcp-approval-analysis'
import { McpActivityLog, summarizeForActivity } from '../utils/mcp-activity'
import { KeyedConcurrencyLimiter } from '../utils/mcp-concurrency'
import {
  buildCoreMonitorCommand,
  calculateCoreMetrics,
  DISK_MONITOR_COMMAND,
  parseCoreSample,
  parseDiskMetrics
} from '../utils/monitor-sampling'
import type {
  McpActivityEntry,
  McpActivityStatus,
  McpApprovalClosed,
  McpApprovalDecisionOptions,
  McpApprovalRequest,
  McpApprovalTarget,
  McpClientInfo,
  McpStatus,
  McpTestResult
} from '../../src/types/mcp'

export type { McpApprovalClosed, McpApprovalRequest, McpApprovalTarget }
/** @deprecated 使用 McpStatus */
export type McpServerStatus = McpStatus

// Electron's main-process Node runtime may not expose Web Crypto globally,
// while the MCP Streamable HTTP transport expects the Web Crypto global.
export function ensureMcpWebCrypto(): void {
  if (typeof globalThis.crypto !== 'undefined') return

  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: webcrypto
  })
}

ensureMcpWebCrypto()

const MCP_PATH = '/mcp'
const MCP_PROTOCOL_VERSION = '2025-06-18'
const SELF_TEST_HEADER = 'x-mshell-self-test'
const SELF_TEST_CLIENT_NAME = 'MShell 自检'
const DEFAULT_MAX_READ_BYTES = 1024 * 1024
const MAX_LIST_ENTRIES = 2000
const MAX_REQUEST_BYTES = 2 * 1024 * 1024
const DEFAULT_QUERY_TIMEOUT_MS = 10_000
const MAX_QUERY_TIMEOUT_MS = 20_000
const DATABASE_DISCOVERY_TIMEOUT_MS = 45_000
const MAX_QUERY_OUTPUT_BYTES = 64 * 1024
const MAX_QUERY_CAPTURE_BYTES = 256 * 1024
const MAX_WRITE_FILE_BYTES = 1024 * 1024
const DEFAULT_COMMAND_TIMEOUT_MS = 20_000
const MAX_COMMAND_TIMEOUT_MS = 120_000
const MAX_COMMAND_LENGTH = 8000
const MAX_COMMAND_CAPTURE_BYTES = 2 * 1024 * 1024
const MCP_APPROVAL_TIMEOUT_MS = 2 * 60 * 1000
const MAX_PENDING_APPROVALS = 10
const MAX_APPROVAL_QUEUE_WAIT_MS = 5 * 60 * 1000
const REMEMBER_APPROVAL_MS = 30 * 60 * 1000
const MAX_CONCURRENT_TOOLS_PER_CONNECTION = 3
const REMOTE_FILE_TIMEOUT_MS = 30_000
const REALPATH_TIMEOUT_MS = 5_000
const PREVIOUS_CONTENT_MAX_BYTES = 64 * 1024
const PREVIOUS_CONTENT_TIMEOUT_MS = 5_000
const STRUCTURED_TOOL_TIMEOUT_MS = 60_000
const MAX_TRACKED_CLIENTS = 20
const MAX_AUDIT_ERROR_LENGTH = 500
const MAX_AUDIT_COMMAND_LENGTH = 8000
const STATUS_THROTTLE_MS = 200
const MIN_EXECUTE_MINUTES = 5
const MAX_EXECUTE_MINUTES = 1440
const MAX_STRUCTURED_LIST_ITEMS = 200

class MCPRequestError extends Error {
  constructor(
    public readonly statusCode: 400 | 413,
    message: string
  ) {
    super(message)
    this.name = 'MCPRequestError'
  }
}

/** 工具调用被拒绝 / 超时 / 取消，用于在活动记录中区分状态 */
class McpToolDeniedError extends Error {
  constructor(
    public readonly status: Exclude<McpActivityStatus, 'success'>,
    message: string
  ) {
    super(message)
    this.name = 'McpToolDeniedError'
  }
}

type ActiveRequest = {
  server: McpServer
  transport: StreamableHTTPServerTransport
  abortController: AbortController
}

interface RequestContext {
  clientName?: string
  selfTest: boolean
  signal: AbortSignal
}

interface ToolCall {
  tool: string
  connectionId?: string
  sessionName?: string
  clientName?: string
  summary: string
  write: boolean
  startedAt: number
  permissionMode: AgentMcpPermissionMode
  /** 写入审计日志的细节（不含输出内容） */
  details: Record<string, unknown>
  redactions: number
  selfTest: boolean
}

type ApprovalOutcome =
  | { approved: true; remember: boolean }
  | {
      approved: false
      kind: 'denied' | 'timeout' | 'queue-timeout' | 'cancelled' | 'busy'
      reason?: string
    }

interface PendingApproval {
  settle: (
    approved: boolean,
    reason: McpApprovalClosed['reason'],
    options?: McpApprovalDecisionOptions & { cancelReason?: string }
  ) => void
}

export interface McpOperationResult {
  success: boolean
  error?: string
}

/** Node 18 (Electron 28) has no AbortSignal.any, so link the signals manually. */
function linkAbortSignals(...signals: Array<AbortSignal | undefined>): AbortSignal {
  const controller = new AbortController()
  for (const signal of signals) {
    if (!signal) continue
    if (signal.aborted) {
      controller.abort()
      break
    }
    signal.addEventListener('abort', () => controller.abort(), { once: true })
  }
  return controller.signal
}

/** 等待 promise，期间可被中止或超时（底层操作不支持取消时，至少不再阻塞 Agent 请求） */
function awaitWithAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal | undefined,
  timeoutMs?: number,
  timeoutMessage = '操作超时'
): Promise<T> {
  if (signal?.aborted) {
    promise.catch(() => undefined)
    return Promise.reject(new Error('请求已取消'))
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false
    const timer =
      timeoutMs && timeoutMs > 0
        ? setTimeout(() => finish(() => reject(new Error(timeoutMessage))), timeoutMs)
        : undefined
    const onAbort = () => finish(() => reject(new Error('请求已取消')))
    const finish = (action: () => void) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      action()
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => finish(() => resolve(value)),
      (error) => finish(() => reject(error))
    )
  })
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return awaitWithAbort(new Promise<void>((resolve) => setTimeout(resolve, ms)), signal)
}

function truncateUtf8(
  value: string,
  maxBytes: number
): { text: string; bytes: number; truncated: boolean } {
  const buffer = Buffer.from(value, 'utf8')
  if (buffer.length <= maxBytes) return { text: value, bytes: buffer.length, truncated: false }
  return {
    text: buffer.subarray(0, maxBytes).toString('utf8'),
    bytes: buffer.length,
    truncated: true
  }
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

const shellQuote = (value: string) => `'${value.replace(/'/g, `'"'"'`)}'`

/** 端口监听失败的可读原因 */
export function describeListenError(error: unknown, port: number): string {
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  if (code === 'EADDRINUSE') return `端口 ${port} 已被占用，请在设置中更换端口`
  if (code === 'EACCES') return `没有权限监听端口 ${port}，请在设置中更换为其它端口（1024-65535）`
  if (code === 'EADDRNOTAVAIL') return '本机回环地址 127.0.0.1 不可用，请检查网络配置'
  const message = error instanceof Error ? error.message : String(error)
  return `MCP 服务启动失败：${message}`
}

/** 把底层英文错误转为更友好的中文，不包含堆栈 */
function friendlyErrorMessage(message: string): string {
  // 结构化错误（如 query_database 的 JSON 失败说明）原样返回
  if (message.trimStart().startsWith('{')) return message
  const firstLine = message.split('\n')[0] || message
  if (/^Connection not found/i.test(firstLine)) return '未找到 SSH 会话，请先在 MShell 中连接服务器并使用 list_ssh_sessions 返回的 connectionId'
  if (/^Command cancelled$/i.test(firstLine)) return '命令已取消（Agent 断开连接、权限模式变化或请求被取消）'
  if (/^SSH connection closed$/i.test(firstLine)) return 'SSH 连接已断开，请在 MShell 中重新连接后重试'
  const timeout = /^Command execution timed out after (\d+) ms/i.exec(firstLine)
  if (timeout) return `远程命令执行超时（${Math.round(Number(timeout[1]) / 1000)} 秒）`
  const limit = /^Command output exceeded limit of (\d+) bytes/i.exec(firstLine)
  if (limit) return `远程命令输出超过上限 ${limit[1]} 字节，请缩小查询范围`
  if (/No such file/i.test(firstLine)) return `远程文件或目录不存在：${firstLine}`
  if (/Permission denied/i.test(firstLine)) return `远程权限不足：${firstLine}`
  // 去掉可能附带的堆栈行
  return message
    .split('\n')
    .filter((line) => !/^\s+at\s/.test(line))
    .join('\n')
}

function capList<T>(items: T[] | undefined, max = MAX_STRUCTURED_LIST_ITEMS) {
  const list = Array.isArray(items) ? items : []
  return { items: list.slice(0, max), total: list.length, truncated: list.length > max }
}

class MCPServerManager {
  private httpServer: Server | null = null
  private activeRuntimeConfig: AgentMcpSettings | null = null
  private activeRequests = new Set<ActiveRequest>()
  private activeWriteControllers = new Set<AbortController>()
  private pendingApprovals = new Map<string, PendingApproval>()
  private approvalQueue: Promise<void> = Promise.resolve()
  /** Bumped whenever approvals are cancelled, so requests queued before that are dropped. */
  private approvalGeneration = 0
  /** 排队中 + 正在显示的确认请求数 */
  private waitingApprovals = 0
  private rememberedApprovals = new Map<string, number>()
  private lastError: string | undefined
  private activeToolCalls = 0
  private activity = new McpActivityLog()
  private clients = new Map<string, McpClientInfo>()
  private clientsByUserAgent = new Map<string, string>()
  private lastInitializedClient: string | undefined
  private connectionLimiter = new KeyedConcurrencyLimiter(MAX_CONCURRENT_TOOLS_PER_CONNECTION)
  private statusTimer: NodeJS.Timeout | null = null
  private executeExpiryTimer: NodeJS.Timeout | null = null

  async initialize(): Promise<McpOperationResult> {
    // 启动时若限时执行已过期，立即切回查询模式（与是否启用服务无关）
    this.scheduleExecuteExpiry()
    const settings = appSettingsManager.getSettings().agentMcp
    if (!settings.enabled) {
      return { success: true }
    }

    return this.applySettings(settings)
  }

  getStatus(): McpStatus {
    const settings = appSettingsManager.getSettings().agentMcp
    return {
      enabled: settings.enabled,
      permissionMode: settings.permissionMode,
      allowWriteEnabled: settings.allowWriteEnabled,
      running: this.httpServer !== null,
      ...(settings.enabled && this.lastError ? { lastError: this.lastError } : {}),
      host: settings.host,
      port: settings.port,
      endpoint: `http://${settings.host}:${settings.port}${MCP_PATH}`,
      token: settings.token,
      protectSecrets: settings.protectSecrets !== false,
      ...(settings.permissionMode === 'execute' && settings.executeUntil
        ? { executeUntil: settings.executeUntil }
        : {}),
      activeRequests: this.activeToolCalls,
      pendingApprovals: this.waitingApprovals
    }
  }

  async applySettings(settings: AgentMcpSettings): Promise<McpOperationResult> {
    if (!settings.enabled) {
      await this.stop()
      this.lastError = undefined
      this.scheduleStatus()
      return { success: true }
    }

    if (this.httpServer && this.isDifferentRuntimeConfig(settings)) {
      await this.stop()
    }

    if (this.httpServer) {
      return { success: true }
    }

    const result = await this.start(settings)
    this.scheduleStatus()
    return result
  }

  async setEnabled(enabled: boolean): Promise<McpOperationResult> {
    const previous = appSettingsManager.getSettings().agentMcp
    const next = { ...previous, enabled }

    await appSettingsManager.updateSettings({ agentMcp: next })
    const result = await this.applySettings(next)
    this.auditConfigChange({ change: enabled ? 'enable' : 'disable', enabled }, result)
    if (!result.success) {
      // 保持“启用”状态，界面可显示 lastError 并重试；关闭时失败则回滚
      if (!enabled) {
        await appSettingsManager.updateSettings({ agentMcp: previous })
        await this.applySettings(previous)
      }
      this.broadcastSettingsChanged()
      return result
    }

    this.broadcastSettingsChanged()
    return result
  }

  async setWriteEnabled(allowWriteEnabled: boolean): Promise<McpOperationResult> {
    return this.setPermissionMode(allowWriteEnabled ? 'execute' : 'query')
  }

  async setPermissionMode(
    permissionMode: AgentMcpPermissionMode,
    options: { durationMinutes?: number } = {},
    source: 'user' | 'expired' = 'user'
  ): Promise<McpOperationResult> {
    if (!['query', 'confirm', 'execute'].includes(permissionMode)) {
      return { success: false, error: 'Agent 权限模式无效' }
    }
    const durationMinutes = options?.durationMinutes
    if (durationMinutes !== undefined && durationMinutes !== null) {
      if (permissionMode !== 'execute') {
        return { success: false, error: '只有“执行”模式可以设置时长' }
      }
      if (
        typeof durationMinutes !== 'number' ||
        !Number.isInteger(durationMinutes) ||
        durationMinutes < MIN_EXECUTE_MINUTES ||
        durationMinutes > MAX_EXECUTE_MINUTES
      ) {
        return {
          success: false,
          error: `执行模式时长需为 ${MIN_EXECUTE_MINUTES}-${MAX_EXECUTE_MINUTES} 分钟之间的整数`
        }
      }
    }
    const executeUntil =
      permissionMode === 'execute' && typeof durationMinutes === 'number'
        ? new Date(Date.now() + durationMinutes * 60_000).toISOString()
        : undefined

    const current = appSettingsManager.getSettings().agentMcp
    await appSettingsManager.updateSettings({
      agentMcp: {
        ...current,
        permissionMode,
        allowWriteEnabled: permissionMode === 'execute',
        executeUntil
      }
    })
    this.rememberedApprovals.clear()
    this.rejectPendingApprovals(
      source === 'expired' ? '限时执行模式已到期' : 'Agent 权限模式已变化'
    )
    if (permissionMode !== 'execute') {
      this.cancelActiveWrites()
    }
    this.scheduleExecuteExpiry()
    this.auditConfigChange(
      {
        change: 'permissionMode',
        permissionMode,
        previousPermissionMode: current.permissionMode,
        ...(durationMinutes !== undefined ? { durationMinutes } : {}),
        ...(executeUntil ? { executeUntil } : {}),
        ...(source === 'expired' ? { reason: 'execute-mode-expired' } : {})
      },
      { success: true }
    )
    this.broadcastSettingsChanged()
    this.scheduleStatus()
    return { success: true }
  }

  async setPort(port: number): Promise<McpOperationResult> {
    if (typeof port !== 'number' || !Number.isInteger(port) || port < 1024 || port > 65535) {
      return { success: false, error: '端口需为 1024-65535 之间的整数' }
    }
    const previous = appSettingsManager.getSettings().agentMcp
    if (previous.port === port) {
      // 同端口：启用但未运行时视为重试
      const result = previous.enabled ? await this.applySettings(previous) : { success: true }
      return result
    }

    const next = { ...previous, port }
    await appSettingsManager.updateSettings({ agentMcp: next })
    if (!previous.enabled) {
      this.auditConfigChange({ change: 'port', port, previousPort: previous.port }, { success: true })
      this.broadcastSettingsChanged()
      this.scheduleStatus()
      return { success: true }
    }

    const result = await this.applySettings(next)
    if (!result.success) {
      // 新端口无法监听：回滚到原端口并重新启动
      await appSettingsManager.updateSettings({ agentMcp: previous })
      await this.applySettings(previous)
      this.lastError = this.httpServer ? undefined : this.lastError
      this.auditConfigChange({ change: 'port', port, previousPort: previous.port, rolledBack: true }, result)
      this.broadcastSettingsChanged()
      this.scheduleStatus()
      return { success: false, error: result.error }
    }
    this.auditConfigChange({ change: 'port', port, previousPort: previous.port }, result)
    this.broadcastSettingsChanged()
    this.scheduleStatus()
    return result
  }

  async setProtectSecrets(enabled: boolean): Promise<McpOperationResult> {
    const current = appSettingsManager.getSettings().agentMcp
    await appSettingsManager.updateSettings({
      agentMcp: { ...current, protectSecrets: enabled === true }
    })
    this.auditConfigChange(
      { change: 'protectSecrets', protectSecrets: enabled === true },
      { success: true }
    )
    this.broadcastSettingsChanged()
    this.scheduleStatus()
    return { success: true }
  }

  resolveApproval(
    approvalId: string,
    approved: boolean,
    options?: McpApprovalDecisionOptions
  ): boolean {
    const pending = this.pendingApprovals.get(approvalId)
    if (!pending) return false
    const reason =
      typeof options?.reason === 'string' && options.reason.trim()
        ? options.reason.trim().slice(0, 500)
        : undefined
    pending.settle(approved === true, 'resolved', {
      rememberForSession: options?.rememberForSession === true,
      reason
    })
    return true
  }

  async regenerateToken(): Promise<McpOperationResult> {
    const previous = appSettingsManager.getSettings().agentMcp
    const next = {
      ...previous,
      token: randomBytes(32).toString('base64url')
    }

    this.rememberedApprovals.clear()
    await appSettingsManager.updateSettings({ agentMcp: next })
    const result = await this.applySettings(next)
    if (!result.success) {
      await appSettingsManager.updateSettings({ agentMcp: previous })
      await this.applySettings(previous)
      this.auditConfigChange({ change: 'regenerateToken' }, result)
      return result
    }

    this.auditConfigChange({ change: 'regenerateToken' }, result)
    this.broadcastSettingsChanged()
    this.scheduleStatus()
    return result
  }

  /** 应用锁屏：取消等待中的确认，清空“本次会话记住”的授权 */
  onAppLocked(): void {
    this.rememberedApprovals.clear()
    this.rejectPendingApprovals('MShell 已锁屏')
    this.scheduleStatus()
  }

  getActivity(): McpActivityEntry[] {
    return this.activity.list()
  }

  clearActivity(): void {
    this.activity.clear()
  }

  /** 最近连接过的 MCP 客户端（按最后活动时间倒序） */
  getClients(): McpClientInfo[] {
    return [...this.clients.values()]
      .map((client) => ({ ...client }))
      .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt))
  }

  /** 从主进程按客户端的方式访问本机端点：initialize + tools/list */
  async testConnection(): Promise<{ success: boolean; data?: McpTestResult; error?: string }> {
    const settings = appSettingsManager.getSettings().agentMcp
    if (!settings.enabled) return { success: false, error: 'MCP 服务未启用' }
    if (!this.httpServer) {
      return { success: false, error: this.lastError || 'MCP 服务未运行，请重新启用或更换端口' }
    }

    const headers = {
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${settings.token}`,
      'MCP-Protocol-Version': MCP_PROTOCOL_VERSION,
      [SELF_TEST_HEADER]: '1'
    }
    const deadline = Date.now() + 10_000
    // 使用 node:http 而不是 fetch：与 Agent 客户端一样走真实的本机 HTTP 端点
    const post = (body: Record<string, unknown>) =>
      new Promise<any>((resolve, reject) => {
        const payload = JSON.stringify(body)
        const req = httpRequest(
          {
            host: settings.host,
            port: settings.port,
            path: MCP_PATH,
            method: 'POST',
            headers: { ...headers, 'Content-Length': Buffer.byteLength(payload) },
            timeout: Math.max(1, deadline - Date.now())
          },
          (res) => {
            const chunks: Buffer[] = []
            res.on('data', (chunk: Buffer) => chunks.push(chunk))
            res.on('end', () => {
              const text = Buffer.concat(chunks).toString('utf8')
              if (res.statusCode === 401) {
                reject(new Error('令牌校验失败（401），请重新生成令牌后重试'))
                return
              }
              if (!res.statusCode || res.statusCode >= 400) {
                reject(new Error(`服务返回 HTTP ${res.statusCode}`))
                return
              }
              try {
                resolve(this.parseMcpResponse(text, String(res.headers['content-type'] || '')))
              } catch (error) {
                reject(error)
              }
            })
            res.on('error', reject)
          }
        )
        req.on('timeout', () => req.destroy(new Error('连接测试超时（10 秒）')))
        req.on('error', reject)
        req.end(payload)
      })

    const startedAt = Date.now()
    try {
      const initialize = await post({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: { name: SELF_TEST_CLIENT_NAME, version: app.getVersion() }
        }
      })
      if (initialize?.error) throw new Error(initialize.error.message || '初始化失败')
      const tools = await post({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
      if (tools?.error) throw new Error(tools.error.message || '获取工具列表失败')
      return {
        success: true,
        data: {
          latencyMs: Date.now() - startedAt,
          serverName: initialize?.result?.serverInfo?.name,
          serverVersion: initialize?.result?.serverInfo?.version,
          toolCount: Array.isArray(tools?.result?.tools) ? tools.result.tools.length : undefined
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return { success: false, error: `连接测试失败：${message}` }
    }
  }

  async stop(): Promise<void> {
    this.rememberedApprovals.clear()
    this.rejectPendingApprovals('MCP 服务已停止')
    const activeRequests = Array.from(this.activeRequests)
    this.activeRequests.clear()

    await Promise.all(
      activeRequests.map(async ({ server, transport, abortController }) => {
        abortController.abort()
        await Promise.allSettled([transport.close(), server.close()])
      })
    )

    const server = this.httpServer
    this.httpServer = null
    this.activeRuntimeConfig = null
    if (!server) return

    if (typeof server.closeIdleConnections === 'function') {
      server.closeIdleConnections()
    }
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections()
    }

    await new Promise<void>((resolve) => {
      server.close(() => resolve())
    }).catch(() => undefined)
    this.scheduleStatus()
  }

  private async start(settings: AgentMcpSettings): Promise<McpOperationResult> {
    if (this.httpServer) return { success: true }

    if (!settings.token) {
      this.lastError = 'MCP 令牌为空，请重新生成令牌'
      return { success: false, error: this.lastError }
    }

    const server = createServer((req, res) => {
      void this.handleRequest(req, res)
    })

    try {
      await new Promise<void>((resolve, reject) => {
        let startupSettled = false
        const onError = (error: Error) => {
          if (!startupSettled) {
            startupSettled = true
            reject(error)
            return
          }

          logger.logError('system', 'MCP HTTP 服务发生错误', error)
        }
        const onListening = () => {
          if (startupSettled) return
          startupSettled = true
          resolve()
        }

        server.on('error', onError)
        server.once('listening', onListening)
        server.listen(settings.port, settings.host)
      })
    } catch (error) {
      const message = describeListenError(error, settings.port)
      logger.logError(
        'system',
        `MCP 服务启动失败 ${settings.host}:${settings.port}`,
        new Error(error instanceof Error ? error.message : String(error))
      )
      this.lastError = message
      return { success: false, error: message }
    }

    this.httpServer = server
    this.lastError = undefined
    server.requestTimeout = MAX_COMMAND_TIMEOUT_MS + MCP_APPROVAL_TIMEOUT_MS + 30_000
    server.headersTimeout = 10_000
    server.maxConnections = 32
    this.activeRuntimeConfig = { ...settings }
    logger.logInfo(
      'system',
      `MCP 本机 Agent 服务已启动: http://${settings.host}:${settings.port}${MCP_PATH}`
    )
    return { success: true }
  }

  private isDifferentRuntimeConfig(settings: AgentMcpSettings): boolean {
    const current = this.activeRuntimeConfig
    return (
      !current ||
      current.host !== settings.host ||
      current.port !== settings.port ||
      current.token !== settings.token
    )
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.isAllowedHost(req)) {
      this.sendJson(res, 400, { error: 'Invalid host' })
      return
    }

    const requestUrl = new URL(req.url || '/', 'http://127.0.0.1')

    if (requestUrl.pathname !== MCP_PATH) {
      this.sendJson(res, 404, { error: 'Not found' })
      return
    }

    if (!this.isAuthorized(req)) {
      res.setHeader('WWW-Authenticate', 'Bearer')
      this.sendJson(res, 401, { error: 'Unauthorized' })
      return
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST')
      this.sendJson(res, 405, { error: 'Method not allowed' })
      return
    }

    let parsedBody: unknown
    try {
      parsedBody = await this.readRequestBody(req)
    } catch (error) {
      if (error instanceof MCPRequestError) {
        this.sendJson(res, error.statusCode, { error: error.message })
        return
      }
      this.sendJson(res, 400, { error: 'Invalid request body' })
      return
    }

    // Aborted when the client disconnects, so pending approvals and remote commands stop too.
    const abortController = new AbortController()
    const context = this.identifyClient(req, parsedBody, abortController.signal)
    const requestServer = this.createMcpServer(context)
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined
    })
    const activeRequest = { server: requestServer, transport, abortController }
    this.activeRequests.add(activeRequest)

    const cleanup = () => {
      abortController.abort()
      this.activeRequests.delete(activeRequest)
      void Promise.allSettled([transport.close(), requestServer.close()])
    }
    res.once('close', cleanup)

    try {
      await requestServer.connect(transport)
      await transport.handleRequest(req, res, parsedBody)
    } catch (error) {
      cleanup()
      const message = error instanceof Error ? error.message : String(error)
      logger.logError('system', 'MCP 请求处理失败', new Error(message))
      if (!res.headersSent) {
        this.sendJson(res, 500, { error: 'Internal server error' })
      }
    }
  }

  /**
   * 识别发起请求的客户端。传输层是无状态的（每个 POST 独立），因此只能尽力推断：
   * initialize 请求携带 clientInfo 时按 User-Agent 建立映射；其它请求按 User-Agent 查找，
   * 找不到时使用最近一次 initialize 的客户端名称。多个客户端同时连接时可能不准确。
   */
  private identifyClient(req: IncomingMessage, body: unknown, signal: AbortSignal): RequestContext {
    const selfTest = req.headers[SELF_TEST_HEADER] === '1'
    if (selfTest) return { clientName: SELF_TEST_CLIENT_NAME, selfTest, signal }

    const userAgent = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : ''
    const messages = Array.isArray(body) ? body : [body]
    const now = new Date().toISOString()
    for (const message of messages) {
      if (!message || typeof message !== 'object') continue
      const { method, params } = message as { method?: unknown; params?: any }
      if (method !== 'initialize') continue
      const name = typeof params?.clientInfo?.name === 'string' ? params.clientInfo.name.slice(0, 100) : ''
      if (!name) continue
      const version =
        typeof params.clientInfo.version === 'string' ? params.clientInfo.version.slice(0, 50) : undefined
      const existing = this.clients.get(name)
      this.clients.set(name, {
        name,
        ...(version ? { version } : existing?.version ? { version: existing.version } : {}),
        firstSeenAt: existing?.firstSeenAt || now,
        lastSeenAt: now,
        requestCount: existing?.requestCount || 0
      })
      this.trimMap(this.clients, (client) => client.lastSeenAt)
      this.lastInitializedClient = name
      if (userAgent) {
        this.clientsByUserAgent.delete(userAgent)
        this.clientsByUserAgent.set(userAgent, name)
        while (this.clientsByUserAgent.size > MAX_TRACKED_CLIENTS) {
          const oldest = this.clientsByUserAgent.keys().next().value
          if (oldest === undefined) break
          this.clientsByUserAgent.delete(oldest)
        }
      }
    }

    const clientName =
      (userAgent && this.clientsByUserAgent.get(userAgent)) || this.lastInitializedClient
    if (clientName) {
      const client = this.clients.get(clientName)
      const isToolCall = messages.some(
        (message) => message && typeof message === 'object' && (message as any).method === 'tools/call'
      )
      if (client) {
        client.lastSeenAt = now
        if (isToolCall) client.requestCount++
      }
    }
    return { clientName, selfTest: false, signal }
  }

  private trimMap<T>(map: Map<string, T>, getTime: (value: T) => string): void {
    while (map.size > MAX_TRACKED_CLIENTS) {
      let oldestKey: string | undefined
      let oldestTime = ''
      for (const [key, value] of map) {
        const time = getTime(value)
        if (oldestKey === undefined || time < oldestTime) {
          oldestKey = key
          oldestTime = time
        }
      }
      if (oldestKey === undefined) break
      map.delete(oldestKey)
    }
  }

  private async readRequestBody(req: IncomingMessage): Promise<unknown> {
    const contentLength = Number(req.headers['content-length'])
    if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
      req.resume()
      throw new MCPRequestError(413, 'Request body too large')
    }

    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = []
      let totalBytes = 0
      let settled = false

      const rejectOnce = (error: Error) => {
        if (settled) return
        settled = true
        reject(error)
      }

      req.on('data', (chunk: Buffer | string) => {
        if (settled) return

        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        totalBytes += buffer.length
        if (totalBytes > MAX_REQUEST_BYTES) {
          rejectOnce(new MCPRequestError(413, 'Request body too large'))
          req.resume()
          return
        }
        chunks.push(buffer)
      })

      req.once('end', () => {
        if (settled) return
        settled = true

        if (chunks.length === 0) {
          resolve(undefined)
          return
        }

        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
        } catch {
          reject(new MCPRequestError(400, 'Invalid JSON body'))
        }
      })

      req.once('error', (error) => rejectOnce(error))
    })
  }

  private protectSecrets(): boolean {
    return appSettingsManager.getSettings().agentMcp.protectSecrets !== false
  }

  /** 打码文本并累计打码次数（敏感信息保护关闭时原样返回） */
  private redact(call: ToolCall, text: string): string {
    if (!text || !this.protectSecrets()) return text
    const result = redactSecrets(text)
    call.redactions += result.redactions
    return result.text
  }

  /** 递归打码结构化结果中的字符串 */
  private redactDeep<T>(call: ToolCall, value: T): T {
    if (!this.protectSecrets()) return value
    const visit = (item: unknown): unknown => {
      if (typeof item === 'string') return this.redact(call, item)
      if (Array.isArray(item)) return item.map(visit)
      if (item && typeof item === 'object') {
        return Object.fromEntries(Object.entries(item).map(([key, child]) => [key, visit(child)]))
      }
      return item
    }
    return visit(value) as T
  }

  private createMcpServer(context: RequestContext): McpServer {
    const server = new McpServer(
      {
        name: 'mshell',
        version: app.getVersion(),
        websiteUrl: 'https://github.com/inspoaibox/Mshell'
      },
      {
        instructions:
          'MShell exposes read-only tools for SSH sessions currently connected in the desktop application, ' +
          'including system/log commands, structured server status tools (metrics, listening ports, firewall, Fail2Ban, login security, containers, file stat) ' +
          'and database discovery/query tools for read-only MySQL, MariaDB, PostgreSQL, SQLite, MongoDB, Redis, SQL Server and Oracle access. ' +
          'Prefer the structured status tools over equivalent shell commands. ' +
          'Call discover_database_targets before query_database unless the user already supplied the exact engine, container or host, database, username and systemUser. ' +
          'If discovery returns multiple candidates, ask the user to select the target; never infer it from an active connection, a similar name or list order. ' +
          'When MShell sensitive-data protection is on, secret files (private keys, .env, shadow, credentials) cannot be read and passwords/tokens in outputs are masked as ******; do not try to work around this. ' +
          'Write-capable tools follow the MShell Agent permission mode: query denies them, confirm waits for in-app approval (up to 120 seconds; the user may deny with a reason), and execute runs them directly. ' +
          'Call list_ssh_sessions first and use a returned connectionId. Never use a ' +
          'write-capable tool unless the user explicitly requests the change.'
      }
    )

    const connectionIdSchema = z.string().min(1).max(200)
    const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: true }

    server.registerTool(
      'list_ssh_sessions',
      {
        title: 'List connected SSH sessions',
        description: 'List SSH sessions currently held by MShell. Credentials are never returned.',
        inputSchema: {}
      },
      async (_args, extra) =>
        this.runTool(context, { tool: 'list_ssh_sessions', extraSignal: extra.signal }, async (call) => {
          const sessions = sshConnectionManager
            .getAllConnections()
            .filter((connection) => connection.status === 'connected')
            .map((connection) => ({
              connectionId: connection.id,
              status: connection.status,
              host: connection.options.host,
              port: connection.options.port,
              username: connection.options.username,
              sessionName: connection.options.sessionName || '',
              lastActivity: connection.lastActivity.toISOString()
            }))
          call.details.count = sessions.length
          return sessions
        })
    )

    server.registerTool(
      'get_ssh_connection_status',
      {
        title: 'Get SSH connection status',
        description: 'Get safe status information for one currently connected SSH session.',
        inputSchema: {
          connectionId: connectionIdSchema
        }
      },
      async ({ connectionId }, extra) =>
        this.runTool(
          context,
          { tool: 'get_ssh_connection_status', connectionId, extraSignal: extra.signal },
          async () => {
            const connection = this.requireConnectedConnection(connectionId)
            return {
              connectionId: connection.id,
              status: connection.status,
              host: connection.options.host,
              port: connection.options.port,
              username: connection.options.username,
              sessionName: connection.options.sessionName || '',
              lastActivity: connection.lastActivity.toISOString()
            }
          }
        )
    )

    server.registerTool(
      'list_remote_files',
      {
        title: 'List remote files',
        annotations: readOnly,
        description: 'List one directory through SFTP on a currently connected SSH session.',
        inputSchema: {
          connectionId: connectionIdSchema,
          path: z.string().min(1).max(4096).default('.')
        }
      },
      async ({ connectionId, path }, extra) =>
        this.runTool(
          context,
          {
            tool: 'list_remote_files',
            connectionId,
            summary: path,
            details: { path },
            limit: true,
            extraSignal: extra.signal
          },
          async (_call, signal) => {
            this.requireConnectedConnection(connectionId)
            await this.ensureSftp(connectionId)
            const files = await awaitWithAbort(
              sftpManager.listDirectory(connectionId, path),
              signal,
              REMOTE_FILE_TIMEOUT_MS,
              `列出目录超时（${REMOTE_FILE_TIMEOUT_MS / 1000} 秒）`
            )
            const limitedFiles = files.slice(0, MAX_LIST_ENTRIES).map((file) => ({
              name: file.name,
              type: file.type,
              size: file.size,
              modifyTime: file.modifyTime.toISOString(),
              permissions: file.permissions,
              owner: file.owner,
              group: file.group
            }))
            return {
              connectionId,
              path,
              truncated: files.length > MAX_LIST_ENTRIES,
              files: limitedFiles
            }
          }
        )
    )

    server.registerTool(
      'read_remote_file',
      {
        title: 'Read remote text file',
        annotations: readOnly,
        description:
          'Read a UTF-8 text file through SFTP on a currently connected SSH session. ' +
          'The default and maximum size limit is 1 MiB; reads time out after 30 seconds. ' +
          'With MShell sensitive-data protection on, secret files (private keys, .env, shadow, credential files) are refused and secrets in the content are masked.',
        inputSchema: {
          connectionId: connectionIdSchema,
          filePath: z.string().min(1).max(4096),
          maxBytes: z.number().int().min(1).max(DEFAULT_MAX_READ_BYTES).optional()
        }
      },
      async ({ connectionId, filePath, maxBytes }, extra) =>
        this.runTool(
          context,
          {
            tool: 'read_remote_file',
            connectionId,
            summary: filePath,
            details: { filePath },
            limit: true,
            extraSignal: extra.signal
          },
          async (call, signal) => {
            this.requireConnectedConnection(connectionId)
            if (this.protectSecrets()) this.assertNotSensitive(filePath)
            await this.ensureSftp(connectionId)
            if (this.protectSecrets()) {
              // 解析符号链接后再检查一次（realpath 失败时仅依据原路径判断）
              const resolved = await awaitWithAbort(
                sftpManager.realpath(connectionId, filePath),
                signal,
                REALPATH_TIMEOUT_MS
              ).catch(() => undefined)
              if (typeof resolved === 'string' && resolved) this.assertNotSensitive(resolved)
            }
            const limit = maxBytes || DEFAULT_MAX_READ_BYTES
            const size = await awaitWithAbort(
              sftpManager.getFileSize(connectionId, filePath),
              signal,
              REMOTE_FILE_TIMEOUT_MS,
              '读取文件信息超时'
            )
            if (size > limit) {
              throw new Error(`文件大小 ${size} 字节超过读取上限 ${limit} 字节`)
            }

            const raw = await awaitWithAbort(
              sftpManager.readFileLimited(connectionId, filePath, limit),
              signal,
              REMOTE_FILE_TIMEOUT_MS,
              `读取文件超时（${REMOTE_FILE_TIMEOUT_MS / 1000} 秒），可能是管道、设备等特殊文件`
            )
            const bytes = Buffer.byteLength(raw, 'utf8')
            call.details.bytes = bytes
            return { connectionId, filePath, bytes, content: this.redact(call, raw) }
          }
        )
    )

    server.registerTool(
      'stat_remote_file',
      {
        title: 'Stat a remote path',
        annotations: readOnly,
        description:
          'Return whether a remote path exists and its type, size, modification time, permissions and owner, without reading the content. ' +
          'Symbolic links are reported as links; resolvedPath is the fully resolved target when available.',
        inputSchema: {
          connectionId: connectionIdSchema,
          path: z.string().min(1).max(4096)
        }
      },
      async ({ connectionId, path }, extra) =>
        this.runTool(
          context,
          {
            tool: 'stat_remote_file',
            connectionId,
            summary: path,
            details: { path },
            limit: true,
            extraSignal: extra.signal
          },
          async (_call, signal) => {
            this.requireConnectedConnection(connectionId)
            const execution = await sshConnectionManager.executeCommandDetailed(
              connectionId,
              `LC_ALL=C stat -c '%F|%s|%Y|%a|%U|%G' -- ${shellQuote(path)}`,
              DEFAULT_QUERY_TIMEOUT_MS,
              64 * 1024,
              undefined,
              signal
            )
            if (execution.exitCode !== 0) {
              if (/No such file or directory/i.test(execution.stderr)) {
                return { connectionId, path, exists: false }
              }
              throw new Error(execution.stderr.trim() || `stat 执行失败（退出码 ${execution.exitCode}）`)
            }
            const [type, size, mtime, mode, owner, group] = execution.stdout.trim().split('|')
            let resolvedPath: string | undefined
            if (type === 'symbolic link') {
              try {
                await this.ensureSftp(connectionId)
                resolvedPath = await awaitWithAbort(
                  sftpManager.realpath(connectionId, path),
                  signal,
                  REALPATH_TIMEOUT_MS
                )
              } catch {
                resolvedPath = undefined
              }
            }
            return {
              connectionId,
              path,
              exists: true,
              type,
              size: Number(size),
              modifyTime: Number.isFinite(Number(mtime))
                ? new Date(Number(mtime) * 1000).toISOString()
                : undefined,
              permissions: mode,
              owner,
              group,
              ...(resolvedPath ? { resolvedPath } : {})
            }
          }
        )
    )

    server.registerTool(
      'execute_readonly_command',
      {
        title: 'Execute a read-only SSH query command',
        annotations: readOnly,
        description:
          'Execute one restricted read-only query command on a currently connected SSH session and return its output. ' +
          'Shell pipelines, redirection, command chains, script interpreters, sudo, and modifying commands are rejected. ' +
          'Arguments are passed literally: the remote shell performs no glob, brace, tilde or variable expansion. ' +
          'The result contains stdout (output), stderr and exitCode; a non-zero exitCode is reported, not treated as a tool error. ' +
          'This tool remains allowlisted in every permission mode; execute mode does not bypass its read-only program and argument checks. ' +
          'For database data and schema queries, use query_database instead. ' +
          `Supported programs: ${MCP_READ_ONLY_QUERY_PROGRAMS.join(', ')}.`,
        inputSchema: {
          connectionId: connectionIdSchema,
          command: z.string().min(1).max(2000),
          timeoutMs: z.number().int().min(1000).max(MAX_QUERY_TIMEOUT_MS).optional()
        }
      },
      async ({ connectionId, command, timeoutMs }, extra) =>
        this.runTool(
          context,
          {
            tool: 'execute_readonly_command',
            connectionId,
            summary: command,
            details: { command: command.trim() },
            limit: true,
            extraSignal: extra.signal
          },
          async (call, signal) => {
            this.requireConnectedConnection(connectionId)
            const parsed = parseMcpReadOnlyCommand(command, {
              protectSecrets: this.protectSecrets()
            })
            call.details.command = parsed.command
            const execution = await sshConnectionManager.executeCommandDetailed(
              connectionId,
              parsed.shellCommand,
              timeoutMs || DEFAULT_QUERY_TIMEOUT_MS,
              MAX_QUERY_CAPTURE_BYTES,
              undefined,
              signal
            )
            const output = this.formatCommandOutput(call, execution)
            Object.assign(call.details, output.audit)
            return { connectionId, command: parsed.command, ...output.result }
          }
        )
    )

    server.registerTool(
      'discover_database_targets',
      {
        title: 'Discover database targets through SSH',
        annotations: readOnly,
        description:
          'Discover database clients, recognized host and container targets, safely enumerable database names, and application containers without returning passwords or secret environment variables. ' +
          'Call this before query_database unless the user already provided the exact target. ' +
          'When requiresSelection is true or more than one relevant target exists, present the candidates and ask the user which site/program/database to use. ' +
          'Do not select a database from current activity, naming similarity, defaults, or list order.',
        inputSchema: {
          connectionId: connectionIdSchema
        }
      },
      async ({ connectionId }, extra) =>
        this.runTool(
          context,
          {
            tool: 'discover_database_targets',
            connectionId,
            limit: true,
            extraSignal: extra.signal
          },
          async (call, signal) => {
            this.requireConnectedConnection(connectionId)
            let output: string
            try {
              const execution = await sshConnectionManager.executeCommandDetailed(
                connectionId,
                buildMcpDatabaseDiscoveryCommand(),
                DATABASE_DISCOVERY_TIMEOUT_MS,
                MAX_QUERY_CAPTURE_BYTES,
                undefined,
                signal
              )
              if (execution.exitCode !== 0) throw new Error('discovery failed')
              output = execution.stdout
            } catch (error) {
              if (signal.aborted) throw error
              throw new Error('数据库目标发现失败：请确认远程 Shell 和 Docker 查询权限后重试。')
            }
            const discovery = parseMcpDatabaseDiscovery(output)
            Object.assign(call.details, {
              targetCount: discovery.targets.length,
              applicationCount: discovery.applications.length,
              requiresSelection: discovery.requiresSelection
            })
            return this.redactDeep(call, discovery)
          }
        )
    )

    server.registerTool(
      'query_database',
      {
        title: 'Query a database through SSH',
        annotations: readOnly,
        description:
          'Run one read-only SELECT/WITH query, or MySQL/MariaDB SHOW/DESCRIBE, on any accessible business or log table. ' +
          'Unless the user supplied the exact target, call discover_database_targets first and use its exact engine, container, host, port, database, username and systemUser. ' +
          'If multiple databases or applications are found, ask the user to choose; never guess from active sessions or names. ' +
          'Database queries are available in query, confirm and execute modes. Supports MySQL 5.7.8+, MariaDB 10.1+, PostgreSQL, SQLite, MongoDB, Redis, SQL Server and Oracle, including Docker containers. ' +
          'MongoDB query is a JSON object with operation=find|aggregate|count|distinct|listCollections plus collection/filter/projection/sort/pipeline/field/skip/limit as applicable. ' +
          'Redis query is a JSON object with command and args; only the built-in read-only command allowlist is accepted. SQL engines use one read-only SQL statement. ' +
          'Requires the database CLI and GNU timeout on the remote host or inside the container. ' +
          'Use a database read-only account with credentials already configured remotely (.my.cnf, .pgpass or peer authentication); never pass passwords. ' +
          'For PostgreSQL containers, use the database and username chosen when the container was initialized; do not assume postgres/postgres. ' +
          'database is a database name, or an absolute remote SQLite path. Only known read-only functions are accepted. ' +
          'SELECT results are capped at maxRows; use ORDER BY with LIMIT/OFFSET for further pages. ' +
          'Use information_schema, PostgreSQL catalogs or sqlite_master for schema discovery. ' +
          'Database writes are never accepted by query_database; an explicitly requested database modification must use execute_command and is controlled by confirm or execute mode.',
        inputSchema: {
          connectionId: connectionIdSchema,
          engine: z.enum([
            'mysql',
            'mariadb',
            'postgresql',
            'sqlite',
            'mongodb',
            'redis',
            'sqlserver',
            'oracle'
          ]),
          database: z.string().min(1).max(4096),
          query: z.string().min(1).max(20_000),
          host: z.string().min(1).max(255).optional(),
          port: z.number().int().min(1).max(65535).optional(),
          username: z.string().min(1).max(128).optional(),
          systemUser: z.string().min(1).max(128).optional(),
          container: z.string().min(1).max(200).optional(),
          maxRows: z.number().int().min(1).max(2000).optional(),
          timeoutMs: z.number().int().min(1000).max(120_000).optional()
        }
      },
      async ({ connectionId, ...input }, extra) =>
        this.runTool(
          context,
          {
            tool: 'query_database',
            connectionId,
            summary: `[${input.engine}] ${input.query}`,
            details: {
              engine: input.engine,
              querySha256: sha256(input.query),
              queryLength: input.query.length
            },
            limit: true,
            extraSignal: extra.signal
          },
          async (call, signal) => {
            this.requireConnectedConnection(connectionId)
            const plan = buildMcpDatabaseQuery(input, { protectSecrets: this.protectSecrets() })
            let output: string
            try {
              const execution = await sshConnectionManager.executeCommandDetailed(
                connectionId,
                plan.command,
                plan.timeoutMs + 5000,
                MAX_QUERY_CAPTURE_BYTES,
                plan.stdin,
                signal
              )
              if (execution.exitCode !== 0) {
                throw new Error(
                  `Command failed with code ${execution.exitCode}: ${execution.stderr || execution.stdout}`
                )
              }
              output = execution.stdout
            } catch (error) {
              if (signal.aborted) throw error
              // Database stderr can echo SQL literals and credentials from client configuration.
              const failure = classifyMcpDatabaseError(error, input)
              call.details.errorCode = failure.errorCode
              throw new Error(JSON.stringify(failure))
            }
            const bytes = Buffer.from(output, 'utf8')
            const truncated = bytes.length > MAX_QUERY_OUTPUT_BYTES
            Object.assign(call.details, { outputBytes: bytes.length, truncated })
            const visible = truncated
              ? bytes.subarray(0, MAX_QUERY_OUTPUT_BYTES).toString('utf8')
              : output
            return {
              connectionId,
              engine: input.engine,
              database: input.database,
              format: plan.format,
              maxRows: plan.maxRows,
              output: this.redact(call, visible),
              outputBytes: bytes.length,
              truncated
            }
          }
        )
    )

    this.registerStructuredTools(server, context, connectionIdSchema, readOnly)

    server.registerTool(
      'write_remote_file',
      {
        title: 'Write a remote UTF-8 text file',
        annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
        description:
          'Create or overwrite one remote UTF-8 text file through SFTP. Query mode denies it, confirm mode waits for MShell approval (the user sees the current file content for comparison), and execute mode runs it directly.',
        inputSchema: {
          connectionId: connectionIdSchema,
          filePath: z.string().min(1).max(4096),
          content: z.string().max(MAX_WRITE_FILE_BYTES)
        }
      },
      async ({ connectionId, filePath, content }, extra) => {
        const writeRequest = this.createWriteRequest(context.signal, extra.signal)
        const bytes = Buffer.byteLength(content, 'utf8')
        const contentSha256 = sha256(content)
        try {
          return await this.runTool(
            context,
            {
              tool: 'write_remote_file',
              connectionId,
              summary: `${filePath}（${bytes} 字节）`,
              write: true,
              details: { filePath, bytes, contentSha256 },
              signal: writeRequest.signal
            },
            async (call, signal) => {
              if (bytes > MAX_WRITE_FILE_BYTES) {
                throw new Error(`写入内容超过上限 ${MAX_WRITE_FILE_BYTES} 字节`)
              }
              this.requireConnectedConnection(connectionId)
              call.permissionMode = await this.requireWriteAccess(
                call,
                'write_remote_file',
                { connectionId, filePath, bytes, content, contentSha256 },
                signal
              )
              call.details.permissionMode = call.permissionMode
              return this.connectionLimiter.run(connectionId, signal, async () => {
                await this.ensureSftp(connectionId)
                this.throwIfAborted(signal)
                await sftpManager.writeFile(connectionId, filePath, content, signal)
                return { connectionId, filePath, bytes, written: true }
              })
            }
          )
        } finally {
          this.activeWriteControllers.delete(writeRequest.controller)
        }
      }
    )

    server.registerTool(
      'execute_command',
      {
        title: 'Execute an explicitly authorized SSH command',
        annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
        description:
          'Execute a command that may modify the remote server and return its stdout (output), stderr and exitCode. ' +
          'A non-zero exitCode is reported, not treated as a tool error. Query mode denies it, confirm mode waits for MShell approval, and execute mode runs it directly.',
        inputSchema: {
          connectionId: connectionIdSchema,
          command: z.string().min(1).max(MAX_COMMAND_LENGTH),
          timeoutMs: z.number().int().min(1000).max(MAX_COMMAND_TIMEOUT_MS).optional()
        }
      },
      async ({ connectionId, command, timeoutMs }, extra) => {
        const writeRequest = this.createWriteRequest(context.signal, extra.signal)
        const normalizedCommand = command.trim()
        try {
          return await this.runTool(
            context,
            {
              tool: 'execute_command',
              connectionId,
              summary: normalizedCommand,
              write: true,
              details: this.getCommandAuditDetails(normalizedCommand),
              signal: writeRequest.signal
            },
            async (call, signal) => {
              if (!normalizedCommand) throw new Error('执行命令不能为空')
              this.requireConnectedConnection(connectionId)
              call.permissionMode = await this.requireWriteAccess(
                call,
                'execute_command',
                {
                  connectionId,
                  command: normalizedCommand,
                  timeoutMs: timeoutMs || DEFAULT_COMMAND_TIMEOUT_MS
                },
                signal
              )
              // 已批准 / 直接执行的命令记录完整文本（打码后）
              call.details.command = this.redactForAudit(normalizedCommand)
              call.details.permissionMode = call.permissionMode
              return this.connectionLimiter.run(connectionId, signal, async () => {
                const execution = await sshConnectionManager.executeCommandDetailed(
                  connectionId,
                  normalizedCommand,
                  timeoutMs || DEFAULT_COMMAND_TIMEOUT_MS,
                  MAX_COMMAND_CAPTURE_BYTES,
                  undefined,
                  signal
                )
                const output = this.formatCommandOutput(call, execution)
                Object.assign(call.details, output.audit)
                return {
                  connectionId,
                  command: normalizedCommand,
                  ...output.result,
                  executed: true
                }
              })
            }
          )
        } finally {
          this.activeWriteControllers.delete(writeRequest.controller)
        }
      }
    )

    return server
  }

  /** 结构化只读工具：复用 MShell 已有的检测脚本与解析器 */
  private registerStructuredTools(
    server: McpServer,
    context: RequestContext,
    connectionIdSchema: z.ZodString,
    annotations: { readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: boolean }
  ): void {
    const register = (
      name: string,
      title: string,
      description: string,
      run: (connectionId: string, signal: AbortSignal) => Promise<unknown>
    ) => {
      server.registerTool(
        name,
        { title, annotations, description, inputSchema: { connectionId: connectionIdSchema } },
        async ({ connectionId }, extra) =>
          this.runTool(
            context,
            { tool: name, connectionId, limit: true, extraSignal: extra.signal },
            async (call, signal) => {
              this.requireConnectedConnection(connectionId)
              const result = await awaitWithAbort(
                run(connectionId, signal),
                signal,
                STRUCTURED_TOOL_TIMEOUT_MS,
                `${title} 超时（${STRUCTURED_TOOL_TIMEOUT_MS / 1000} 秒）`
              )
              return this.redactDeep(call, { connectionId, ...(result as object) })
            }
          )
      )
    }

    register(
      'get_server_metrics',
      'Get server metrics',
      'Snapshot of CPU usage (sampled over about 1 second), load average, memory, disk usage per filesystem and uptime of a Linux server. Read-only.',
      async (connectionId, signal) => {
        const command = buildCoreMonitorCommand(true, false)
        const sample = async () =>
          parseCoreSample(
            (
              await sshConnectionManager.executeCommandDetailed(
                connectionId,
                command,
                DEFAULT_QUERY_TIMEOUT_MS,
                MAX_QUERY_CAPTURE_BYTES,
                undefined,
                signal
              )
            ).stdout
          )
        const first = await sample()
        await sleep(1000, signal)
        const second = await sample()
        const metrics = calculateCoreMetrics(second, first)
        let disk: unknown
        try {
          const diskResult = await sshConnectionManager.executeCommandDetailed(
            connectionId,
            DISK_MONITOR_COMMAND,
            DEFAULT_QUERY_TIMEOUT_MS,
            MAX_QUERY_CAPTURE_BYTES,
            undefined,
            signal
          )
          disk = parseDiskMetrics(diskResult.stdout)
        } catch (error) {
          disk = { error: error instanceof Error ? error.message : String(error) }
        }
        return {
          hostname: second.identity.hostname,
          platform: second.identity.platform,
          kernel: second.identity.kernel,
          uptimeSeconds: Math.round(second.uptime),
          cpu: metrics.cpu,
          memory: metrics.memory,
          disk,
          network: {
            bytesIn: metrics.network.bytesIn,
            bytesOut: metrics.network.bytesOut,
            speedIn: metrics.network.speedIn,
            speedOut: metrics.network.speedOut
          },
          collectedAt: new Date().toISOString()
        }
      }
    )

    register(
      'list_listening_ports',
      'List listening ports',
      'List TCP/UDP listening ports with addresses, exposure, owning processes, connection counts and publishing Docker containers. Read-only; process details may be hidden without root or passwordless sudo.',
      async (connectionId) => {
        const overview = await portManager.inspect(connectionId)
        return overview
      }
    )

    register(
      'get_firewall_status',
      'Get firewall status',
      'Summarize installed/active firewalls (ufw, firewalld, iptables, nftables), default policies, zones and parsed rules. Read-only.',
      async (connectionId) => {
        const overview = await firewallManager.inspect(connectionId)
        const rules = capList(overview.rules)
        return {
          osName: overview.osName,
          tools: overview.tools,
          iptablesBackend: overview.iptablesBackend,
          iptablesPolicies: overview.iptablesPolicies,
          defaultZone: overview.defaultZone,
          sshZone: overview.sshZone,
          zones: overview.zones,
          sshServerPort: overview.sshServerPort,
          persistenceEnabled: overview.persistenceEnabled,
          containerPorts: overview.containerPorts,
          rules: rules.items.map((rule) => ({
            tool: rule.tool,
            action: rule.action,
            summary: rule.summary,
            port: rule.port,
            protocol: rule.protocol,
            source: rule.source,
            service: rule.service,
            chain: rule.chain
          })),
          rulesTotal: rules.total,
          rulesTruncated: rules.truncated,
          errors: overview.errors
        }
      }
    )

    register(
      'get_fail2ban_status',
      'Get Fail2Ban status',
      'Fail2Ban installation, service state, jails with currently banned IPs and totals, and the sshd jail state. Read-only.',
      async (connectionId) => fail2banManager.getOverview(connectionId)
    )

    register(
      'get_security_overview',
      'Get login security overview',
      'Online sessions, recent logins, SSH authentication events and the top failed-login source IPs. Read-only; lists are capped at 200 items.',
      async (connectionId) => {
        const details = await serverSecurityManager.getDetails(connectionId)
        const logins = capList(details.logins)
        const authEvents = capList(details.authEvents)
        const failedSources = capList(details.failedSources)
        return {
          ...details,
          logins: logins.items,
          loginsTruncated: logins.truncated,
          authEvents: authEvents.items,
          authEventsTruncated: authEvents.truncated,
          failedSources: failedSources.items,
          failedSourcesTruncated: failedSources.truncated
        }
      }
    )

    register(
      'list_containers',
      'List Docker containers',
      'Docker/Compose environment and containers with image, state, ports, resource usage and compose project. Environment variables are never returned. Read-only.',
      async (connectionId) => {
        const overview = await dockerManager.getOverview(connectionId)
        return {
          environment: overview.environment,
          containers: overview.containers.map((container) => ({
            id: container.id,
            name: container.name,
            image: container.image,
            state: container.state,
            status: container.status,
            ports: container.ports,
            createdAt: container.createdAt,
            cpu: container.cpu,
            memory: container.memory,
            netIO: container.netIO,
            composeProject: container.composeProject,
            composeService: container.composeService
          })),
          warnings: overview.warnings
        }
      }
    )
  }

  /**
   * 统一的工具执行：并发限制、取消、审计（强制记录）、活动记录、打码提示与友好错误。
   */
  private async runTool(
    context: RequestContext,
    spec: {
      tool: string
      connectionId?: string
      summary?: string
      write?: boolean
      details?: Record<string, unknown>
      /** 读工具在开始前占用连接并发名额；写工具在批准后自行占用 */
      limit?: boolean
      extraSignal?: AbortSignal
      /** 写工具传入已链接的信号 */
      signal?: AbortSignal
    },
    handler: (call: ToolCall, signal: AbortSignal) => Promise<unknown>
  ) {
    const connection = spec.connectionId
      ? sshConnectionManager.getConnection(spec.connectionId)
      : undefined
    const call: ToolCall = {
      tool: spec.tool,
      connectionId: spec.connectionId,
      sessionName: connection?.options?.sessionName || undefined,
      clientName: context.clientName,
      summary: spec.summary || '',
      write: spec.write === true,
      startedAt: Date.now(),
      permissionMode: this.getEffectivePermissionMode(),
      details: { ...(spec.connectionId ? { connectionId: spec.connectionId } : {}), ...(spec.details || {}) },
      redactions: 0,
      selfTest: context.selfTest
    }
    const signal = spec.signal || linkAbortSignals(context.signal, spec.extraSignal)
    this.activeToolCalls++
    this.scheduleStatus()
    try {
      const payload =
        spec.limit && spec.connectionId
          ? await this.connectionLimiter.run(spec.connectionId, signal, () => handler(call, signal))
          : await handler(call, signal)
      this.finishCall(call, 'success')
      return this.toToolResult(payload, call.redactions)
    } catch (error) {
      const status: Exclude<McpActivityStatus, 'success'> =
        error instanceof McpToolDeniedError ? error.status : signal.aborted ? 'cancelled' : 'error'
      const raw = error instanceof Error ? error.message : String(error)
      const message =
        signal.aborted && !(error instanceof McpToolDeniedError)
          ? '操作已取消（Agent 断开连接、权限模式变化或请求被取消）'
          : friendlyErrorMessage(raw)
      this.finishCall(call, status, message)
      return {
        isError: true,
        content: [{ type: 'text' as const, text: message }]
      }
    } finally {
      this.activeToolCalls--
      this.scheduleStatus()
    }
  }

  private finishCall(call: ToolCall, status: McpActivityStatus, errorMessage?: string): void {
    const durationMs = Date.now() - call.startedAt
    const auditError =
      errorMessage && errorMessage.length > MAX_AUDIT_ERROR_LENGTH
        ? `${errorMessage.slice(0, MAX_AUDIT_ERROR_LENGTH)}…`
        : errorMessage
    auditLogManager.log(AuditAction.MCP_TOOL_CALL, {
      resource: call.tool,
      sessionId: call.connectionId,
      details: {
        ...call.details,
        ...(call.sessionName ? { sessionName: call.sessionName } : {}),
        ...(call.clientName ? { clientName: call.clientName } : {}),
        permissionMode: call.permissionMode,
        status,
        durationMs,
        ...(call.redactions ? { redactions: call.redactions } : {})
      },
      success: status === 'success',
      errorMessage: auditError,
      force: true
    })

    const entry = this.activity.add({
      tool: call.tool,
      ...(call.clientName ? { clientName: call.clientName } : {}),
      ...(call.connectionId ? { connectionId: call.connectionId } : {}),
      ...(call.sessionName ? { sessionName: call.sessionName } : {}),
      summary: summarizeForActivity(redactSecrets(call.summary).text),
      status,
      durationMs,
      write: call.write,
      permissionMode: call.permissionMode,
      ...(auditError ? { error: summarizeForActivity(auditError, 300) } : {})
    })
    this.sendToWindows('mcp:activity', entry)
  }

  private assertNotSensitive(filePath: string): void {
    const reason = sensitivePathReason(normalizeRemotePath(filePath.trim()))
    if (reason) throw new McpToolDeniedError('denied', `${SENSITIVE_PATH_HINT}（${reason}）`)
  }

  private redactForAudit(text: string): string {
    const redacted = redactSecrets(text).text
    return redacted.length > MAX_AUDIT_COMMAND_LENGTH
      ? `${redacted.slice(0, MAX_AUDIT_COMMAND_LENGTH)}…`
      : redacted
  }

  /** 限时执行已到期时按 query 处理（定时器可能稍有延迟） */
  private getEffectivePermissionMode(): AgentMcpPermissionMode {
    const settings = appSettingsManager.getSettings().agentMcp
    if (
      settings.permissionMode === 'execute' &&
      settings.executeUntil &&
      Date.parse(settings.executeUntil) <= Date.now()
    ) {
      void this.expireExecuteMode()
      return 'query'
    }
    return settings.permissionMode
  }

  private scheduleExecuteExpiry(): void {
    if (this.executeExpiryTimer) {
      clearTimeout(this.executeExpiryTimer)
      this.executeExpiryTimer = null
    }
    const settings = appSettingsManager.getSettings().agentMcp
    if (settings.permissionMode !== 'execute' || !settings.executeUntil) return
    const remaining = Date.parse(settings.executeUntil) - Date.now()
    if (!Number.isFinite(remaining)) return
    if (remaining <= 0) {
      void this.expireExecuteMode()
      return
    }
    this.executeExpiryTimer = setTimeout(
      () => {
        this.executeExpiryTimer = null
        this.scheduleExecuteExpiry()
      },
      Math.min(remaining, 2_147_483_647)
    )
    this.executeExpiryTimer.unref?.()
  }

  private expiring = false

  private async expireExecuteMode(): Promise<void> {
    if (this.expiring) return
    const settings = appSettingsManager.getSettings().agentMcp
    if (
      settings.permissionMode !== 'execute' ||
      !settings.executeUntil ||
      Date.parse(settings.executeUntil) > Date.now()
    ) {
      return
    }
    this.expiring = true
    try {
      await this.setPermissionMode('query', {}, 'expired')
      logger.logInfo('system', 'Agent 限时执行模式已到期，已切回查询模式')
    } finally {
      this.expiring = false
    }
  }

  private async requireWriteAccess(
    call: ToolCall,
    tool: McpApprovalRequest['tool'],
    details: Record<string, unknown>,
    signal: AbortSignal
  ): Promise<AgentMcpPermissionMode> {
    this.throwIfAborted(signal)
    const permissionMode = this.getEffectivePermissionMode()
    if (permissionMode === 'query') {
      throw new McpToolDeniedError('denied', 'Agent 当前为“查询”模式，写入和修改操作已被服务端拒绝')
    }
    if (permissionMode === 'execute') return permissionMode

    const connectionId = String(details.connectionId || '')
    const content = String((tool === 'execute_command' ? details.command : details.content) || '')
    const rememberKey = sha256(
      [tool, connectionId, String(details.filePath || ''), content].join('\u0000')
    )
    const contentSha256 = sha256(content)
    const auditApproval = (outcome: string, extraDetails: Record<string, unknown> = {}) =>
      auditLogManager.log(AuditAction.MCP_APPROVAL, {
        resource: tool,
        sessionId: connectionId,
        details: {
          tool,
          connectionId,
          ...(call.sessionName ? { sessionName: call.sessionName } : {}),
          ...(call.clientName ? { clientName: call.clientName } : {}),
          outcome,
          contentSha256,
          ...(tool === 'execute_command'
            ? { command: this.redactForAudit(content) }
            : { filePath: details.filePath, bytes: details.bytes }),
          ...extraDetails
        },
        success: outcome === 'approved' || outcome === 'auto-approved',
        force: true
      })

    const rememberedUntil = this.rememberedApprovals.get(rememberKey)
    if (rememberedUntil && rememberedUntil > Date.now()) {
      call.details.approval = 'auto-approved (remembered)'
      auditApproval('auto-approved', { note: 'auto-approved (remembered)' })
    } else {
      if (rememberedUntil) this.rememberedApprovals.delete(rememberKey)
      const outcome = await this.enqueueApproval(call, tool, details, signal)
      if (!outcome.approved) {
        const { status, message, auditOutcome } = this.describeApprovalFailure(outcome)
        auditApproval(auditOutcome, outcome.reason ? { reason: outcome.reason } : {})
        throw new McpToolDeniedError(status, message)
      }
      auditApproval('approved', outcome.remember ? { rememberForSession: true } : {})
      if (outcome.remember) {
        this.rememberedApprovals.set(rememberKey, Date.now() + REMEMBER_APPROVAL_MS)
      }
      call.details.approval = outcome.remember ? 'approved (remember 30 min)' : 'approved'
    }

    this.throwIfAborted(signal)
    if (this.getEffectivePermissionMode() === 'query') {
      throw new McpToolDeniedError('denied', 'Agent 当前为“查询”模式，写入和修改操作已被服务端拒绝')
    }
    // The session may have dropped while the user was deciding.
    this.requireConnectedConnection(connectionId)
    return permissionMode
  }

  private describeApprovalFailure(outcome: Extract<ApprovalOutcome, { approved: false }>): {
    status: Exclude<McpActivityStatus, 'success'>
    message: string
    auditOutcome: string
  } {
    switch (outcome.kind) {
      case 'denied':
        return {
          status: 'denied',
          auditOutcome: 'denied',
          message: `MShell 用户拒绝了此操作${outcome.reason ? `，理由：${outcome.reason}` : ''}。请勿在未获用户同意的情况下改用其它方式执行。`
        }
      case 'timeout':
        return {
          status: 'timeout',
          auditOutcome: 'timeout',
          message: `MShell 用户未在 ${MCP_APPROVAL_TIMEOUT_MS / 1000} 秒内确认，操作已取消。可提醒用户查看 MShell 后重试。`
        }
      case 'queue-timeout':
        return {
          status: 'timeout',
          auditOutcome: 'timeout',
          message: `等待确认超过 ${MAX_APPROVAL_QUEUE_WAIT_MS / 60_000} 分钟（前面还有其它待确认请求），操作已取消。`
        }
      case 'busy':
        return {
          status: 'error',
          auditOutcome: 'rejected-queue-full',
          message: '待确认请求过多，请稍后重试'
        }
      default:
        return {
          status: 'cancelled',
          auditOutcome: 'cancelled',
          message: `确认已取消${outcome.reason ? `：${outcome.reason}` : ''}（权限模式变化、MShell 锁屏、服务停止或 Agent 断开连接）`
        }
    }
  }

  private createWriteRequest(
    ...signals: Array<AbortSignal | undefined>
  ): { controller: AbortController; signal: AbortSignal } {
    const controller = new AbortController()
    this.activeWriteControllers.add(controller)
    return {
      controller,
      signal: linkAbortSignals(controller.signal, ...signals)
    }
  }

  private cancelActiveWrites(): void {
    for (const controller of this.activeWriteControllers) {
      controller.abort()
    }
  }

  private throwIfAborted(signal: AbortSignal): void {
    if (signal.aborted) {
      throw new McpToolDeniedError('cancelled', 'Agent 写操作已因权限模式切换或请求取消而终止')
    }
  }

  private enqueueApproval(
    call: ToolCall,
    tool: McpApprovalRequest['tool'],
    details: Record<string, unknown>,
    signal: AbortSignal
  ): Promise<ApprovalOutcome> {
    if (this.waitingApprovals >= MAX_PENDING_APPROVALS) {
      return Promise.resolve({ approved: false, kind: 'busy' })
    }
    this.waitingApprovals++
    this.scheduleStatus()
    const generation = this.approvalGeneration

    return new Promise<ApprovalOutcome>((resolve) => {
      let finished = false
      let dispatched = false
      const finish = (outcome: ApprovalOutcome) => {
        if (finished) return
        finished = true
        clearTimeout(queueTimer)
        signal.removeEventListener('abort', onQueuedAbort)
        this.waitingApprovals--
        this.scheduleStatus()
        resolve(outcome)
      }
      // 排队等待（尚未弹出）期间的总等待上限
      const queueTimer = setTimeout(() => {
        if (!dispatched) finish({ approved: false, kind: 'queue-timeout' })
      }, MAX_APPROVAL_QUEUE_WAIT_MS)
      const onQueuedAbort = () => {
        if (!dispatched) finish({ approved: false, kind: 'cancelled', reason: 'Agent 已断开连接' })
      }
      signal.addEventListener('abort', onQueuedAbort, { once: true })

      const turn = this.approvalQueue.then(async () => {
        if (finished) return
        if (generation !== this.approvalGeneration) {
          finish({ approved: false, kind: 'cancelled', reason: this.lastCancelReason })
          return
        }
        if (signal.aborted) {
          finish({ approved: false, kind: 'cancelled', reason: 'Agent 已断开连接' })
          return
        }
        dispatched = true
        clearTimeout(queueTimer)
        signal.removeEventListener('abort', onQueuedAbort)
        finish(await this.dispatchApproval(call, tool, details, signal))
      })
      this.approvalQueue = turn.then(
        () => undefined,
        () => undefined
      )
    })
  }

  private lastCancelReason: string | undefined

  private async dispatchApproval(
    call: ToolCall,
    tool: McpApprovalRequest['tool'],
    details: Record<string, unknown>,
    signal: AbortSignal
  ): Promise<ApprovalOutcome> {
    const generation = this.approvalGeneration
    const currentMode = this.getEffectivePermissionMode()
    if (currentMode === 'query') return { approved: false, kind: 'cancelled', reason: '已切换到查询模式' }
    if (currentMode === 'execute') return { approved: true, remember: false }

    const window =
      BrowserWindow.getFocusedWindow() ||
      BrowserWindow.getAllWindows().find((candidate) => !candidate.isDestroyed())
    if (!window || window.isDestroyed()) {
      return { approved: false, kind: 'cancelled', reason: 'MShell 窗口不可用' }
    }

    const connectionId = String(details.connectionId || '')
    const options = sshConnectionManager.getConnection(connectionId)?.options
    const target: McpApprovalTarget | undefined = options
      ? {
          host: options.host,
          port: options.port,
          username: options.username,
          sessionName: options.sessionName || ''
        }
      : undefined
    const targetLine = target
      ? `目标主机：${target.sessionName ? `${target.sessionName} ` : ''}(${target.username}@${target.host}:${target.port})`
      : `SSH 会话：${connectionId}`

    const content = String((tool === 'execute_command' ? details.command : details.content) || '')
    const filePath = tool === 'write_remote_file' ? String(details.filePath || '') : undefined
    const previous =
      tool === 'write_remote_file' && filePath
        ? await this.readPreviousContent(connectionId, filePath, signal)
        : undefined
    if (signal.aborted) return { approved: false, kind: 'cancelled', reason: 'Agent 已断开连接' }
    if (generation !== this.approvalGeneration) {
      return { approved: false, kind: 'cancelled', reason: this.lastCancelReason }
    }

    const approvalId = randomUUID()
    const requestedAt = new Date()
    const request: McpApprovalRequest = {
      approvalId,
      tool,
      connectionId,
      target,
      summary:
        tool === 'execute_command'
          ? [targetLine, '执行远程命令：', content].join('\n')
          : [
              targetLine,
              `写入远程文件：${filePath}`,
              `内容大小：${Number(details.bytes) || 0} 字节`,
              `SHA-256：${String(details.contentSha256 || '')}`
            ].join('\n'),
      content,
      requestedAt: requestedAt.toISOString(),
      expiresAt: new Date(requestedAt.getTime() + MCP_APPROVAL_TIMEOUT_MS).toISOString(),
      warnings: analyzeApprovalWarnings(content),
      dangers: detectApprovalDangers(tool, content, filePath),
      queueLength: Math.max(1, this.waitingApprovals),
      ...(call.clientName ? { clientName: call.clientName } : {}),
      ...(previous
        ? { previousContent: previous.content, previousContentTruncated: previous.truncated }
        : {})
    }

    return new Promise<ApprovalOutcome>((resolve) => {
      const onAbort = () => settle(false, 'cancelled', { cancelReason: 'Agent 已断开连接' })
      const timeout = setTimeout(() => settle(false, 'timeout'), MCP_APPROVAL_TIMEOUT_MS)
      let stopAttention: () => void = () => undefined
      const settle: PendingApproval['settle'] = (approved, reason, decision) => {
        if (!this.pendingApprovals.delete(approvalId)) return
        clearTimeout(timeout)
        signal.removeEventListener('abort', onAbort)
        stopAttention()
        // The renderer closes its own dialog when the user answers; otherwise tell it to.
        if (reason !== 'resolved' && !window.isDestroyed()) {
          const closed: McpApprovalClosed = { approvalId, reason }
          window.webContents.send('mcp:approval-closed', closed)
        }
        this.scheduleStatus()
        if (approved) {
          resolve({ approved: true, remember: decision?.rememberForSession === true })
        } else if (reason === 'resolved') {
          resolve({ approved: false, kind: 'denied', reason: decision?.reason })
        } else if (reason === 'timeout') {
          resolve({ approved: false, kind: 'timeout' })
        } else {
          resolve({ approved: false, kind: 'cancelled', reason: decision?.cancelReason })
        }
      }

      this.pendingApprovals.set(approvalId, { settle })
      signal.addEventListener('abort', onAbort, { once: true })
      window.webContents.send('mcp:approval-request', request)
      stopAttention = this.requestAttention(window, request)
      this.scheduleStatus()
    })
  }

  /** 读取远程原文件（用于确认弹窗对比），最多 64 KB、5 秒；不存在或失败时返回 undefined */
  private async readPreviousContent(
    connectionId: string,
    filePath: string,
    signal: AbortSignal
  ): Promise<{ content: string; truncated: boolean } | undefined> {
    try {
      const preview = await awaitWithAbort(
        (async () => {
          await this.ensureSftp(connectionId)
          return sftpManager.readFilePreview(connectionId, filePath, PREVIOUS_CONTENT_MAX_BYTES)
        })(),
        signal,
        PREVIOUS_CONTENT_TIMEOUT_MS
      )
      if (!preview || typeof preview.data !== 'string') return undefined
      return { content: preview.data, truncated: preview.truncated === true }
    } catch {
      return undefined
    }
  }

  /** 窗口未聚焦时：系统通知 + 任务栏闪烁；保持原有的还原/显示/聚焦行为 */
  private requestAttention(window: BrowserWindow, request: McpApprovalRequest): () => void {
    let wasFocused = true
    try {
      wasFocused = typeof window.isFocused === 'function' ? window.isFocused() : true
    } catch {
      wasFocused = true
    }
    const focusWindow = () => {
      if (window.isDestroyed()) return
      if (window.isMinimized()) window.restore()
      window.show()
      window.focus()
    }
    focusWindow()
    if (wasFocused) return () => undefined

    let notification: Notification | undefined
    try {
      if (Notification.isSupported()) {
        const firstLine =
          request.tool === 'execute_command'
            ? request.content.split('\n')[0]
            : `写入 ${request.summary.split('\n')[1]?.replace('写入远程文件：', '') || ''}`
        const target = request.target?.sessionName || request.target?.host || request.connectionId
        notification = new Notification({
          title: 'MShell：Agent 请求确认',
          body: `${request.tool}${target ? ` @ ${target}` : ''}\n${firstLine.slice(0, 120)}`
        })
        notification.on('click', focusWindow)
        notification.show()
      }
    } catch {
      notification = undefined
    }

    const stopFlash = () => {
      try {
        if (!window.isDestroyed() && typeof window.flashFrame === 'function') window.flashFrame(false)
      } catch {
        // ignore
      }
    }
    try {
      if (typeof window.flashFrame === 'function') window.flashFrame(true)
      if (typeof window.once === 'function') window.once('focus', stopFlash)
    } catch {
      // ignore
    }
    return () => {
      stopFlash()
      try {
        if (typeof window.removeListener === 'function') window.removeListener('focus', stopFlash)
        notification?.close()
      } catch {
        // ignore
      }
    }
  }

  private rejectPendingApprovals(reason?: string): void {
    this.approvalGeneration++
    this.lastCancelReason = reason
    for (const pending of Array.from(this.pendingApprovals.values())) {
      pending.settle(false, 'cancelled', { cancelReason: reason })
    }
    this.scheduleStatus()
  }

  private formatCommandOutput(
    call: ToolCall,
    execution: {
      stdout: string
      stderr: string
      exitCode: number | null
      signal?: string
    }
  ) {
    const stdout = truncateUtf8(execution.stdout, MAX_QUERY_OUTPUT_BYTES)
    const stderr = truncateUtf8(execution.stderr, MAX_QUERY_OUTPUT_BYTES)
    return {
      result: {
        exitCode: execution.exitCode,
        ...(execution.signal ? { signal: execution.signal } : {}),
        output: this.redact(call, stdout.text),
        outputBytes: stdout.bytes,
        truncated: stdout.truncated,
        stderr: this.redact(call, stderr.text),
        stderrBytes: stderr.bytes,
        stderrTruncated: stderr.truncated
      },
      // Command output may contain secrets, so the audit log only keeps sizes.
      audit: {
        exitCode: execution.exitCode,
        outputBytes: stdout.bytes,
        stderrBytes: stderr.bytes,
        truncated: stdout.truncated || stderr.truncated
      }
    }
  }

  private getCommandAuditDetails(command: string): {
    commandSha256: string
    commandLength: number
  } {
    const normalizedCommand = command.trim()
    return {
      commandSha256: sha256(normalizedCommand),
      commandLength: normalizedCommand.length
    }
  }

  private requireConnectedConnection(connectionId: string): SSHConnection {
    const connection = sshConnectionManager.getConnection(connectionId)
    if (!connection) {
      throw new Error(
        `未找到 SSH 会话：${connectionId}。请先调用 list_ssh_sessions 获取当前已连接会话的 connectionId`
      )
    }
    if (connection.status !== 'connected') {
      throw new Error(`SSH 会话当前不可用，状态为：${connection.status}。请在 MShell 中重新连接后重试`)
    }
    return connection
  }

  private async ensureSftp(connectionId: string): Promise<void> {
    const connection = this.requireConnectedConnection(connectionId)
    if (sftpManager.hasSFTP(connectionId, connection.client)) return

    await sftpManager.initSFTP(connectionId, connection.client)
  }

  private toToolResult(payload: unknown, redactions = 0) {
    const content: Array<{ type: 'text'; text: string }> = [
      {
        type: 'text' as const,
        text: JSON.stringify(payload, null, 2)
      }
    ]
    if (redactions > 0) {
      content.push({ type: 'text' as const, text: REDACTION_NOTE(redactions).trim() })
    }
    return { content }
  }

  private parseMcpResponse(text: string, contentType: string | null): any {
    if (contentType?.includes('application/json')) return JSON.parse(text)
    const dataLines = text
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice('data:'.length).trim())
    for (const line of dataLines) {
      try {
        const message = JSON.parse(line)
        if (message && (message.result !== undefined || message.error !== undefined)) return message
      } catch {
        // continue
      }
    }
    throw new Error('无法解析 MCP 响应')
  }

  private auditConfigChange(details: Record<string, unknown>, result: McpOperationResult): void {
    auditLogManager.log(AuditAction.MCP_CONFIG_CHANGE, {
      resource: 'agent-mcp',
      details,
      success: result.success,
      errorMessage: result.error,
      force: true
    })
  }

  private isAuthorized(req: IncomingMessage): boolean {
    const authorization = req.headers.authorization
    if (typeof authorization !== 'string') return false

    const match = /^Bearer\s+(.+)$/i.exec(authorization.trim())
    if (!match) return false

    const expected = Buffer.from(appSettingsManager.getSettings().agentMcp.token)
    const received = Buffer.from(match[1])
    return expected.length === received.length && timingSafeEqual(expected, received)
  }

  private isAllowedHost(req: IncomingMessage): boolean {
    const hostHeader = req.headers.host?.toLowerCase()
    if (!hostHeader) return false

    const port = appSettingsManager.getSettings().agentMcp.port
    return new Set([
      `127.0.0.1:${port}`,
      `localhost:${port}`,
      `[::1]:${port}`,
      '127.0.0.1',
      'localhost',
      '[::1]'
    ]).has(hostHeader)
  }

  private sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
    if (res.headersSent) return
    res.statusCode = statusCode
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify(payload))
  }

  private sendToWindows(channel: string, payload: unknown): void {
    BrowserWindow.getAllWindows().forEach((window) => {
      if (!window.isDestroyed()) {
        window.webContents.send(channel, payload)
      }
    })
  }

  /** 状态变化合并后再推送，避免高频请求刷屏 */
  private scheduleStatus(): void {
    if (this.statusTimer) return
    this.statusTimer = setTimeout(() => {
      this.statusTimer = null
      try {
        this.sendToWindows('mcp:status', this.getStatus())
      } catch {
        // 窗口已关闭等情况忽略
      }
    }, STATUS_THROTTLE_MS)
    this.statusTimer.unref?.()
  }

  private broadcastSettingsChanged(): void {
    const settings = appSettingsManager.getSettings()
    this.sendToWindows('settings:changed', settings)
  }
}

export const mcpServerManager = new MCPServerManager()
