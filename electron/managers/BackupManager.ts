/* global Buffer, NodeJS */

import { app, BrowserWindow } from 'electron'
import { basename, extname, isAbsolute, join, resolve, sep } from 'path'
import { promises as fs } from 'fs'
import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scrypt } from 'crypto'
import { fileURLToPath } from 'url'
import { promisify } from 'util'
import { sessionManager } from './SessionManager'
import { snippetManager } from './SnippetManager'
import { commandHistoryManager } from './CommandHistoryManager'
import { sshKeyManager } from './SSHKeyManager'
import { portForwardManager } from './PortForwardManager'
import { sessionTemplateManager } from './SessionTemplateManager'
import { taskSchedulerManager } from './TaskSchedulerManager'
import { workflowManager } from './WorkflowManager'
import { connectionStatsManager } from './ConnectionStatsManager'
import { auditLogManager } from './AuditLogManager'
import { transferRecordManager } from './TransferRecordManager'
import { sessionLockManager } from './SessionLockManager'
import { logger } from '../utils/logger'
import { credentialManager } from './CredentialManager'
import { stripAgentMcpForRestore, stripAgentMcpTokenForBackup } from '../utils/agent-mcp-backup'
import { isLocalTerminalBackground as isSyncLocalTerminalBackground } from '../../src/types/terminal-background'
import type { CategoryChanges, CollectionChanges } from '../../src/lib/sync/merge'

const scryptAsync = promisify(scrypt)
const TERMINAL_BACKGROUND_SCHEME = 'mshell-terminal-background'
const TERMINAL_BACKGROUND_BACKUP_MAX_SIZE = 20 * 1024 * 1024
const TERMINAL_BACKGROUND_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.bmp'
])

/**
 * 备份数据接口
 */
export interface TerminalBackgroundAssetBackup {
  image: string
  fileName: string
  data: string
  encoding?: 'base64'
}

export interface BackupData {
  version: string
  timestamp: string
  sessions: any[]
  sessionGroups: any[]
  snippets: any[]
  commandHistory: any[]
  sshKeys: any[]
  portForwards: any[]
  portForwardTemplates: any[]
  sessionTemplates: any[]
  scheduledTasks: any[]
  workflows: any[]
  settings: any
  backupConfig?: BackupConfig
  syncConfig?: any
  aiConfig?: any // AI 配置（可选，用于向后兼容）
  aiChatHistory?: any[] // AI 聊天历史（可选）
  aiTerminalChatHistory?: Record<string, any[]> // 终端 AI 聊天历史（可选） { filename: messages }
  // 新增数据类型
  connectionStats?: any[] // 连接统计
  auditLogs?: any[] // 审计日志
  transferRecords?: any[] // 传输记录
  lockConfig?: any // 锁定配置（不包含密码）
  quickCommands?: any[] // 快捷命令
  lazyScripts?: any[] // 懒人脚本
  terminalBackgroundAssets?: TerminalBackgroundAssetBackup[] // 本地终端背景图附件
}

/**
 * 备份配置接口
 */
export interface BackupConfig {
  enabled: boolean
  interval: number // 小时
  maxBackups: number
  backupDir?: string // 自定义备份目录
  lastBackup?: string
  autoBackupPassword?: string // 自动备份密码（加密存储）
}

/**
 * BackupManager - 管理数据备份与恢复
 */
export class BackupManager {
  private readonly REDACTED_SECRET = '__mshell_secret_configured__'
  private backupDir: string
  private configPath: string
  private config: BackupConfig
  private timer: NodeJS.Timeout | null = null
  private readonly ENCRYPTION_KEY = 'mshell-backup-encryption-key-v1'

  constructor() {
    this.backupDir = join(app.getPath('userData'), 'backups')
    this.configPath = join(app.getPath('userData'), 'backup-config.json')
    this.config = {
      enabled: false,
      interval: 24, // 默认24小时
      maxBackups: 10
    }
  }

  private broadcastSettingsChanged(settings: any): void {
    BrowserWindow.getAllWindows().forEach((win) => {
      win.webContents.send('settings:changed', settings)
    })
  }

  /**
   * 初始化备份管理器
   */
  async initialize(): Promise<void> {
    try {
      // 加载配置
      await this.loadConfig()
      await this.saveConfig()

      // 如果配置了自定义备份目录，使用它
      if (this.config.backupDir) {
        this.backupDir = this.config.backupDir
      }

      // 创建备份目录
      await fs.mkdir(this.backupDir, { recursive: true })

      // 启动自动备份
      if (this.config.enabled) {
        this.startAutoBackup()
      }
    } catch (error) {
      logger.logError('system', 'Failed to initialize backup manager', error as Error)
    }
  }

  /**
   * 加载备份配置
   */
  private async loadConfig(): Promise<void> {
    try {
      const data = await fs.readFile(this.configPath, 'utf-8')
      this.config = JSON.parse(data)
      if (this.config.autoBackupPassword) {
        this.config.autoBackupPassword = this.decryptMaybeEncrypted(this.config.autoBackupPassword)
      }
    } catch (error: any) {
      if (error.code !== 'ENOENT') {
        logger.logError('system', 'Failed to load backup config', error)
      }
    }
  }

  /**
   * 保存备份配置
   */
  private async saveConfig(): Promise<void> {
    try {
      await fs.writeFile(
        this.configPath,
        JSON.stringify(this.encryptConfig(this.config), null, 2),
        'utf-8'
      )
    } catch (error) {
      logger.logError('system', 'Failed to save backup config', error as Error)
      throw new Error('保存配置失败')
    }
  }

  /**
   * 获取备份配置
   */
  getConfig(): BackupConfig {
    return {
      ...this.config,
      autoBackupPassword: this.config.autoBackupPassword ? this.REDACTED_SECRET : undefined,
      backupDir: this.config.backupDir || this.backupDir // 返回当前使用的备份目录
    }
  }

  exportConfigForBackup(): BackupConfig {
    return { ...this.config }
  }

  async applyConfigFromBackup(config: Partial<BackupConfig>): Promise<void> {
    const updates: Partial<BackupConfig> = { ...config }

    if (config.autoBackupPassword) {
      const restoredPassword = this.restoreSecretForImport(config.autoBackupPassword)
      if (restoredPassword) {
        updates.autoBackupPassword = restoredPassword
      } else {
        delete updates.autoBackupPassword
      }
    }

    if (updates.enabled && !updates.autoBackupPassword && !this.config.autoBackupPassword) {
      updates.enabled = false
    }

    await this.updateConfig(updates)
  }

  /**
   * 更新备份配置
   */
  async updateConfig(updates: Partial<BackupConfig>): Promise<void> {
    if (updates.autoBackupPassword === this.REDACTED_SECRET) {
      delete updates.autoBackupPassword
    }

    this.config = { ...this.config, ...updates }

    // 如果更新了备份目录，更新backupDir
    if (updates.backupDir) {
      this.backupDir = updates.backupDir
      await fs.mkdir(this.backupDir, { recursive: true })
    }

    await this.saveConfig()

    // 重启自动备份
    this.stopAutoBackup()
    if (this.config.enabled) {
      this.startAutoBackup()
    }
  }

  /**
   * 加密数据
   */
  private async encrypt(data: string, password: string): Promise<string> {
    try {
      // 生成密钥
      const key = (await scryptAsync(password, this.ENCRYPTION_KEY, 32)) as Buffer
      const iv = randomBytes(16)

      // 加密
      const cipher = createCipheriv('aes-256-cbc', key, iv)
      let encrypted = cipher.update(data, 'utf8', 'hex')
      encrypted += cipher.final('hex')

      // 返回 iv + 加密数据
      return iv.toString('hex') + ':' + encrypted
    } catch (error) {
      logger.logError('system', 'Failed to encrypt data', error as Error)
      throw new Error('加密失败')
    }
  }

  /**
   * 解密数据
   */
  private async decrypt(encryptedData: string, password: string): Promise<string> {
    try {
      // 分离 iv 和加密数据（只分割第一个冒号，IV 是32个hex字符）
      const colonIndex = encryptedData.indexOf(':')
      if (colonIndex === -1) {
        throw new Error('Invalid encrypted data format')
      }

      const ivHex = encryptedData.slice(0, colonIndex)
      const encrypted = encryptedData.slice(colonIndex + 1)

      if (ivHex.length !== 32 || !encrypted) {
        throw new Error('Invalid encrypted data format')
      }

      const iv = Buffer.from(ivHex, 'hex')

      // 生成密钥
      const key = (await scryptAsync(password, this.ENCRYPTION_KEY, 32)) as Buffer

      // 解密
      const decipher = createDecipheriv('aes-256-cbc', key, iv)
      let decrypted = decipher.update(encrypted, 'hex', 'utf8')
      decrypted += decipher.final('utf8')

      return decrypted
    } catch (error: any) {
      logger.logError('system', 'Failed to decrypt data', error as Error)
      // 统一错误提示，不暴露内部细节
      throw new Error('解密失败，密码可能不正确')
    }
  }

  private getBackupVersion(): string {
    try {
      return app.getVersion() || '0.2.9'
    } catch {
      return '0.2.9'
    }
  }

  private getTerminalBackgroundDir(): string {
    return join(app.getPath('userData'), 'terminal-backgrounds')
  }

  private toTerminalBackgroundUrl(fileName: string): string {
    return `${TERMINAL_BACKGROUND_SCHEME}://local/${encodeURIComponent(fileName)}`
  }

  private sanitizeTerminalBackgroundBaseName(value: string): string {
    return (
      value
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '-')
        .replace(/\s+/g, '-')
        .slice(0, 80)
        .replace(/^-+|-+$/g, '') || 'background'
    )
  }

  private getSafeTerminalBackgroundExtension(fileName: string): string {
    const extension = extname(fileName).toLowerCase()
    return TERMINAL_BACKGROUND_EXTENSIONS.has(extension) ? extension : '.png'
  }

  private isPathInside(parentDir: string, childPath: string): boolean {
    const parent = resolve(parentDir)
    const child = resolve(childPath)
    return child === parent || child.startsWith(`${parent}${sep}`)
  }

  private isLocalTerminalBackground(background: any): boolean {
    const image = typeof background?.image === 'string' ? background.image.trim() : ''
    if (!image) return false

    return (
      background?.source === 'local' ||
      /^mshell-terminal-background:/i.test(image) ||
      /^file:/i.test(image) ||
      /^[a-zA-Z]:[\\/]/.test(image) ||
      /^\\\\/.test(image) ||
      /^\//.test(image)
    )
  }

  private getFileNameFromTerminalBackgroundImage(image: string): string | undefined {
    try {
      if (/^mshell-terminal-background:/i.test(image)) {
        const url = new URL(image)
        const fileName = decodeURIComponent(url.pathname.replace(/^\/+/, ''))
        return fileName && basename(fileName) === fileName ? fileName : undefined
      }

      const resolvedPath = this.resolveTerminalBackgroundFilePath(image)
      return resolvedPath ? basename(resolvedPath) : undefined
    } catch {
      return undefined
    }
  }

  private resolveTerminalBackgroundFilePath(image: string): string | undefined {
    const value = image.trim()
    if (!value) return undefined

    if (/^mshell-terminal-background:/i.test(value)) {
      try {
        const url = new URL(value)
        const fileName = decodeURIComponent(url.pathname.replace(/^\/+/, ''))
        if (!fileName || basename(fileName) !== fileName) return undefined

        const targetDir = resolve(this.getTerminalBackgroundDir())
        const targetPath = resolve(targetDir, fileName)
        return this.isPathInside(targetDir, targetPath) ? targetPath : undefined
      } catch {
        return undefined
      }
    }

    if (/^file:/i.test(value)) {
      try {
        return fileURLToPath(value)
      } catch {
        return undefined
      }
    }

    if (isAbsolute(value) || /^[a-zA-Z]:[\\/]/.test(value) || /^\\\\/.test(value)) {
      return value
    }

    return undefined
  }

  private async collectTerminalBackgroundAssets(
    settings: any,
    sessions: any[]
  ): Promise<TerminalBackgroundAssetBackup[] | undefined> {
    const backgrounds = [
      settings?.terminal?.background,
      ...sessions.map((session) => session?.terminalBackground)
    ]
    const seenImages = new Set<string>()
    const assets: TerminalBackgroundAssetBackup[] = []

    for (const background of backgrounds) {
      if (!this.isLocalTerminalBackground(background)) continue

      const image = background.image.trim()
      if (seenImages.has(image)) continue
      seenImages.add(image)

      const filePath = this.resolveTerminalBackgroundFilePath(image)
      if (!filePath) continue

      try {
        const stat = await fs.stat(filePath)
        if (!stat.isFile()) continue

        if (stat.size > TERMINAL_BACKGROUND_BACKUP_MAX_SIZE) {
          logger.logInfo(
            'system',
            `Skipped terminal background in backup because it exceeds 20MB: ${filePath}`
          )
          continue
        }

        const buffer = await fs.readFile(filePath)
        assets.push({
          image,
          fileName: background.fileName || basename(filePath),
          data: buffer.toString('base64'),
          encoding: 'base64'
        })
      } catch (error) {
        logger.logError(
          'system',
          `Failed to collect terminal background asset: ${filePath}`,
          error as Error
        )
      }
    }

    return assets.length > 0 ? assets : undefined
  }

  private rewriteTerminalBackgroundImage(background: any, imageMap: Map<string, string>): any {
    const image = typeof background?.image === 'string' ? background.image : ''
    const restoredImage = imageMap.get(image)
    return restoredImage ? { ...background, source: 'local', image: restoredImage } : background
  }

  private async restoreTerminalBackgroundAssets(
    backupData: BackupData,
    options: { restoreSettings: boolean; restoreSessions: boolean }
  ): Promise<void> {
    if (!options.restoreSettings && !options.restoreSessions) return

    const assets = backupData.terminalBackgroundAssets
    if (!Array.isArray(assets) || assets.length === 0) return

    const targetDir = this.getTerminalBackgroundDir()
    await fs.mkdir(targetDir, { recursive: true })

    const imageMap = new Map<string, string>()
    for (const asset of assets) {
      if (!asset?.image || !asset.data) continue
      if (asset.encoding && asset.encoding !== 'base64') continue

      try {
        const buffer = Buffer.from(asset.data, 'base64')
        if (buffer.length === 0 || buffer.length > TERMINAL_BACKGROUND_BACKUP_MAX_SIZE) {
          continue
        }

        const sourceName =
          asset.fileName || this.getFileNameFromTerminalBackgroundImage(asset.image) || 'background.png'
        const sourceExtension = extname(sourceName).toLowerCase()
        const extension = this.getSafeTerminalBackgroundExtension(sourceName)
        const baseName = this.sanitizeTerminalBackgroundBaseName(
          TERMINAL_BACKGROUND_EXTENSIONS.has(sourceExtension)
            ? sourceName.slice(0, sourceName.length - sourceExtension.length)
            : sourceName
        )
        const targetName = `${Date.now()}-${randomUUID()}-${baseName}${extension}`

        await fs.writeFile(join(targetDir, targetName), buffer)
        imageMap.set(asset.image, this.toTerminalBackgroundUrl(targetName))
      } catch (error) {
        logger.logError(
          'system',
          `Failed to restore terminal background asset: ${asset.fileName || asset.image}`,
          error as Error
        )
      }
    }

    if (imageMap.size === 0) return

    if (options.restoreSettings && backupData.settings?.terminal?.background) {
      backupData.settings.terminal.background = this.rewriteTerminalBackgroundImage(
        backupData.settings.terminal.background,
        imageMap
      )
    }

    if (options.restoreSessions && Array.isArray(backupData.sessions)) {
      backupData.sessions = backupData.sessions.map((session) =>
        session?.terminalBackground
          ? {
              ...session,
              terminalBackground: this.rewriteTerminalBackgroundImage(
                session.terminalBackground,
                imageMap
              )
            }
          : session
      )
    }
  }

  /**
   * 收集完整备份数据。
   * 手动备份、自动备份和云同步都走这里，避免不同出口保存的数据集合不一致。
   */
  async collectBackupData(
    options: { includeLocalConfigs?: boolean; includeLocalAssets?: boolean } = {}
  ): Promise<BackupData> {
    const { quickCommandManager } = await import('./QuickCommandManager')
    const { lazyScriptManager } = await import('./LazyScriptManager')
    await lazyScriptManager.initialize()

    // SessionManager 内存中的敏感字段已经是明文；外层备份/同步会整体加密。
    const sessions = sessionManager.getAllSessions().map((session) => ({ ...session }))
    const settings = await this.getAppSettings()
    const includeLocalAssets = options.includeLocalAssets ?? (options.includeLocalConfigs === true)
    const terminalBackgroundAssets = includeLocalAssets
      ? await this.collectTerminalBackgroundAssets(settings, sessions)
      : undefined

    return {
      version: this.getBackupVersion(),
      timestamp: new Date().toISOString(),
      sessions,
      sessionGroups: sessionManager.getAllGroups(),
      snippets: snippetManager.getAll(),
      commandHistory: commandHistoryManager.getAll(),
      sshKeys: await this.collectSSHKeysWithPrivateKeys(),
      portForwards: portForwardManager.getAllForwards(),
      portForwardTemplates: portForwardManager.getAllTemplates(),
      sessionTemplates: sessionTemplateManager.getAll(),
      scheduledTasks: taskSchedulerManager.getAll(),
      workflows: workflowManager.getAll(),
      settings,
      backupConfig: options.includeLocalConfigs ? this.exportConfigForBackup() : undefined,
      syncConfig: options.includeLocalConfigs ? await this.collectSyncConfig() : undefined,
      aiConfig: await this.collectAIConfig(),
      aiChatHistory: await this.collectAIChatHistory(),
      aiTerminalChatHistory: await this.collectAITerminalChatHistory(),
      connectionStats: connectionStatsManager.getAll(),
      auditLogs: auditLogManager.getAll(),
      transferRecords: transferRecordManager.getAllRecords(),
      lockConfig: sessionLockManager.getConfig(),
      quickCommands: quickCommandManager.getAll(),
      lazyScripts: lazyScriptManager.getAll(),
      terminalBackgroundAssets
    }
  }

  private encryptConfig(config: BackupConfig): BackupConfig {
    const encrypted = { ...config }
    if (encrypted.autoBackupPassword) {
      encrypted.autoBackupPassword = credentialManager.encrypt(encrypted.autoBackupPassword)
    }
    return encrypted
  }

  private decryptMaybeEncrypted(value: string): string {
    if (!credentialManager.isEncrypted(value)) {
      return credentialManager.decryptLegacyUnprefixed(value) ?? value
    }

    try {
      return credentialManager.decrypt(value)
    } catch (error) {
      logger.logError('system', 'Failed to decrypt backup config value', error as Error)
      return value
    }
  }

  private restoreSecretForImport(value: string): string | undefined {
    if (!value || value === this.REDACTED_SECRET) {
      return undefined
    }

    if (!credentialManager.isEncrypted(value)) {
      return credentialManager.decryptLegacyUnprefixed(value) ?? value
    }

    try {
      return credentialManager.decrypt(value)
    } catch (error) {
      logger.logError(
        'system',
        'Skipped encrypted backup config secret from another machine',
        error as Error
      )
      return undefined
    }
  }

  /**
   * 创建备份
   */
  async createBackup(
    password: string,
    filePath?: string,
    isAutoBackup: boolean = false
  ): Promise<string> {
    try {
      const backupData = await this.collectBackupData({ includeLocalConfigs: true })

      // 序列化数据
      const jsonData = JSON.stringify(backupData, null, 2)

      // 加密数据
      const encryptedData = await this.encrypt(jsonData, password)

      // 确定保存路径
      const prefix = isAutoBackup ? 'auto-backup' : 'backup'
      const fileName = `${prefix}-${Date.now()}.mshell`
      const savePath = filePath || join(this.backupDir, fileName)

      // 保存到文件
      await fs.writeFile(savePath, encryptedData, 'utf-8')

      // 更新最后备份时间
      this.config.lastBackup = new Date().toISOString()
      await this.saveConfig()

      // 清理旧备份（只清理自动备份目录中的文件）
      if (!filePath) {
        await this.cleanOldBackups()
      }

      try {
        logger.logInfo('system', `Backup created: ${savePath}`)
      } catch (error) {
        console.log(`Backup created: ${savePath}`)
      }
      return savePath
    } catch (error) {
      logger.logError('system', 'Failed to create backup', error as Error)
      throw error
    }
  }

  /**
   * 收集AI配置
   */
  private async collectAIConfig(): Promise<any | null> {
    try {
      const { aiManager } = await import('./AIManager')
      return aiManager.exportForBackup()
    } catch (error) {
      logger.logError('system', 'Failed to collect AI config', error as Error)
      return null
    }
  }

  /**
   * 收集同步配置。配置会进入整体加密的备份包；导出时去掉易变同步状态，
   * 避免 lastSyncChecksum 影响云同步的稳定校验和。
   */
  private async collectSyncConfig(): Promise<any | null> {
    try {
      const { syncManager } = await import('./SyncManager')
      return syncManager.exportConfigForBackup()
    } catch (error) {
      logger.logError('system', 'Failed to collect sync config', error as Error)
      return null
    }
  }

  /**
   * 收集AI聊天历史
   */
  private async collectAIChatHistory(): Promise<any[] | undefined> {
    try {
      const chatHistoryPath = join(app.getPath('userData'), 'ai-chat-history.json')
      try {
        const data = await fs.readFile(chatHistoryPath, 'utf-8')
        return JSON.parse(data)
      } catch (error: any) {
        if (error.code === 'ENOENT') {
          // 聊天历史文件不存在，返回 undefined
          return undefined
        }
        throw error
      }
    } catch (error) {
      logger.logError('system', 'Failed to collect AI chat history', error as Error)
      return undefined
    }
  }

  /**
   * 收集终端AI聊天历史
   */
  private async collectAITerminalChatHistory(): Promise<Record<string, any[]> | undefined> {
    try {
      const historyDir = join(app.getPath('userData'), 'ai-terminal-history')
      try {
        const files = await fs.readdir(historyDir)
        const history: Record<string, any[]> = {}

        for (const file of files) {
          if (!file.endsWith('.json')) continue

          const content = await fs.readFile(join(historyDir, file), 'utf-8')
          history[file] = JSON.parse(content)
        }

        // 如果为空，返回 undefined
        if (Object.keys(history).length === 0) return undefined

        return history
      } catch (error: any) {
        if (error.code === 'ENOENT') {
          return undefined
        }
        throw error
      }
    } catch (error) {
      logger.logError('system', 'Failed to collect AI terminal chat history', error as Error)
      return undefined
    }
  }

  /**
   * 收集SSH密钥（包含私钥内容）
   */
  private async collectSSHKeysWithPrivateKeys(): Promise<any[]> {
    try {
      const keys = sshKeyManager.getAllKeys()
      const keysWithContent = []

      for (const key of keys) {
        try {
          // 读取私钥文件内容
          const privateKeyContent = await fs.readFile(key.privateKeyPath, 'utf-8')

          // 尝试读取公钥文件内容
          let publicKeyContent = key.publicKey
          const publicKeyPath = `${key.privateKeyPath}.pub`
          try {
            const pubKeyFromFile = await fs.readFile(publicKeyPath, 'utf-8')
            if (pubKeyFromFile) {
              publicKeyContent = pubKeyFromFile
            }
          } catch (error) {
            // 公钥文件不存在，使用元数据中的公钥
          }

          keysWithContent.push({
            ...key,
            privateKeyContent, // 添加私钥内容
            publicKeyContent // 添加公钥内容
          })
        } catch (error) {
          logger.logError('system', `Failed to read SSH key file: ${key.name}`, error as Error)
          // 如果读取失败，仍然保存元数据
          keysWithContent.push(key)
        }
      }

      return keysWithContent
    } catch (error) {
      logger.logError('system', 'Failed to collect SSH keys', error as Error)
      return []
    }
  }

  /**
   * 获取应用设置
   */
  private async getAppSettings(): Promise<any> {
    try {
      const { appSettingsManager } = await import('../utils/app-settings')
      // 备份中不包含 Agent/MCP 访问令牌（恢复时也不会恢复 agentMcp）
      return stripAgentMcpTokenForBackup(appSettingsManager.getSettings())
    } catch (error) {
      logger.logError('system', 'Failed to get app settings', error as Error)
      return {}
    }
  }

  /**
   * 恢复备份
   */
  async restoreBackup(filePath: string, password: string): Promise<BackupData> {
    try {
      // 读取加密数据
      const encryptedData = await fs.readFile(filePath, 'utf-8')

      // 解密数据
      const jsonData = await this.decrypt(encryptedData, password)

      // 解析数据
      let backupData: BackupData
      try {
        backupData = JSON.parse(jsonData)
      } catch (e) {
        throw new Error('密码错误或备份文件损坏')
      }

      // 验证数据格式
      if (!backupData.version || !backupData.timestamp) {
        throw new Error('无效的备份文件格式')
      }

      try {
        logger.logInfo('system', `Backup restored from: ${filePath}`)
      } catch (error) {
        console.log(`Backup restored from: ${filePath}`)
      }
      return backupData
    } catch (error: any) {
      logger.logError('system', 'Failed to restore backup', error as Error)
      throw error.message === '密码错误或备份文件损坏' || error.message === '无效的备份文件格式'
        ? error
        : new Error('恢复备份失败: ' + error.message)
    }
  }

  /**
   * 应用备份数据
   */
  async applyBackup(
    backupData: BackupData,
    options: {
      restoreSessions: boolean
      restoreSnippets: boolean
      restoreSettings: boolean
      restoreBackupConfig?: boolean
      restoreSyncConfig?: boolean
      restoreCommandHistory?: boolean
      restoreSSHKeys?: boolean
      restorePortForwards?: boolean
      restoreSessionTemplates?: boolean
      restoreScheduledTasks?: boolean
      restoreWorkflows?: boolean
      restoreAIConfig?: boolean
      restoreAIChatHistory?: boolean
      // 新增选项
      restoreConnectionStats?: boolean
      restoreAuditLogs?: boolean
      restoreTransferRecords?: boolean
      restoreLockConfig?: boolean
      restoreQuickCommands?: boolean
      restoreLazyScripts?: boolean
    }
  ): Promise<void> {
    try {
      await this.restoreTerminalBackgroundAssets(backupData, {
        restoreSettings: options.restoreSettings,
        restoreSessions: options.restoreSessions
      })

      const restoredSessionIds = new Map<string, string>()
      const mapSessionReference = (value: any) =>
        typeof value === 'string' ? restoredSessionIds.get(value) || value : value

      // 恢复会话（先恢复分组，再恢复会话，确保 groupId 能正确匹配）
      if (options.restoreSessions) {
        // 第一步：先恢复分组，保留原始 ID
        if (backupData.sessionGroups) {
          const currentGroups = sessionManager.getAllGroups()
          for (const group of backupData.sessionGroups) {
            try {
              const existingById = currentGroups.find((g) => g.id === group.id)
              const existingByName = currentGroups.find((g) => g.name === group.name)

              if (existingById) {
                // ID 已存在，确保名称一致
                if (existingById.name !== group.name) {
                  await sessionManager.renameGroup(existingById.id, group.name)
                }
              } else if (existingByName) {
                // 名称存在但 ID 不同：用原始 ID 重建，迁移旧分组下的会话
                const oldId = existingByName.id
                await sessionManager.createGroup(group.name + '__migrating__', group.id)
                const sessionsToMigrate = sessionManager
                  .getAllSessions()
                  .filter((s) => (s as any).group === oldId)
                for (const s of sessionsToMigrate) {
                  await sessionManager.updateSession(s.id, { group: group.id })
                }
                await sessionManager.deleteGroup(oldId)
                await sessionManager.renameGroup(group.id, group.name)
              } else {
                // 不存在，用原始 ID 创建
                await sessionManager.createGroup(group.name, group.id)
              }
              // Restore pin/order metadata as well as the group name and ID.
              await sessionManager.syncUpsertGroup(group)
            } catch (error) {
              logger.logError('system', `Failed to restore group: ${group.name}`, error as Error)
            }
          }
        }

        // 第二步：恢复会话（此时分组 ID 已就绪）
        if (backupData.sessions) {
          const currentSessions = sessionManager.getAllSessions()
          for (const session of backupData.sessions) {
            try {
              // 备份文件中的密码字段应该是明文的，无需解密
              // 如果它之前被错误处理成为密文，由 credentialManager 处理是不安全的，因此直接当做明文使用
              const cleanSession = { ...session }

              const existing = currentSessions.find(
                (s) =>
                  s.id === session.id ||
                  (s.name === session.name &&
                    s.host === session.host &&
                    s.username === session.username)
              )

              if (existing) {
                const updates = { ...cleanSession }
                delete updates.id
                await sessionManager.updateSession(existing.id, updates)
                if (session.id) {
                  restoredSessionIds.set(session.id, existing.id)
                }
              } else {
                const created = await sessionManager.createSession(cleanSession)
                if (session.id) {
                  restoredSessionIds.set(session.id, created.id)
                }
              }
            } catch (error) {
              logger.logError(
                'system',
                `Failed to restore session: ${session.name}`,
                error as Error
              )
            }
          }
        }
      }

      // 恢复命令片段
      if (options.restoreSnippets && backupData.snippets) {
        const currentSnippets = snippetManager.getAll()
        for (const snippet of backupData.snippets) {
          try {
            // 检查是否存在相同片段（通过 ID 或 名称 判断）
            const existing = currentSnippets.find(
              (s) => s.id === snippet.id || s.name === snippet.name
            )

            if (existing) {
              const updates = { ...snippet }
              delete updates.id
              await snippetManager.update(existing.id, updates)
            } else {
              await snippetManager.create(snippet)
            }
          } catch (error) {
            logger.logError('system', `Failed to restore snippet: ${snippet.name}`, error as Error)
          }
        }
      }

      // 恢复命令历史
      if (options.restoreCommandHistory && backupData.commandHistory) {
        for (const history of backupData.commandHistory) {
          try {
            await commandHistoryManager.create(history)
          } catch (error) {
            logger.logError('system', `Failed to restore command history`, error as Error)
          }
        }
      }

      // 恢复SSH密钥
      if (options.restoreSSHKeys && backupData.sshKeys) {
        for (const key of backupData.sshKeys) {
          try {
            const existing = sshKeyManager
              .getAllKeys()
              .find((k) => k.id === key.id || k.name === key.name)

            // 如果备份中包含私钥内容，恢复完整的密钥
            if (key.privateKeyContent) {
              if (existing) {
                // 已存在同名或同 ID 的密钥，先删除再用原始 ID 重建
                sshKeyManager.deleteKey(existing.id)
              }

              // 用原始 ID 恢复密钥，确保会话的 privateKeyId 能正确匹配
              sshKeyManager.addKey({
                id: key.id,
                name: key.name,
                privateKey: key.privateKeyContent,
                publicKey: key.publicKeyContent || key.publicKey,
                comment: key.comment
              })

              logger.logInfo(
                'system',
                `SSH key "${key.name}" restored successfully with private key`
              )
            } else {
              // 如果没有私钥内容（旧版本备份），只恢复元数据
              if (!existing) {
                logger.logInfo(
                  'system',
                  `SSH key "${key.name}" metadata restored, but key file needs manual import`
                )
              }
            }
          } catch (error) {
            logger.logError('system', `Failed to restore SSH key: ${key.name}`, error as Error)
          }
        }
      }

      // 恢复端口转发配置
      if (options.restorePortForwards && backupData.portForwards) {
        for (const forward of backupData.portForwards) {
          try {
            const restoredSessionId = mapSessionReference(forward.sessionId || forward.connectionId)
            if (!restoredSessionId) {
              logger.logError('system', 'Failed to restore port forward', new Error('Missing sessionId'))
              continue
            }

            const restoredForward = {
              ...forward,
              sessionId: restoredSessionId,
              status: 'inactive' as const
            }
            delete restoredForward.error
            delete restoredForward.connectionId

            const existing = portForwardManager.getAllForwards().find((f) => f.id === forward.id)
            if (existing) {
              await portForwardManager.updateForward(existing.id, restoredForward)
            } else {
              await portForwardManager.addForward(restoredForward)
            }
          } catch (error) {
            logger.logError('system', `Failed to restore port forward`, error as Error)
          }
        }

        // 恢复端口转发模板
        if (backupData.portForwardTemplates) {
          for (const template of backupData.portForwardTemplates) {
            try {
              const existing = portForwardManager
                .getAllTemplates()
                .find((t) => t.id === template.id || t.name === template.name)
              if (existing) {
                await portForwardManager.updateTemplate(existing.id, template)
              } else {
                await portForwardManager.createTemplate(template)
              }
            } catch (error) {
              logger.logError(
                'system',
                `Failed to restore port forward template: ${template.name}`,
                error as Error
              )
            }
          }
        }
      }

      // 恢复会话模板
      if (options.restoreSessionTemplates && backupData.sessionTemplates) {
        for (const template of backupData.sessionTemplates) {
          try {
            const existing = sessionTemplateManager
              .getAll()
              .find((t) => t.id === template.id || t.name === template.name)
            if (existing) {
              await sessionTemplateManager.updateTemplate(existing.id, template)
            } else {
              await sessionTemplateManager.createTemplate(template)
            }
          } catch (error) {
            logger.logError(
              'system',
              `Failed to restore session template: ${template.name}`,
              error as Error
            )
          }
        }
      }

      // 恢复任务调度
      if (options.restoreScheduledTasks && backupData.scheduledTasks) {
        for (const task of backupData.scheduledTasks) {
          try {
            const restoredTask = {
              ...task,
              sessionId: mapSessionReference(task.sessionId)
            }
            const existing = taskSchedulerManager
              .getAll()
              .find((t) => t.id === task.id || t.name === task.name)
            if (existing) {
              taskSchedulerManager.update(existing.id, restoredTask)
            } else {
              taskSchedulerManager.create(restoredTask)
            }
          } catch (error) {
            logger.logError(
              'system',
              `Failed to restore scheduled task: ${task.name}`,
              error as Error
            )
          }
        }
      }

      // 恢复工作流
      if (options.restoreWorkflows && backupData.workflows) {
        for (const workflow of backupData.workflows) {
          try {
            const restoredWorkflow = {
              ...workflow,
              steps: Array.isArray(workflow.steps)
                ? workflow.steps.map((step: any) => ({
                    ...step,
                    sessionId: mapSessionReference(step.sessionId)
                  }))
                : workflow.steps
            }
            const existing = workflowManager
              .getAll()
              .find((w) => w.id === workflow.id || w.name === workflow.name)
            if (existing) {
              workflowManager.update(existing.id, restoredWorkflow)
            } else {
              workflowManager.create(restoredWorkflow)
            }
          } catch (error) {
            logger.logError(
              'system',
              `Failed to restore workflow: ${workflow.name}`,
              error as Error
            )
          }
        }
      }

      // 恢复设置
      if (options.restoreSettings && backupData.settings) {
        try {
          const { appSettingsManager } = await import('../utils/app-settings')
          // Agent/MCP 接入是本机安全配置，不随备份恢复（见 agent-mcp-backup.ts）
          await appSettingsManager.updateSettings(stripAgentMcpForRestore(backupData.settings))
          if (appSettingsManager.getSettings().security.savePasswords === false) {
            await sessionManager.removeSavedSecrets()
          }
          this.broadcastSettingsChanged(appSettingsManager.getSettings())
        } catch (error) {
          logger.logError('system', 'Failed to restore settings', error as Error)
        }
      }

      // 恢复备份配置
      if (options.restoreBackupConfig && backupData.backupConfig) {
        try {
          await this.applyConfigFromBackup(backupData.backupConfig)
          logger.logInfo('system', 'Backup config restored successfully')
        } catch (error) {
          logger.logError('system', 'Failed to restore backup config', error as Error)
        }
      }

      // 恢复同步配置
      if (options.restoreSyncConfig && backupData.syncConfig) {
        try {
          const { syncManager } = await import('./SyncManager')
          await syncManager.applyConfigFromBackup(backupData.syncConfig)
          logger.logInfo('system', 'Sync config restored successfully')
        } catch (error) {
          logger.logError('system', 'Failed to restore sync config', error as Error)
        }
      }

      // 恢复 AI 配置
      if (options.restoreAIConfig && backupData.aiConfig) {
        try {
          const { aiManager } = await import('./AIManager')
          await aiManager.updateAll(backupData.aiConfig)
          logger.logInfo('system', 'AI config restored successfully')
        } catch (error) {
          logger.logError('system', 'Failed to restore AI config', error as Error)
        }
      } else if (options.restoreAIConfig && !backupData.aiConfig) {
        // 向后兼容：旧版本备份没有 aiConfig 字段
        logger.logInfo('system', 'No AI config found in backup (old version backup)')
      }

      // 恢复 AI 聊天历史
      if (options.restoreAIChatHistory && backupData.aiChatHistory) {
        try {
          const chatHistoryPath = join(app.getPath('userData'), 'ai-chat-history.json')
          await fs.writeFile(
            chatHistoryPath,
            JSON.stringify(backupData.aiChatHistory, null, 2),
            'utf-8'
          )
          logger.logInfo('system', 'AI chat history restored successfully')
        } catch (error) {
          logger.logError('system', 'Failed to restore AI chat history', error as Error)
        }
      } else if (options.restoreAIChatHistory && !backupData.aiChatHistory) {
        // 向后兼容：旧版本备份没有 aiChatHistory 字段
        logger.logInfo('system', 'No AI chat history found in backup (old version backup)')
      }

      // 恢复终端 AI 聊天历史
      if (options.restoreAIChatHistory && backupData.aiTerminalChatHistory) {
        try {
          const historyDir = join(app.getPath('userData'), 'ai-terminal-history')
          // 确保目录存在
          await fs.mkdir(historyDir, { recursive: true })

          // 恢复每个终端的聊天历史文件
          for (const [filename, messages] of Object.entries(backupData.aiTerminalChatHistory)) {
            const filePath = join(historyDir, filename)
            await fs.writeFile(filePath, JSON.stringify(messages, null, 2), 'utf-8')
          }

          const fileCount = Object.keys(backupData.aiTerminalChatHistory).length
          logger.logInfo(
            'system',
            `AI terminal chat history restored successfully (${fileCount} files)`
          )
        } catch (error) {
          logger.logError('system', 'Failed to restore AI terminal chat history', error as Error)
        }
      }

      // 恢复连接统计
      if (options.restoreConnectionStats && backupData.connectionStats) {
        try {
          for (const stat of backupData.connectionStats) {
            // ConnectionStatsManager 使用 BaseManager，直接添加记录
            const existing = connectionStatsManager.getAll().find((s) => s.id === stat.id)
            if (!existing) {
              // 使用内部方法添加记录
              connectionStatsManager.create({
                ...stat,
                sessionId: mapSessionReference(stat.sessionId)
              })
            }
          }
          logger.logInfo(
            'system',
            `Connection stats restored: ${backupData.connectionStats.length} records`
          )
        } catch (error) {
          logger.logError('system', 'Failed to restore connection stats', error as Error)
        }
      }

      // 恢复审计日志
      if (options.restoreAuditLogs && backupData.auditLogs) {
        try {
          for (const log of backupData.auditLogs) {
            const existing = auditLogManager.getAll().find((l) => l.id === log.id)
            if (!existing) {
              auditLogManager.create({
                ...log,
                sessionId: mapSessionReference(log.sessionId)
              })
            }
          }
          logger.logInfo('system', `Audit logs restored: ${backupData.auditLogs.length} records`)
        } catch (error) {
          logger.logError('system', 'Failed to restore audit logs', error as Error)
        }
      }

      // 恢复传输记录
      if (options.restoreTransferRecords && backupData.transferRecords) {
        try {
          for (const record of backupData.transferRecords) {
            const existing = transferRecordManager
              .getAllRecords()
              .find((r: any) => r.id === record.id)
            if (!existing) {
              // 移除时间戳字段，让 createRecord 自动生成新的时间戳，保留原始 id
              const recordWithoutTimestamps = { ...record }
              delete recordWithoutTimestamps.createdAt
              delete recordWithoutTimestamps.updatedAt
              await transferRecordManager.createRecord(recordWithoutTimestamps)
            }
          }
          logger.logInfo(
            'system',
            `Transfer records restored: ${backupData.transferRecords.length} records`
          )
        } catch (error) {
          logger.logError('system', 'Failed to restore transfer records', error as Error)
        }
      }

      // 恢复锁定配置（不恢复密码，用户需要重新设置）
      if (options.restoreLockConfig && backupData.lockConfig) {
        try {
          // 只恢复配置，不恢复密码
          const {
            enabled,
            autoLockTimeout,
            lockOnMinimize,
            lockOnSuspend,
            requirePasswordOnUnlock,
            maxUnlockAttempts,
            lockoutDuration
          } = backupData.lockConfig
          const currentLockConfig = sessionLockManager.getConfig()
          sessionLockManager.updateConfig({
            enabled: enabled === true,
            autoLockTimeout:
              typeof autoLockTimeout === 'number'
                ? autoLockTimeout
                : currentLockConfig.autoLockTimeout,
            lockOnMinimize: lockOnMinimize === true,
            lockOnSuspend:
              lockOnSuspend !== undefined
                ? lockOnSuspend === true
                : currentLockConfig.lockOnSuspend,
            requirePasswordOnUnlock:
              requirePasswordOnUnlock !== undefined
                ? requirePasswordOnUnlock !== false
                : currentLockConfig.requirePasswordOnUnlock,
            maxUnlockAttempts:
              typeof maxUnlockAttempts === 'number'
                ? maxUnlockAttempts
                : currentLockConfig.maxUnlockAttempts,
            lockoutDuration:
              typeof lockoutDuration === 'number'
                ? lockoutDuration
                : currentLockConfig.lockoutDuration
          })
          logger.logInfo('system', 'Lock config restored (password not restored for security)')
        } catch (error) {
          logger.logError('system', 'Failed to restore lock config', error as Error)
        }
      }

      // 恢复快捷命令
      if (options.restoreQuickCommands && backupData.quickCommands) {
        try {
          const { quickCommandManager } = await import('./QuickCommandManager')
          const currentCommands = quickCommandManager.getAll()

          for (const cmd of backupData.quickCommands) {
            const existing = currentCommands.find((c) => c.id === cmd.id || c.name === cmd.name)
            if (existing) {
              await quickCommandManager.update(existing.id, {
                command: cmd.command,
                description: cmd.description || '',
                category: cmd.category || '',
                tags: cmd.tags || []
              })
            } else {
              await quickCommandManager.create({
                id: cmd.id,
                name: cmd.name,
                command: cmd.command,
                description: cmd.description || '',
                category: cmd.category || '',
                tags: cmd.tags || []
              })
            }
          }
          logger.logInfo(
            'system',
            `Quick commands restored: ${backupData.quickCommands.length} records`
          )
        } catch (error) {
          logger.logError('system', 'Failed to restore quick commands', error as Error)
        }
      }

      // 恢复懒人脚本
      if (options.restoreLazyScripts && backupData.lazyScripts) {
        try {
          const { lazyScriptManager } = await import('./LazyScriptManager')
          await lazyScriptManager.initialize()
          const currentScripts = lazyScriptManager.getAll()

          const fileKey = (value: unknown) => String(value || '').trim().toLowerCase()
          for (const script of backupData.lazyScripts) {
            // 优先按 id，其次按文件名（同步与重名检查都以文件名为准），最后按名称匹配
            const existing =
              currentScripts.find((item) => item.id === script.id) ||
              currentScripts.find(
                (item) => fileKey(item.fileName) === fileKey(script.fileName || script.name)
              ) ||
              currentScripts.find((item) => item.name === script.name)
            const scriptData = {
              name: script.name,
              fileName: script.fileName || script.name,
              description: script.description || '',
              category: script.category || '',
              tags: script.tags || [],
              type: script.type || 'shell',
              content: script.content,
              variables: script.variables || [],
              riskLevel: script.riskLevel || 'medium',
              runMode: script.runMode || 'paste'
            }

            try {
              if (existing) {
                try {
                  await lazyScriptManager.update(existing.id, {
                    ...scriptData,
                    usageCount: Number(script.usageCount || 0)
                  })
                } catch {
                  // 文件名已被其它脚本占用时保留当前文件名
                  const { fileName: _fileName, ...rest } = scriptData
                  await lazyScriptManager.update(existing.id, {
                    ...rest,
                    usageCount: Number(script.usageCount || 0)
                  })
                }
              } else {
                const created = await lazyScriptManager.create({
                  id: script.id,
                  ...scriptData
                })
                currentScripts.push(created)
                if (Number(script.usageCount || 0) > 0) {
                  await lazyScriptManager.update(created.id, {
                    usageCount: Number(script.usageCount || 0)
                  })
                }
              }
            } catch (error) {
              logger.logError('system', `Failed to restore lazy script ${script.name}`, error as Error)
            }
          }

          logger.logInfo('system', `Lazy scripts restored: ${backupData.lazyScripts.length} records`)
        } catch (error) {
          logger.logError('system', 'Failed to restore lazy scripts', error as Error)
        }
      }

      try {
        logger.logInfo('system', 'Backup applied successfully')
      } catch (error) {
        console.log('Backup applied successfully')
      }
    } catch (error) {
      logger.logError('system', 'Failed to apply backup', error as Error)
      throw error
    }
  }

  /**
   * 应用云同步三方合并后的逐条变化（新增、更新、删除）。
   * 与 applyBackup 不同：按 id 原样写入，保留时间戳，并会执行删除。
   */
  async applySyncChanges(changes: Record<string, CategoryChanges>): Promise<void> {
    const collection = (category: string): CollectionChanges | undefined => {
      const change = changes[category]
      return change && (change.kind === 'collection' || change.kind === 'map') ? change : undefined
    }
    const value = (category: string): any => {
      const change = changes[category]
      return change && (change.kind === 'object' || change.kind === 'value') ? change.value : undefined
    }
    const run = async (label: string, action: () => Promise<void> | void) => {
      try {
        await action()
      } catch (error) {
        logger.logError('system', `Failed to apply sync change: ${label}`, error as Error)
      }
    }
    const applyCollection = async (
      category: string,
      upsert: (record: any) => Promise<void> | void,
      remove: (key: string) => Promise<void> | void
    ) => {
      const change = collection(category)
      if (!change) return
      for (const record of change.upserts) {
        await run(`${category}:${record?.id ?? record?.key ?? ''}`, () => upsert(record))
      }
      for (const key of change.deletes) {
        await run(`${category}:${key}`, () => remove(key))
      }
    }

    // 分组先于会话写入；分组删除放在会话处理之后
    await applyCollection(
      'sessionGroups',
      (record) => sessionManager.syncUpsertGroup(record),
      () => undefined
    )
    await applyCollection(
      'sessions',
      (record) => {
        const current = sessionManager.getSession(record.id)
        // 本机图片背景不参与同步，云端版本没有背景时保留本机设置
        if (
          !record.terminalBackground &&
          current?.terminalBackground &&
          isSyncLocalTerminalBackground(current.terminalBackground)
        ) {
          record = { ...record, terminalBackground: current.terminalBackground }
        }
        return sessionManager.syncUpsertSession(record)
      },
      (id) => sessionManager.syncRemoveSession(id)
    )
    for (const id of collection('sessionGroups')?.deletes || []) {
      await run(`sessionGroups:${id}`, () => sessionManager.syncRemoveGroup(id))
    }

    await applyCollection(
      'snippets',
      (record) => snippetManager.syncPut(record),
      (id) => snippetManager.syncRemove(id)
    )
    await applyCollection(
      'commandHistory',
      (record) => commandHistoryManager.syncPut(record),
      (id) => commandHistoryManager.syncRemove(id)
    )
    await applyCollection(
      'sshKeys',
      (record) => sshKeyManager.syncUpsertKey(record),
      (id) => sshKeyManager.syncRemoveKey(id)
    )
    await applyCollection(
      'portForwards',
      (record) => portForwardManager.syncUpsertForward(record),
      (id) => portForwardManager.syncRemoveForward(id)
    )
    await applyCollection(
      'portForwardTemplates',
      (record) => portForwardManager.syncUpsertTemplate(record),
      (id) => portForwardManager.syncRemoveTemplate(id)
    )
    await applyCollection(
      'sessionTemplates',
      (record) => sessionTemplateManager.syncPut(record),
      (id) => sessionTemplateManager.syncRemove(id)
    )
    await applyCollection(
      'scheduledTasks',
      (record) => taskSchedulerManager.syncUpsert(record),
      (id) => taskSchedulerManager.syncRemove(id)
    )
    await applyCollection(
      'workflows',
      (record) => workflowManager.syncUpsert(record),
      (id) => workflowManager.syncRemove(id)
    )
    await applyCollection(
      'connectionStats',
      (record) => connectionStatsManager.syncPut(record),
      (id) => connectionStatsManager.syncRemove(id)
    )
    await applyCollection(
      'auditLogs',
      (record) => auditLogManager.syncPut(record),
      (id) => auditLogManager.syncRemove(id)
    )
    await applyCollection(
      'transferRecords',
      (record) => transferRecordManager.syncPut(record),
      (id) => transferRecordManager.syncRemove(id)
    )

    if (collection('quickCommands')) {
      const { quickCommandManager } = await import('./QuickCommandManager')
      await quickCommandManager.initialize()
      await applyCollection(
        'quickCommands',
        (record) => quickCommandManager.syncPut(record),
        (id) => quickCommandManager.syncRemove(id)
      )
    }

    if (collection('lazyScripts')) {
      const { lazyScriptManager } = await import('./LazyScriptManager')
      await lazyScriptManager.initialize()
      // 懒人脚本按文件名匹配（默认脚本在各设备上的 id 不同）
      const findByFileName = (fileName: string) =>
        lazyScriptManager.getAll().find((script) => (script.fileName || script.name) === fileName)
      await applyCollection(
        'lazyScripts',
        async (record) => {
          const existing = findByFileName(record.fileName || record.name)
          if (existing && existing.id !== record.id) {
            await lazyScriptManager.syncRemove(existing.id)
          }
          await lazyScriptManager.syncPut(record)
        },
        async (fileName) => {
          const existing = findByFileName(fileName)
          if (existing) await lazyScriptManager.syncRemove(existing.id)
        }
      )
    }

    const settings = value('settings')
    if (settings) {
      await run('settings', async () => {
        const { appSettingsManager } = await import('../utils/app-settings')
        const current = appSettingsManager.getSettings() as any
        const updates = JSON.parse(JSON.stringify(settings))
        // MCP 接入配置是本机配置，不随同步改写
        delete updates.agentMcp
        const currentBackground = current?.terminal?.background
        if (
          updates.terminal &&
          !updates.terminal.background &&
          currentBackground &&
          isSyncLocalTerminalBackground(currentBackground)
        ) {
          updates.terminal.background = currentBackground
        }
        await appSettingsManager.updateSettings(updates)
        if (appSettingsManager.getSettings().security.savePasswords === false) {
          await sessionManager.removeSavedSecrets()
        }
        this.broadcastSettingsChanged(appSettingsManager.getSettings())
      })
    }

    const lockConfig = value('lockConfig')
    const aiConfig = value('aiConfig')
    const aiChatHistory = value('aiChatHistory')
    if (lockConfig || aiConfig || aiChatHistory) {
      await this.applyBackup({ lockConfig, aiConfig, aiChatHistory } as BackupData, {
        restoreSessions: false,
        restoreSnippets: false,
        restoreSettings: false,
        restoreLockConfig: !!lockConfig,
        restoreAIConfig: !!aiConfig,
        restoreAIChatHistory: !!aiChatHistory
      })
    }

    const terminalHistory = collection('aiTerminalChatHistory')
    if (terminalHistory) {
      const historyDir = join(app.getPath('userData'), 'ai-terminal-history')
      await fs.mkdir(historyDir, { recursive: true })
      const safeName = (name: string) => (name && basename(name) === name ? name : undefined)
      for (const entry of terminalHistory.upserts) {
        const fileName = safeName(entry.key)
        if (!fileName) continue
        await run(`aiTerminalChatHistory:${fileName}`, () =>
          fs.writeFile(join(historyDir, fileName), JSON.stringify(entry.value, null, 2), 'utf-8')
        )
      }
      for (const key of terminalHistory.deletes) {
        const fileName = safeName(key)
        if (!fileName) continue
        await run(`aiTerminalChatHistory:${fileName}`, () =>
          fs.rm(join(historyDir, fileName), { force: true })
        )
      }
    }
  }

  /**
   * 获取所有备份文件
   */
  async listBackups(): Promise<Array<{ name: string; path: string; size: number; date: Date }>> {
    try {
      const files = await fs.readdir(this.backupDir)
      const backups = []

      for (const file of files) {
        if (file.endsWith('.mshell')) {
          const filePath = join(this.backupDir, file)
          const stats = await fs.stat(filePath)
          backups.push({
            name: file,
            path: filePath,
            size: stats.size,
            date: stats.mtime
          })
        }
      }

      // 按日期降序排序
      backups.sort((a, b) => b.date.getTime() - a.date.getTime())

      return backups
    } catch (error) {
      logger.logError('system', 'Failed to list backups', error as Error)
      return []
    }
  }

  /**
   * 删除备份文件
   */
  async deleteBackup(filePath: string): Promise<void> {
    try {
      await fs.unlink(filePath)
      try {
        logger.logInfo('system', `Backup deleted: ${filePath}`)
      } catch (error) {
        console.log(`Backup deleted: ${filePath}`)
      }
    } catch (error) {
      logger.logError('system', 'Failed to delete backup', error as Error)
      throw new Error('删除备份失败')
    }
  }

  /**
   * 清理旧备份
   */
  private async cleanOldBackups(): Promise<void> {
    try {
      const backups = await this.listBackups()

      // 如果备份数量超过限制，删除最旧的
      if (backups.length > this.config.maxBackups) {
        const toDelete = backups.slice(this.config.maxBackups)
        for (const backup of toDelete) {
          await this.deleteBackup(backup.path)
        }
      }
    } catch (error) {
      logger.logError('system', 'Failed to clean old backups', error as Error)
    }
  }

  /**
   * 启动自动备份
   */
  private startAutoBackup(): void {
    if (this.timer) {
      return
    }

    const intervalMs = this.config.interval * 60 * 60 * 1000 // 转换为毫秒

    // 检查是否需要立即执行备份（距离上次备份超过间隔时间）
    const shouldBackupNow = this.shouldRunBackupNow()

    if (shouldBackupNow) {
      // 立即执行一次备份
      this.runAutoBackup()
    }

    this.timer = setInterval(async () => {
      await this.runAutoBackup()
    }, intervalMs)

    try {
      logger.logInfo('system', `Auto backup started with interval: ${this.config.interval} hours`)
    } catch (error) {
      console.log(`Auto backup started with interval: ${this.config.interval} hours`)
    }
  }

  /**
   * 检查是否需要立即执行备份
   */
  private shouldRunBackupNow(): boolean {
    if (!this.config.lastBackup) {
      return true // 从未备份过
    }

    const lastBackupTime = new Date(this.config.lastBackup).getTime()
    const now = Date.now()
    const intervalMs = this.config.interval * 60 * 60 * 1000

    return now - lastBackupTime >= intervalMs
  }

  /**
   * 执行自动备份
   */
  private async runAutoBackup(): Promise<void> {
    try {
      // 检查是否配置了自动备份密码
      if (!this.config.autoBackupPassword) {
        try {
          logger.logInfo('system', 'Auto backup skipped: no password configured')
        } catch (error) {
          console.log('Auto backup skipped: no password configured')
        }
        return
      }

      await this.createBackup(this.config.autoBackupPassword, undefined, true)

      // 更新最后备份时间
      this.config.lastBackup = new Date().toISOString()
      await this.saveConfig()

      try {
        logger.logInfo('system', 'Auto backup completed')
      } catch (error) {
        console.log('Auto backup completed')
      }
    } catch (error) {
      try {
        logger.logError('system', 'Auto backup failed', error as Error)
      } catch (e) {
        console.error('Auto backup failed:', error)
      }
    }
  }

  /**
   * 停止自动备份
   */
  private stopAutoBackup(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
      try {
        logger.logInfo('system', 'Auto backup stopped')
      } catch (error) {
        console.log('Auto backup stopped')
      }
    }
  }

  /**
   * 清理资源
   */
  cleanup(): void {
    this.stopAutoBackup()
  }
}

// 导出单例
export const backupManager = new BackupManager()
