import type { AppAppearance, NavigationMode } from '../../src/utils/app-appearance'
import * as fs from 'fs'
import * as path from 'path'
import { app, safeStorage } from 'electron'
import { randomBytes } from 'node:crypto'
import type { TerminalBackgroundConfig } from '../../src/types/terminal-background'

// 快捷键配置
export interface ShortcutConfig {
  key: string // 空字符串表示未配置/已清除
  ctrl?: boolean
  alt?: boolean
  shift?: boolean
  description: string
}

export interface TerminalShortcutConfig {
  key: string
  ctrl: boolean
  alt: boolean
  shift: boolean
  description: string
}

export type AgentMcpPermissionMode = 'query' | 'confirm' | 'execute'

export interface AgentMcpSettings {
  enabled: boolean
  permissionMode: AgentMcpPermissionMode
  /** @deprecated Compatibility mirror for older settings and clients. */
  allowWriteEnabled: boolean
  host: '127.0.0.1'
  port: number
  token: string
  /** 阻止读取远程敏感文件并对只读工具输出打码，默认开启 */
  protectSecrets: boolean
  /** 限时执行模式到期时间（ISO），到期自动切回 query */
  executeUntil?: string
}

const TOKEN_ENCRYPTED_PREFIX = 'safe:v1:'

/** safeStorage 是否可用（Linux 需在 app ready 之后；测试环境可能没有 safeStorage） */
function canUseSafeStorage(): boolean {
  try {
    return typeof safeStorage?.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

export interface AppSettings {
  general: {
    language: 'zh-CN' | 'en-US'
    theme: 'light' | 'dark' | 'auto'
    appearance: AppAppearance
    navigationMode?: NavigationMode
    startWithSystem: boolean
    minimizeToTray: boolean
    closeToTray: boolean
    enableAuditLog: boolean
    enableSystemLog: boolean
  }
  terminal: {
    fontSize: number
    fontFamily: string
    theme: string
    scrollback: number
    cursorStyle: 'block' | 'underline' | 'bar'
    cursorBlink: boolean
    rendererType: 'auto' | 'webgl' | 'canvas' | 'dom'
    copyOnSelect?: boolean
    background?: TerminalBackgroundConfig
  }
  sftp: {
    maxConcurrentTransfers: number
    defaultLocalPath: string
    confirmBeforeDelete: boolean
    showHiddenFiles: boolean
  }
  ssh: {
    timeout: number
    keepalive: boolean
    keepaliveInterval: number
    autoReconnect?: boolean
    maxReconnectAttempts?: number
    reconnectInterval?: number
    commandAutocomplete?: boolean
    aiCommandSuggest?: boolean
    riskWarning?: boolean
    commandCorrection?: boolean
    commandExplain?: boolean
  }
  security: {
    savePasswords: boolean
    sessionTimeout: number
    verifyHostKey: boolean
  }
  updates: {
    autoCheck: boolean
    autoDownload: boolean
  }
  agentMcp: AgentMcpSettings
  // 全局快捷键配置
  shortcuts?: Record<string, ShortcutConfig>
  // 终端内快捷键配置
  terminalShortcuts?: Record<string, TerminalShortcutConfig>
}

class AppSettingsManager {
  private settingsFile: string
  private settings: AppSettings

  constructor() {
    const userDataPath = app.getPath('userData')
    this.settingsFile = path.join(userDataPath, 'settings.json')
    this.settings = this.getDefaultSettings()
    this.load()
  }

  private getDefaultSettings(): AppSettings {
    return {
      general: {
        language: 'en-US',
        theme: 'dark',
        appearance: 'modern',
        navigationMode: 'auto',
        startWithSystem: false,
        minimizeToTray: false,
        closeToTray: false,
        enableAuditLog: true,
        enableSystemLog: true
      },
      terminal: {
        fontSize: 14,
        fontFamily: 'Consolas, monospace',
        theme: 'dark',
        scrollback: 10000,
        cursorStyle: 'block',
        cursorBlink: true,
        rendererType: 'auto',
        copyOnSelect: false,
        background: {
          enabled: false,
          source: 'url',
          image: '',
          opacity: 18,
          fit: 'cover'
        }
      },
      sftp: {
        maxConcurrentTransfers: 3,
        defaultLocalPath: this.getSystemDownloadsPath(),
        confirmBeforeDelete: true,
        showHiddenFiles: false
      },
      ssh: {
        timeout: 30,
        keepalive: true,
        keepaliveInterval: 60,
        autoReconnect: true,
        maxReconnectAttempts: 3,
        reconnectInterval: 5,
        commandAutocomplete: false,
        aiCommandSuggest: false,
        riskWarning: true,
        commandCorrection: true,
        commandExplain: false
      },
      security: {
        savePasswords: true,
        sessionTimeout: 0,
        verifyHostKey: true
      },
      updates: {
        autoCheck: true,
        autoDownload: false
      },
      agentMcp: {
        enabled: false,
        permissionMode: 'query',
        allowWriteEnabled: false,
        host: '127.0.0.1',
        port: 47821,
        token: randomBytes(32).toString('base64url'),
        protectSecrets: true
      }
    }
  }

  private getSystemDownloadsPath(): string {
    return app.getPath('downloads')
  }

  private isExistingDirectory(value?: string | null): value is string {
    if (!value || typeof value !== 'string') return false

    try {
      return fs.existsSync(value) && fs.statSync(value).isDirectory()
    } catch {
      return false
    }
  }

  private normalizeDefaultLocalPath(value?: string | null): string {
    if (this.isExistingDirectory(value)) {
      return value
    }

    return this.getSystemDownloadsPath()
  }

  private normalizeAgentMcpSettings(value?: Partial<AgentMcpSettings> | null): AgentMcpSettings {
    const port =
      typeof value?.port === 'number' &&
      Number.isInteger(value.port) &&
      value.port >= 1024 &&
      value.port <= 65535
        ? value.port
        : 47821

    const permissionMode: AgentMcpPermissionMode =
      value?.permissionMode === 'query' ||
      value?.permissionMode === 'confirm' ||
      value?.permissionMode === 'execute'
        ? value.permissionMode
        : value?.allowWriteEnabled === true
          ? 'execute'
          : 'query'

    const executeUntilTime =
      permissionMode === 'execute' && typeof value?.executeUntil === 'string'
        ? Date.parse(value.executeUntil)
        : NaN

    return {
      enabled: value?.enabled === true,
      permissionMode,
      allowWriteEnabled: permissionMode === 'execute',
      host: '127.0.0.1',
      port,
      token:
        typeof value?.token === 'string' && value.token.trim().length >= 32
          ? value.token
          : randomBytes(32).toString('base64url'),
      protectSecrets: value?.protectSecrets !== false,
      ...(Number.isFinite(executeUntilTime)
        ? { executeUntil: new Date(executeUntilTime).toISOString() }
        : {})
    }
  }

  /**
   * 令牌静态加密：settings.json 中保存 safe:v1: 密文，内存中为明文。
   * 兼容旧版明文令牌（下次保存时自动加密）。解密暂不可用时（如 Linux 在 app ready 之前）
   * 保留密文，待 resolvePendingSecrets() 再解密，期间写盘仍写回原密文，不会丢失令牌。
   */
  private pendingEncryptedToken: string | null = null
  private tokenStoredPlaintext = false

  private decodeStoredToken(raw: unknown): unknown {
    if (typeof raw !== 'string' || !raw.startsWith(TOKEN_ENCRYPTED_PREFIX)) {
      this.tokenStoredPlaintext = typeof raw === 'string'
      return raw
    }
    if (!canUseSafeStorage()) {
      this.pendingEncryptedToken = raw
      return raw
    }
    try {
      this.pendingEncryptedToken = null
      return safeStorage.decryptString(Buffer.from(raw.slice(TOKEN_ENCRYPTED_PREFIX.length), 'base64'))
    } catch (error) {
      // 换机器或系统钥匙串变化导致无法解密：重新生成令牌，客户端需要更新配置
      console.error('Failed to decrypt Agent MCP token, a new token will be generated:', error)
      this.pendingEncryptedToken = null
      return undefined
    }
  }

  private encodeTokenForDisk(token: string): string {
    if (this.pendingEncryptedToken && token === this.pendingEncryptedToken) return token
    if (!canUseSafeStorage()) return token
    try {
      return TOKEN_ENCRYPTED_PREFIX + safeStorage.encryptString(token).toString('base64')
    } catch {
      return token
    }
  }

  /** app ready 后调用：解密启动时无法解密的令牌 */
  resolvePendingSecrets(): void {
    if (!canUseSafeStorage()) return
    if (this.tokenStoredPlaintext) {
      // 旧版明文令牌：迁移为密文保存
      this.tokenStoredPlaintext = false
      void this.save()
    }
    const pending = this.pendingEncryptedToken
    if (!pending || this.settings.agentMcp.token !== pending) return
    const decoded = this.decodeStoredToken(pending)
    this.settings.agentMcp = this.normalizeAgentMcpSettings({
      ...this.settings.agentMcp,
      token: typeof decoded === 'string' ? decoded : undefined
    })
    void this.save()
  }

  private load(): void {
    try {
      if (fs.existsSync(this.settingsFile)) {
        const data = fs.readFileSync(this.settingsFile, 'utf-8')
        const loaded = JSON.parse(data)
        this.settings = {
          ...this.settings,
          ...loaded,
          general: { ...this.settings.general, ...loaded.general },
          terminal: {
            ...this.settings.terminal,
            ...loaded.terminal,
            background: {
              ...this.settings.terminal.background,
              ...loaded.terminal?.background
            }
          },
          sftp: { ...this.settings.sftp, ...loaded.sftp },
          ssh: { ...this.settings.ssh, ...loaded.ssh },
          security: { ...this.settings.security, ...loaded.security },
          updates: { ...this.settings.updates, ...loaded.updates },
          agentMcp: this.normalizeAgentMcpSettings(
            loaded.agentMcp && typeof loaded.agentMcp === 'object'
              ? { ...loaded.agentMcp, token: this.decodeStoredToken(loaded.agentMcp.token) }
              : loaded.agentMcp
          ),
          shortcuts: loaded.shortcuts ?? this.settings.shortcuts,
          terminalShortcuts: loaded.terminalShortcuts ?? this.settings.terminalShortcuts
        }
        this.settings.sftp.defaultLocalPath = this.normalizeDefaultLocalPath(
          this.settings.sftp.defaultLocalPath
        )
      }
    } catch (error) {
      console.error('Failed to load settings:', error)
    }
  }

  private async save(): Promise<void> {
    try {
      const data = JSON.stringify(
        {
          ...this.settings,
          agentMcp: {
            ...this.settings.agentMcp,
            token: this.encodeTokenForDisk(this.settings.agentMcp.token)
          }
        },
        null,
        2
      )
      await fs.promises.writeFile(this.settingsFile, data)
    } catch (error) {
      console.error('Failed to save settings:', error)
    }
  }

  getSettings(): AppSettings {
    return { ...this.settings }
  }

  async updateSettings(updates: Partial<AppSettings>): Promise<void> {
    this.settings = {
      ...this.settings,
      ...updates,
      general: { ...this.settings.general, ...updates.general },
      terminal: {
        ...this.settings.terminal,
        ...updates.terminal,
        background: {
          ...this.settings.terminal.background,
          ...updates.terminal?.background
        }
      },
      sftp: { ...this.settings.sftp, ...updates.sftp },
      ssh: { ...this.settings.ssh, ...updates.ssh },
      security: { ...this.settings.security, ...updates.security },
      updates: { ...this.settings.updates, ...updates.updates },
      agentMcp: this.normalizeAgentMcpSettings({
        ...this.settings.agentMcp,
        ...(updates.agentMcp || {})
      }),
      shortcuts: updates.shortcuts !== undefined ? updates.shortcuts : this.settings.shortcuts,
      terminalShortcuts:
        updates.terminalShortcuts !== undefined
          ? updates.terminalShortcuts
          : this.settings.terminalShortcuts
    }
    this.settings.sftp.defaultLocalPath = this.normalizeDefaultLocalPath(
      this.settings.sftp.defaultLocalPath
    )
    await this.save()
  }

  /**
   * 获取快捷键配置
   * @param id 快捷键 ID
   * @returns 快捷键配置，如果未配置或已清除返回 null
   */
  getShortcut(id: string): ShortcutConfig | null {
    const shortcut = this.settings.shortcuts?.[id]
    // 如果快捷键不存在或 key 为空，返回 null
    if (!shortcut || !shortcut.key) {
      return null
    }
    return shortcut
  }

  /**
   * 检查快捷键是否匹配
   * @param id 快捷键 ID
   * @param key 按键
   * @param ctrl Ctrl 键
   * @param alt Alt 键
   * @param shift Shift 键
   * @returns 是否匹配
   */
  matchShortcut(id: string, key: string, ctrl: boolean, alt: boolean, shift: boolean): boolean {
    const shortcut = this.getShortcut(id)
    if (!shortcut) return false

    return (
      shortcut.key.toLowerCase() === key.toLowerCase() &&
      !!shortcut.ctrl === ctrl &&
      !!shortcut.alt === alt &&
      !!shortcut.shift === shift
    )
  }

  async resetToDefaults(): Promise<void> {
    this.settings = this.getDefaultSettings()
    await this.save()
  }
}

export const appSettingsManager = new AppSettingsManager()
