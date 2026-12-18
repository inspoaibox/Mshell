export interface Fail2BanEnvironment {
  osId: string
  osName: string
  versionId: string
  packageManager: string
  needsPrivilege: boolean
  canSudo: boolean
}

export interface Fail2BanJail {
  name: string
  currentlyFailed: number
  totalFailed: number
  currentlyBanned: number
  totalBanned: number
  bannedIps: string[]
}

/** sshd Jail 的当前状态与参数（时间单位：秒；bantime 为 -1 表示永久） */
export interface Fail2BanSshdState {
  /** sshd Jail 正在运行 */
  active: boolean
  /** 是否存在 MShell 写入的 /etc/fail2ban/jail.d/99-mshell-sshd.local */
  managedConfig: boolean
  /** 该配置文件中的 enabled 值 */
  managedEnabled?: string
  maxRetry?: number
  findTime?: number
  banTime?: number
  ignoreIps: string[]
  /** sshd 实际监听的端口（逗号分隔），读取失败时为当前连接端口 */
  sshPorts: string
}

/** 启用 SSH 防护的参数（时间单位：分钟；banTimeMinutes 为 -1 表示永久封禁） */
export interface Fail2BanSshdConfig {
  maxRetry: number
  findTimeMinutes: number
  banTimeMinutes: number
  ignoreIps: string[]
  sshPorts?: string
}

export interface Fail2BanOverview {
  installed: boolean
  version: string
  serviceStatus: string
  serviceError?: string
  running: boolean
  enabled: boolean
  environment: Fail2BanEnvironment
  jails: Fail2BanJail[]
  totalCurrentlyBanned: number
  totalBanned: number
  totalFailed: number
  warnings: string[]
  capturedAt: number
  /** 服务器看到的当前 SSH 连接来源 IP */
  clientIp?: string
  sshd: Fail2BanSshdState
}

export interface Fail2BanOperationResult {
  output: string
  /** 操作成功但需要用户注意的问题 */
  warnings?: string[]
  overview?: Fail2BanOverview
}
