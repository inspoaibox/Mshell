import { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, screen } from 'electron'
import { join } from 'path'
import { existsSync } from 'fs'
import { registerSSHHandlers } from './ipc/ssh-handlers'
import { registerSessionHandlers } from './ipc/session-handlers'
import { registerSFTPHandlers } from './ipc/sftp-handlers'
import { registerSettingsHandlers } from './ipc/settings-handlers'
import { registerLogHandlers } from './ipc/log-handlers'
import { registerDialogHandlers } from './ipc/dialog-handlers'
import { registerFsHandlers } from './ipc/fs-handlers'
import { registerPortForwardHandlers } from './ipc/port-forward-handlers'
import { registerSnippetHandlers } from './ipc/snippet-handlers'
import { registerCommandHistoryHandlers } from './ipc/command-history-handlers'
import { registerConnectionStatsHandlers } from './ipc/connection-stats-handlers'
import { registerSessionTemplateHandlers } from './ipc/session-template-handlers'
import { registerBackupHandlers } from './ipc/backup-handlers'
import { registerServerMonitorHandlers } from './ipc/server-monitor-handlers'
import { registerSSHKeyHandlers } from './ipc/ssh-key-handlers'
import { registerAuditLogHandlers } from './ipc/audit-log-handlers'
import { registerSessionLockHandlers } from './ipc/session-lock-handlers'
import { registerTaskSchedulerHandlers } from './ipc/task-scheduler-handlers'
import { registerWorkflowHandlers } from './ipc/workflow-handlers'
import { registerAIHandlers } from './ipc/ai-handlers'
import { registerRDPHandlers } from './ipc/rdp-handlers'
import { registerVNCHandlers } from './ipc/vnc-handlers'
import { registerIPMIHandlers } from './ipc/ipmi-handlers'
import { registerSyncHandlers } from './ipc/sync-handlers'
import { registerQuickCommandHandlers } from './ipc/quick-command-handlers'
import { registerLazyScriptHandlers } from './ipc/lazy-script-handlers'
import { registerFirewallHandlers } from './ipc/firewall-handlers'
import { registerPortHandlers } from './ipc/port-handlers'
import { registerDockerHandlers } from './ipc/docker-handlers'
import { registerFail2BanHandlers } from './ipc/fail2ban-handlers'
import { registerMCPHandlers } from './ipc/mcp-handlers'
import {
  handleTerminalBackgroundProtocol,
  registerTerminalBackgroundHandlers,
  registerTerminalBackgroundProtocol
} from './ipc/terminal-background-handlers'
import { crashRecoveryManager } from './utils/crash-recovery'
import { logger } from './utils/logger'
import { backupManager } from './managers/BackupManager'
import { syncManager } from './managers/SyncManager'
import { appSettingsManager } from './utils/app-settings'
import { sessionLockManager } from './managers/SessionLockManager'
import { aiManager } from './managers/AIManager'
import { updateManager } from './managers/UpdateManager'
import { auditLogManager } from './managers/AuditLogManager'
import { mcpServerManager } from './managers/MCPServerManager'

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false
let toolDockBaseBounds: Electron.Rectangle | null = null
const INSTALLER_QUIT_ARG = '--mshell-installer-quit'
const TRAY_ICON_SIZE = 16

registerTerminalBackgroundProtocol()

const isInstallerQuitRequest = (argv: string[] = process.argv) =>
  argv.some((arg) => arg === INSTALLER_QUIT_ARG)

const restoreMainWindow = () => {
  if (!mainWindow) {
    if (app.isReady()) {
      createWindow()
    }
    return
  }

  if (mainWindow.isMinimized()) {
    mainWindow.restore()
  }
  mainWindow.show()
  mainWindow.focus()
}

const requestAppQuit = () => {
  isQuitting = true
  if (tray) {
    tray.destroy()
    tray = null
  }
  app.quit()
}

const ensureTray = () => {
  if (tray) return true
  return createTray()
}

/**
 * 仅允许正式安装版注册 Windows 开机启动。
 *
 * 开发模式下 Electron 的 app 名称是 `Electron`，如果调用
 * setLoginItemSettings，会在注册表中留下 electron.app.Electron，
 * 开机时启动一个没有应用参数的 Electron 壳子。传入 false 可以
 * 清理这个开发入口，同时不影响正式版的 MShell 启动项。
 */
const clearLegacyElectronLoginItem = () => {
  if (process.platform !== 'win32') return

  try {
    const legacyItem = app
      .getLoginItemSettings()
      .launchItems?.find(
        (item) =>
          item.name === 'electron.app.Electron' &&
          /[\\/]node_modules[\\/]electron[\\/]dist[\\/]electron\.exe$/i.test(item.path)
      )

    if (legacyItem) {
      app.setLoginItemSettings({
        openAtLogin: false,
        name: legacyItem.name
      })
      console.log('[Main] Removed legacy Electron development startup entry')
    }
  } catch (error) {
    console.warn('[Main] Failed to remove legacy Electron startup entry:', error)
  }
}

const syncLoginItemSettings = (openAtLogin: boolean) => {
  clearLegacyElectronLoginItem()
  app.setLoginItemSettings({
    openAtLogin: app.isPackaged && openAtLogin
  })
}

const shouldHideToTrayOnClose = () => {
  const settings = appSettingsManager.getSettings()
  return !isQuitting && (settings.general.closeToTray || settings.general.minimizeToTray)
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()

if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    if (isInstallerQuitRequest(argv)) {
      requestAppQuit()
      return
    }

    restoreMainWindow()
  })
}

// Register IPC handlers
registerSSHHandlers()
registerSessionHandlers()
registerSFTPHandlers()
registerSettingsHandlers()
registerLogHandlers()
registerDialogHandlers()
ipcMain.handle('app:getVersion', () => app.getVersion())
ipcMain.handle('app:getDownloadsPath', () => app.getPath('downloads'))
ipcMain.handle('toolDock:setOpen', (_event, open: boolean, width = 460) => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return { success: false, error: '主窗口不可用' }
  }

  if (mainWindow.isMaximized() || mainWindow.isFullScreen()) {
    return { success: false, error: '最大化或全屏窗口不调整尺寸' }
  }

  if (open) {
    if (!toolDockBaseBounds) {
      toolDockBaseBounds = mainWindow.getBounds()
    }

    const baseBounds = toolDockBaseBounds
    const display = screen.getDisplayMatching(baseBounds)
    const workArea = display.workArea
    const targetWidth = Math.min(baseBounds.width + width, workArea.width)
    const targetX = Math.max(workArea.x, Math.min(baseBounds.x, workArea.x + workArea.width - targetWidth))

    mainWindow.setBounds({
      x: targetX,
      y: baseBounds.y,
      width: targetWidth,
      height: baseBounds.height
    })

    return { success: true }
  }

  if (toolDockBaseBounds) {
    mainWindow.setBounds(toolDockBaseBounds)
    toolDockBaseBounds = null
  }

  return { success: true }
})
registerFsHandlers()
registerPortForwardHandlers()
registerSnippetHandlers()
registerCommandHistoryHandlers()
registerConnectionStatsHandlers()
registerSessionTemplateHandlers()
registerBackupHandlers()
registerServerMonitorHandlers()
registerSSHKeyHandlers()
registerAuditLogHandlers()
registerSessionLockHandlers()
registerTaskSchedulerHandlers()
registerWorkflowHandlers()
registerAIHandlers(ipcMain, aiManager)
registerRDPHandlers()
registerVNCHandlers()
registerIPMIHandlers()
registerSyncHandlers()
registerQuickCommandHandlers()
registerLazyScriptHandlers()
registerFirewallHandlers()
registerPortHandlers()
registerDockerHandlers()
registerFail2BanHandlers()
registerTerminalBackgroundHandlers()
registerMCPHandlers()

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    },
    title: 'MShell - SSH Client',
    show: false,
    autoHideMenuBar: true, // 自动隐藏菜单栏
    frame: true // 保留窗口边框
  })

  // 完全移除菜单栏
  mainWindow.setMenuBarVisibility(false)
  mainWindow.setMenu(null)

  // Load the app
  if (process.env.VITE_DEV_SERVER_URL) {
    // 开发模式：等待 Vite 服务器准备好
    const loadDevServer = async () => {
      // 强制使用IPv4地址，避免localhost解析问题
      const url = 'http://127.0.0.1:5173'
      let retries = 0
      const maxRetries = 15

      console.log('Waiting for Vite dev server at', url)

      while (retries < maxRetries) {
        try {
          // 先测试服务器是否可达
          const http = require('http')
          await new Promise<void>((resolve, reject) => {
            const req = http.get(url, (res: any) => {
              if (res.statusCode === 200 || res.statusCode === 304) {
                resolve()
              } else {
                reject(new Error(`Server returned ${res.statusCode}`))
              }
            })
            req.on('error', reject)
            req.setTimeout(2000, () => {
              req.destroy()
              reject(new Error('Timeout'))
            })
          })

          // 服务器可达，加载页面
          await mainWindow!.loadURL(url)
          mainWindow!.webContents.openDevTools()
          console.log('Successfully loaded dev server')
          break
        } catch (error) {
          retries++
          if (retries >= maxRetries) {
            logger.logError('system', 'Failed to load dev server', error as Error)
            console.error('Failed to load dev server after', maxRetries, 'retries:', error)
            console.error('Please make sure Vite dev server is running on http://127.0.0.1:5173')
          } else {
            console.log(`Waiting for dev server... (attempt ${retries}/${maxRetries})`)
            await new Promise(resolve => setTimeout(resolve, 1500))
          }
        }
      }
    }

    loadDevServer()
  } else {
    mainWindow.loadFile(join(__dirname, '../dist/index.html'))
  }

  // Handle local shortcuts - 支持用户自定义配置
  mainWindow.webContents.on('before-input-event', (event, input) => {
    // Check for Ctrl/Cmd modifier
    const control = process.platform === 'darwin' ? input.meta : input.control
    const settings = appSettingsManager.getSettings()
    const shortcuts = settings.shortcuts || {}

    // 辅助函数：检查快捷键是否匹配（支持用户自定义和清除）
    const matchShortcut = (id: string, defaultKey: string, defaultCtrl = true, defaultAlt = false, defaultShift = false): boolean => {
      const shortcut = shortcuts[id]
      
      // 如果用户配置了该快捷键
      if (shortcut !== undefined) {
        // 如果 key 为空，表示用户清除了该快捷键，不触发
        if (!shortcut.key) return false
        
        // 使用用户配置的快捷键
        const keyMatch = shortcut.key.toLowerCase() === input.key.toLowerCase() ||
                        (typeof input.code === 'string' && shortcut.key.toLowerCase() === input.code.replace('Key', '').toLowerCase())
        const ctrlMatch: boolean = !!shortcut.ctrl === !!control
        const altMatch: boolean = !!shortcut.alt === !!input.alt
        const shiftMatch: boolean = !!shortcut.shift === !!input.shift
        
        return keyMatch && ctrlMatch && altMatch && shiftMatch
      }
      
      // 使用默认快捷键
      const keyMatch = defaultKey.toLowerCase() === input.key.toLowerCase()
      return keyMatch && defaultCtrl === !!control && defaultAlt === !!input.alt && defaultShift === !!input.shift
    }

    if (input.type === 'keyDown') {
      // Ctrl+Alt+L: 锁定会话
      if (matchShortcut('lock-session', 'l', true, true, false)) {
        mainWindow?.webContents.send('shortcut:lock-session')
        event.preventDefault()
        return
      }
      
      // 新建连接 (默认 Ctrl+N)
      if (matchShortcut('new-session', 'n')) {
        mainWindow?.webContents.send('shortcut:new-connection')
        event.preventDefault()
        return
      }
      
      // 快速连接 (默认 Ctrl+T)
      if (matchShortcut('quick-connect', 't')) {
        mainWindow?.webContents.send('shortcut:quick-connect')
        event.preventDefault()
        return
      }
      
      // 搜索 (默认 Ctrl+F)
      if (matchShortcut('search-sessions', 'f')) {
        mainWindow?.webContents.send('shortcut:search')
        event.preventDefault()
        return
      }
      
      // 关闭标签 (默认 Ctrl+W)
      if (matchShortcut('close-tab', 'w')) {
        mainWindow?.webContents.send('shortcut:close-tab')
        event.preventDefault()
        return
      }
      
      // 设置 (默认 Ctrl+,)
      if (matchShortcut('open-settings', ',')) {
        mainWindow?.webContents.send('shortcut:settings')
        event.preventDefault()
        return
      }
      
      // 标签切换快捷键 (Ctrl+Tab / Ctrl+Shift+Tab)
      if (control && !input.alt && input.key.toLowerCase() === 'tab') {
        const nextTabShortcut = shortcuts['next-tab']
        const prevTabShortcut = shortcuts['prev-tab']
        
        // 检查是否被清除
        if (input.shift) {
          if (prevTabShortcut && !prevTabShortcut.key) return // 已清除
          mainWindow?.webContents.send('shortcut:prev-tab')
        } else {
          if (nextTabShortcut && !nextTabShortcut.key) return // 已清除
          mainWindow?.webContents.send('shortcut:next-tab')
        }
        event.preventDefault()
        return
      }
      
      // 数字键切换标签 (Ctrl+1-9)
      if (control && !input.alt && !input.shift) {
        const num = parseInt(input.key)
        if (num >= 1 && num <= 9) {
          const switchTabShortcut = shortcuts[`switch-tab-${num}`]
          // 检查是否被清除
          if (switchTabShortcut && !switchTabShortcut.key) return
          mainWindow?.webContents.send('shortcut:switch-tab', input.key)
          event.preventDefault()
          return
        }
      }
    }
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  // 阻止页面被导航离开应用（例如把文件拖放到非投放区域时，Chromium 会导航到 file://…）。
  // 只允许导航到当前文档本身（忽略 hash/query，兼容开发服务器重载与 hash 路由）。
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const stripDocument = (value: string): string => {
      try {
        const parsed = new URL(value)
        return `${parsed.protocol}//${parsed.host}${parsed.pathname}`
      } catch {
        return value
      }
    }
    const currentURL = mainWindow?.webContents.getURL() || ''
    if (!currentURL || stripDocument(url) !== stripDocument(currentURL)) {
      event.preventDefault()
    }
  })

  // Handle external links
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https:') || url.startsWith('http:')) {
      require('electron').shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  // 处理窗口关闭事件
  mainWindow.on('close', async (event) => {
    // 只有启用了"关闭时最小化"且不是真正退出时，才最小化到托盘
    if (shouldHideToTrayOnClose()) {
      event.preventDefault()

      if (!ensureTray()) {
        console.error('[Main] Cannot close to tray because tray is unavailable; minimizing window instead')
        mainWindow?.minimize()
        return false
      }

      // 检查是否需要锁定（关闭到托盘时锁定）
      try {
        const lockConfig = sessionLockManager.getConfig()
        if (lockConfig.lockOnMinimize && sessionLockManager.hasPassword()) {
          sessionLockManager.lock()
          console.log('[Main] Session locked on close to tray')
        }
      } catch (error) {
        console.error('[Main] Error locking on close to tray:', error)
      }
      
      mainWindow?.hide()
      return false
    }
  })

  // 处理窗口最小化事件
  // minimizeToTray: 点最小化按钮时隐藏到托盘而不是最小化到任务栏
  mainWindow.on('minimize', (event: Electron.Event) => {
    const settings = appSettingsManager.getSettings()
    if (settings.general.minimizeToTray) {
      if (!ensureTray()) {
        console.error('[Main] Cannot minimize to tray because tray is unavailable; using taskbar minimize')
        return
      }

      event.preventDefault()
      mainWindow?.hide()
      console.log('[Main] Window minimized to tray')
    } else {
      console.log('[Main] Window minimized to taskbar')
    }
  })
}

if (gotSingleInstanceLock && isInstallerQuitRequest()) {
  app.whenReady().then(() => {
    requestAppQuit()
  })
}

if (gotSingleInstanceLock && !isInstallerQuitRequest()) {
  app.whenReady().then(async () => {
    handleTerminalBackgroundProtocol()

    crashRecoveryManager.start()

    const crashCheck = crashRecoveryManager.checkForCrash()
    if (crashCheck.crashed) {
      logger.logError('system', 'Application crashed on previous run', new Error('Crash detected'))
    }

    // 初始化审计日志管理器，避免启动后首次写入覆盖旧日志
    await auditLogManager.initialize()

    // 初始化备份管理器
    await backupManager.initialize()

    // 初始化同步管理器
    await syncManager.initialize()

    // 初始化 AI 管理器
    await aiManager.initialize()

    // 初始化本机 Agent/MCP 服务（默认关闭）
    // app ready 之后才能可靠使用 safeStorage：解密 / 迁移 MCP 令牌
    appSettingsManager.resolvePendingSecrets()
    // 锁屏时取消等待中的 Agent 确认，并清空“30 分钟内记住”的授权
    sessionLockManager.on('locked', () => mcpServerManager.onAppLocked())
    // 启动失败（如端口被占用）时 lastError 会通过 mcp:getStatus 显示在设置页，可更换端口或重试
    const mcpResult = await mcpServerManager.initialize()
    if (!mcpResult.success) {
      logger.logError(
        'system',
        'MCP 服务初始化失败',
        new Error(mcpResult.error || 'Unknown MCP error')
      )
    }

    // 应用启动时打开设置
    const settings = appSettingsManager.getSettings()
    syncLoginItemSettings(settings.general.startWithSystem)

    createWindow()

    // 创建托盘图标（应用启动时就创建）
    createTray()

    // 设置 AI Manager 的主窗口引用
    if (mainWindow) {
      aiManager.setMainWindow(mainWindow)

      // 初始化更新管理器
      updateManager.init(mainWindow)

      // 启动时检查更新（如果设置中启用了自动检查）
      const settings = appSettingsManager.getSettings()
      if (settings.updates?.autoCheck) {
        // 延迟检查，等待窗口完全加载
        setTimeout(() => {
          updateManager.checkForUpdates()
        }, 5000)
      }
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow()
      }
    })
  })
}

app.on('window-all-closed', () => {
  if (shouldHideToTrayOnClose()) {
    ensureTray()
    return
  }

  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  isQuitting = true
  if (tray) {
    tray.destroy()
    tray = null
  }
  crashRecoveryManager.stop()
  backupManager.cleanup()
  syncManager.cleanup()
  aiManager.cleanup()
  void mcpServerManager.stop()
})

function getTrayIconPaths() {
  const iconNames =
    process.platform === 'win32'
      ? ['icon.ico', 'icon.png']
      : ['icon.png', 'icon.ico']

  const baseDirs = app.isPackaged
    ? [
        join(process.resourcesPath, 'build'),
        join(process.resourcesPath, 'app.asar.unpacked', 'build'),
        join(__dirname, '../build'),
        join(process.cwd(), 'build')
      ]
    : [join(__dirname, '../build'), join(process.cwd(), 'build')]

  return baseDirs.flatMap((baseDir) => iconNames.map((iconName) => join(baseDir, iconName)))
}

function createFallbackTrayIcon() {
  const buffer = Buffer.alloc(TRAY_ICON_SIZE * TRAY_ICON_SIZE * 4)

  for (let y = 0; y < TRAY_ICON_SIZE; y++) {
    for (let x = 0; x < TRAY_ICON_SIZE; x++) {
      const index = (y * TRAY_ICON_SIZE + x) * 4
      const inMark = x >= 4 && x <= 11 && y >= 4 && y <= 11

      buffer[index] = inMark ? 0x18 : 0x0f
      buffer[index + 1] = inMark ? 0xc9 : 0x8a
      buffer[index + 2] = inMark ? 0x95 : 0xff
      buffer[index + 3] = 0xff
    }
  }

  return nativeImage.createFromBitmap(buffer, {
    width: TRAY_ICON_SIZE,
    height: TRAY_ICON_SIZE,
    scaleFactor: 1
  })
}

function loadTrayIcon() {
  const iconPaths = getTrayIconPaths()

  for (const iconPath of iconPaths) {
    const icon = nativeImage.createFromPath(iconPath)

    if (!icon.isEmpty()) {
      console.log('[Main] Loaded tray icon from:', iconPath)
      return icon.resize({ width: TRAY_ICON_SIZE, height: TRAY_ICON_SIZE })
    }
  }

  console.error(
    '[Main] Failed to load tray icon. Tried:',
    iconPaths.map((iconPath) => `${iconPath} exists=${existsSync(iconPath)}`).join('; ')
  )
  console.warn('[Main] Using generated fallback tray icon')

  return createFallbackTrayIcon()
}

// 创建托盘图标
function createTray() {
  if (tray) return true

  const icon = loadTrayIcon()

  if (icon.isEmpty()) {
    console.error('[Main] Failed to create tray icon')
    return false
  }

  tray = new Tray(icon)

  const contextMenu = Menu.buildFromTemplate([
    {
      label: '显示窗口',
      click: () => {
        restoreMainWindow()
      }
    },
    {
      label: '退出',
      click: () => {
        requestAppQuit()
      }
    }
  ])
  
  tray.setToolTip('MShell - SSH Client')
  tray.setContextMenu(contextMenu)
  
  // 单击托盘图标显示窗口（Windows 习惯）
  tray.on('click', () => {
    if (mainWindow?.isVisible()) {
      mainWindow.hide()
    } else {
      restoreMainWindow()
    }
  })

  // 双击托盘图标显示窗口
  tray.on('double-click', () => {
    restoreMainWindow()
  })

  return true
}


