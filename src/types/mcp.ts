/** 本机 Agent / MCP 接入：主进程与界面共用的类型 */

export type McpPermissionMode = 'query' | 'confirm' | 'execute'

export interface McpStatus {
  enabled: boolean
  permissionMode: McpPermissionMode
  /** @deprecated 兼容旧版字段 */
  allowWriteEnabled: boolean
  running: boolean
  /** 启用但启动失败时的可读原因（如端口被占用） */
  lastError?: string
  host: '127.0.0.1'
  port: number
  endpoint: string
  token: string
  /** 读取远程敏感文件 / 输出打码保护，默认开启 */
  protectSecrets: boolean
  /** 限时执行模式的到期时间（ISO），到期自动切回 query */
  executeUntil?: string
  activeRequests: number
  pendingApprovals: number
}

export type McpApprovalTool = 'write_remote_file' | 'execute_command'

export interface McpApprovalTarget {
  host: string
  port: number
  username: string
  sessionName: string
}

export interface McpApprovalRequest {
  approvalId: string
  tool: McpApprovalTool
  connectionId: string
  target?: McpApprovalTarget
  summary: string
  /** 用户要批准的完整命令或文件内容 */
  content: string
  requestedAt: string
  expiresAt: string
  /** 内容中的可疑点：多行、超长、不可见字符、双向控制符、ANSI 转义等 */
  warnings: string[]
  /** 命中的危险操作说明（rm -rf、dd、mkfs、写 /etc 等） */
  dangers: string[]
  /** 包括本请求在内，等待确认的请求数 */
  queueLength: number
  /** 发起请求的 MCP 客户端（来自 initialize 的 clientInfo） */
  clientName?: string
  /** write_remote_file：远程原文件内容（不存在时为 undefined，过大时截断） */
  previousContent?: string
  previousContentTruncated?: boolean
}

export interface McpApprovalDecisionOptions {
  /** 30 分钟内同一连接上的完全相同请求不再询问 */
  rememberForSession?: boolean
  /** 拒绝理由，会返回给 Agent */
  reason?: string
}

export interface McpApprovalClosed {
  approvalId: string
  reason: 'resolved' | 'timeout' | 'cancelled'
}

export type McpActivityStatus = 'success' | 'error' | 'denied' | 'timeout' | 'cancelled'

export interface McpActivityEntry {
  id: string
  time: string
  tool: string
  clientName?: string
  connectionId?: string
  sessionName?: string
  /** 命令、SQL、路径等摘要（已截断，已打码） */
  summary: string
  status: McpActivityStatus
  durationMs: number
  /** 写操作（execute_command / write_remote_file） */
  write: boolean
  permissionMode: McpPermissionMode
  error?: string
}

export interface McpClientInfo {
  name: string
  version?: string
  firstSeenAt: string
  lastSeenAt: string
  requestCount: number
}

export type McpClientKind = 'claude' | 'codex' | 'cursor'

export interface McpClientSnippet {
  /** 推荐的一条命令（可直接在终端执行），没有时为空 */
  command?: string
  /** 配置文件内容片段 */
  config: string
  /** 配置文件语言，用于界面显示 */
  language: 'json' | 'toml'
  /** 配置文件路径（按当前系统给出） */
  path: string
  /** 需要用户另外执行的环境变量设置命令（持久化写法） */
  envCommand?: string
  notes: string[]
}

export type McpClientSnippets = Record<McpClientKind, McpClientSnippet> & {
  generic: { endpoint: string; header: string }
}

export interface McpWriteClientConfigResult {
  path: string
  /** 写入前的备份路径（原文件存在时） */
  backupPath?: string
  /** 写入后的完整内容（dryRun 时为预览） */
  preview: string
  written: boolean
  /** 已有 mshell 配置被更新（而非新增） */
  updated: boolean
}

export interface McpTestResult {
  latencyMs: number
  serverName?: string
  serverVersion?: string
  toolCount?: number
}
