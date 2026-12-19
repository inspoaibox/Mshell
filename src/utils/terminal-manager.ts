/**
 * 全局终端实例管理器
 * 解决分屏切换时终端数据丢失的问题
 */

import { Terminal } from 'xterm'
import { FitAddon } from 'xterm-addon-fit'
import { WebglAddon } from 'xterm-addon-webgl'
import { SearchAddon } from 'xterm-addon-search'
import { WebLinksAddon } from 'xterm-addon-web-links'
import { terminalShortcutsManager } from './terminal-shortcuts'
import { TerminalInputState } from './terminal-input-state'

// 输入回调类型
export type InputCallback = (data: string, lineBuffer: string) => void

type RendererType = 'auto' | 'webgl' | 'canvas' | 'dom'

type SSHCloseDetails = {
  source?: 'stream' | 'client' | 'socket' | 'manual' | 'timeout' | 'replace'
  reason?: string
  errorMessage?: string
  errorCode?: string
  hadError?: boolean
  closedAt?: string
}

const SSH_CLOSE_SOURCE_LABELS: Record<string, string> = {
  stream: '终端通道',
  client: 'SSH连接',
  socket: '网络连接',
  manual: '手动断开',
  timeout: '会话超时',
  replace: '连接重建'
}

const truncateCloseMessage = (value: string, maxLength = 96) =>
  value.length > maxLength ? `${value.slice(0, maxLength - 1)}...` : value

const formatSSHCloseDetails = (details?: SSHCloseDetails) => {
  if (!details) return ''

  const sourceLabel = details.source ? SSH_CLOSE_SOURCE_LABELS[details.source] || details.source : ''
  if (details.errorMessage) {
    return truncateCloseMessage(`${sourceLabel || '错误'}: ${details.errorMessage}`)
  }
  if (details.errorCode) {
    return truncateCloseMessage(`${sourceLabel || '错误'}: ${details.errorCode}`)
  }
  if (details.hadError) {
    return sourceLabel ? `${sourceLabel}: socket error` : 'socket error'
  }
  return sourceLabel || truncateCloseMessage(details.reason || '')
}

const hasBackgroundImage = (options: any) =>
  options?.background?.enabled === true && !!options.background.image

const ANSI_ESCAPE_PATTERN = /\x1b(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g

const stripTerminalControlSequences = (text: string) =>
  text.replace(ANSI_ESCAPE_PATTERN, '').replace(/\r/g, '\n')

export const isSensitiveInputPrompt = (text: string): boolean => {
  const normalized = stripTerminalControlSequences(text).replace(/\s+/g, ' ').trim()
  if (!normalized) return false

  return [
    /(?:^|\b)(?:password|passphrase|passcode|pin|otp|verification code|auth(?:entication)? code|secret)\s*[:：]?/i,
    /(?:sudo|su).*password\s*[:：]?/i,
    /(?:enter|input|type|repeat|retype|confirm|current|new).*(?:password|passphrase|pin|otp|code|secret)\s*[:：]?/i,
    /(?:密码|口令|密钥短语|私钥密码|验证码|动态口令|一次性密码)\s*[:：]?/i,
    /(?:输入|请输入|确认|重复|当前|新的).*(?:密码|口令|密钥|验证码)\s*[:：]?/i
  ].some((pattern) => pattern.test(normalized))
}

const parseHexColor = (value?: string): { red: number; green: number; blue: number } | null => {
  if (!value) return null

  const trimmed = value.trim()
  const shortHex = trimmed.match(/^#([0-9a-f]{3})$/i)
  const longHex = trimmed.match(/^#([0-9a-f]{6})$/i)
  const hex = shortHex
    ? shortHex[1]
        .split('')
        .map((part) => part + part)
        .join('')
    : longHex?.[1]

  if (!hex) return null

  return {
    red: parseInt(hex.slice(0, 2), 16),
    green: parseInt(hex.slice(2, 4), 16),
    blue: parseInt(hex.slice(4, 6), 16)
  }
}

const getRelativeLuminance = (value?: string): number | null => {
  const color = parseHexColor(value)
  if (!color) return null

  const channel = (component: number) => {
    const normalized = component / 255
    return normalized <= 0.03928
      ? normalized / 12.92
      : Math.pow((normalized + 0.055) / 1.055, 2.4)
  }

  return 0.2126 * channel(color.red) + 0.7152 * channel(color.green) + 0.0722 * channel(color.blue)
}

const isLightTerminalTheme = (theme: any) => {
  const luminance = getRelativeLuminance(theme?.background)
  return luminance !== null && luminance > 0.72
}

const shouldUseWebgl = (options: any) => {
  const rendererType: RendererType = options?.rendererType || 'auto'
  if (rendererType !== 'auto' && rendererType !== 'webgl') return false

  // Background images require xterm transparency; light themes show visible glyph
  // fringing with WebGL's texture atlas, especially after transparency is enabled.
  if (hasBackgroundImage(options) || isLightTerminalTheme(options?.theme)) return false

  return true
}

interface TerminalInstance {
  terminal: Terminal
  fitAddon: FitAddon
  searchAddon: SearchAddon
  webLinksAddon: WebLinksAddon
  webglAddon?: WebglAddon
  container: HTMLElement | null
  connectionId: string
  handlersRegistered: boolean // 跟踪事件处理器是否已注册
  unsubscribers: Array<() => void> // 存储取消订阅函数，销毁时调用
  // 可更新的回调引用 - 解决闭包陷阱问题
  inputCallback: InputCallback | null
  inputState: TerminalInputState
  terminalInputHandler: ((data: string) => void) | null
  cursorCallback: ((position: { x: number; y: number }) => void) | null
  dataCallback: ((data: string) => void) | null
  outputCallback: ((data: string) => void) | null // SSH 输出回调（用于错误检测等）
  outputSubscribers: Set<(data: string) => void> // 临时监听器，不覆盖主输出回调
  copyOnSelect: boolean // 选中自动复制
  selectionDisposable?: { dispose: () => void } // 选中事件监听器
  bracketedPasteEnabled: boolean // 远端是否启用了 bracketed paste mode
  echoEnabled: boolean // 终端是否处于回显模式（false = 密码输入等无回显场景）
  pendingViewportRefresh: boolean // 终端隐藏期间收到输出后，重新显示时刷新 viewport
  pendingScrollToBottom: boolean // 终端隐藏期间位于底部，重新显示时恢复到底部
  searchActive: boolean
  lastCloseNoticeAt: number
  lastCloseNoticeKey: string
}

class TerminalManager {
  private instances = new Map<string, TerminalInstance>()

  /**
   * 获取或创建终端实例
   */
  getOrCreate(connectionId: string, container: HTMLElement | null, options: any): TerminalInstance {
    // 如果已存在，直接返回
    if (this.instances.has(connectionId)) {
      const instance = this.instances.get(connectionId)!

      // 如果容器变了，重新挂载
      if (container && instance.container !== container) {
        console.log(`[TerminalManager] Remounting terminal ${connectionId} to new container`)
        instance.terminal.open(container)
        instance.container = container
        this.fit(connectionId)
      }

      return instance
    }

    // 创建新实例
    console.log(`[TerminalManager] Creating new terminal instance for ${connectionId}`)

    const terminal = new Terminal({
      fontSize: options.fontSize || 14,
      fontFamily: options.fontFamily || "'JetBrains Mono', monospace",
      cursorStyle: options.cursorStyle || 'block',
      cursorBlink: options.cursorBlink !== false,
      scrollback: options.scrollback || 10000,
      theme: options.theme,
      allowProposedApi: true,
      overviewRulerWidth: 8,
      allowTransparency: true,
      convertEol: false, // 关闭自动换行转换，由服务端PTY的ONLCR处理，避免双重转换导致显示错位
      windowsMode: false, // SSH 目标通常是 Linux/Unix，不应使用 Windows 模式
      altClickMovesCursor: true,
      rightClickSelectsWord: false,
      macOptionIsMeta: false,
      disableStdin: false
    })

    // 注册自定义按键处理器 (使用可配置的快捷键)
    // 移入 Manager 统一管理，避免 View 组件重复注册导致重复触发
    terminal.attachCustomKeyEventHandler((event) => {
      if (event.type !== 'keydown') return true

      // 终端复制 (默认 Ctrl+Shift+C)
      if (terminalShortcutsManager.matches(event, 'copy')) {
        const selection = terminal.getSelection()
        if (selection) {
          navigator.clipboard.writeText(selection)
          return false
        }
        return false
      }

      // 终端粘贴 (默认 Ctrl+Shift+V)
      if (terminalShortcutsManager.matches(event, 'paste')) {
        event.preventDefault()
        event.stopPropagation()

        if (!event.repeat) {
          navigator.clipboard
            .readText()
            .then((text) => {
              if (text) {
                // 统一换行符：将 \r\n 和单独的 \n 都转为 \r（SSH 终端标准）
                const normalizedText = text.replace(/\r\n/g, '\r').replace(/\n/g, '\r')
                // 只在远端启用了 bracketed paste mode 时才包裹序列
                // 否则直接发送原始文本，避免远端显示 ^[[200~ 等乱码
                const inst = this.instances.get(connectionId)
                const pasteText = inst?.bracketedPasteEnabled
                  ? `\x1b[200~${normalizedText}\x1b[201~`
                  : normalizedText
                window.electronAPI.ssh.write(connectionId, pasteText)

                if (inst) {
                  if (inst.echoEnabled && inst.terminal.buffer.active.type === 'normal') inst.inputState.feed(text)
                  else inst.inputState.reset(false)
                  inst.inputCallback?.('', inst.inputState.canSuggest ? inst.inputState.snapshot().text : '')
                }
              }
            })
            .catch((err) => {
              console.error('[TerminalManager] Clipboard read failed:', err)
            })
        }
        return false
      }

      // 终端全选 (默认 Ctrl+Shift+A)
      if (terminalShortcutsManager.matches(event, 'selectAll')) {
        terminal.selectAll()
        return false
      }

      // 清屏 (默认 Ctrl+L) - 让 shell 处理
      if (terminalShortcutsManager.matches(event, 'clear')) {
        return true
      }

      // 特殊按键放行
      const specialKeys = [
        'Delete',
        'Backspace',
        'Home',
        'End',
        'PageUp',
        'PageDown',
        'ArrowUp',
        'ArrowDown',
        'ArrowLeft',
        'ArrowRight',
        'Insert',
        'Tab',
        'Enter',
        'Escape'
      ]

      if (specialKeys.includes(event.key)) return true

      // 功能键 F1-F12 放行
      if (event.key.startsWith('F') && event.key.length <= 3) {
        const fNum = parseInt(event.key.substring(1))
        if (fNum >= 1 && fNum <= 12) return true
      }

      return true
    })

    const fitAddon = new FitAddon()
    terminal.loadAddon(fitAddon)

    const searchAddon = new SearchAddon()
    terminal.loadAddon(searchAddon)

    const webLinksAddon = new WebLinksAddon((event, uri) => {
      event.preventDefault()
      window.open(uri, '_blank')
    })
    terminal.loadAddon(webLinksAddon)

    let webglAddon: WebglAddon | undefined
    if (shouldUseWebgl(options)) {
      try {
        webglAddon = new WebglAddon()
        terminal.loadAddon(webglAddon)
      } catch (error) {
        if (options.rendererType === 'webgl') {
          console.warn('WebGL renderer not available:', error)
        }
      }
    }

    if (container) {
      terminal.open(container)
      fitAddon.fit()
    }

    const instance: TerminalInstance = {
      terminal,
      fitAddon,
      searchAddon,
      webLinksAddon,
      webglAddon,
      container,
      connectionId,
      handlersRegistered: false,
      unsubscribers: [],
      // 初始化可更新的回调引用
      inputCallback: null,
      inputState: new TerminalInputState(),
      terminalInputHandler: null,
      cursorCallback: null,
      dataCallback: null,
      outputCallback: null,
      outputSubscribers: new Set(),
      copyOnSelect: options.copyOnSelect || false,
      bracketedPasteEnabled: false,
      echoEnabled: true, // 默认回显开启
      pendingViewportRefresh: false,
      pendingScrollToBottom: false,
      searchActive: false,
      lastCloseNoticeAt: 0,
      lastCloseNoticeKey: ''
    }

    if (container) {
      this.syncRemoteWindowSize(instance)
    }

    // 设置选中自动复制
    if (options.copyOnSelect) {
      this.setupCopyOnSelect(instance)
    }

    const parsedInput = terminal.onWriteParsed(() => {
      const buffer = terminal.buffer.active
      if (buffer.type !== 'normal' || !instance.echoEnabled) {
        instance.inputState.reset(false)
        instance.inputCallback?.('', '')
      } else {
        const line = buffer.getLine(buffer.baseY + buffer.cursorY)?.translateToString(true) || ''
        instance.inputState.observePrompt(line)
      }
      if (instance.container && instance.cursorCallback && instance.inputState.canSuggest) {
        const rect = instance.container.getBoundingClientRect()
        const dims = (terminal as any)._core?._renderService?.dimensions?.css?.cell
        if (rect.width > 0 && rect.height > 0) instance.cursorCallback({
          x: rect.left + 4 + buffer.cursorX * (dims?.width || 9),
          y: rect.top + 4 + buffer.cursorY * (dims?.height || 20)
        })
      }
    })
    const directoryMarker = terminal.parser.registerOscHandler(7, value => {
      try {
        const url = new URL(value)
        if (url.protocol === 'file:') instance.inputState.setDirectory(decodeURIComponent(url.pathname))
      } catch { /* Ignore malformed shell directory markers. */ }
      return false
    })
    instance.unsubscribers.push(() => parsedInput.dispose(), () => directoryMarker.dispose())

    // 注册 SSH 事件监听器 (Data Layer)
    // 这样即使 UI 组件被销毁重建，数据处理也不会中断
    console.log(`[TerminalManager] Registering persistent SSH event listeners for ${connectionId}`)

    // 1. SSH Data
    const unsubData = window.electronAPI.ssh.onData((id: string, data: string | Uint8Array) => {
      if (id === connectionId) {
        this.writeTerminalOutput(instance, data)

        // 检测远端是否启用/禁用了 bracketed paste mode
        // \x1b[?2004h = 启用, \x1b[?2004l = 禁用
        let strForDetect: string | undefined
        if (typeof data === 'string') {
          strForDetect = data
        } else {
          try {
            strForDetect = new TextDecoder('utf-8').decode(
              data instanceof Uint8Array ? data : new Uint8Array(data as any)
            )
          } catch {
            /* ignore */
          }
        }
        if (strForDetect) {
          if (strForDetect.includes('\x1b[?2004h')) {
            instance.bracketedPasteEnabled = true
          }
          if (strForDetect.includes('\x1b[?2004l')) {
            instance.bracketedPasteEnabled = false
          }
          // 检测密码输入模式：服务器输出包含密码提示关键词时禁用补全
          // 常见密码提示：password:, Password:, passphrase:, Enter password 等
          if (isSensitiveInputPrompt(strForDetect)) {
            instance.echoEnabled = false
          }
          // 检测命令提示符（说明密码输入已完成，恢复补全）
          // 常见提示符结尾：$ # % >（去除 ANSI 转义序列后）
          const stripped = strForDetect.replace(/\x1b\[[0-9;]*[mGKHF]/g, '')
          if (/[$#%>]\s*$/.test(stripped.trimEnd())) {
            instance.echoEnabled = true
          }
        }

        // 调用输出回调（用于错误检测等）
        if (instance.outputCallback) {
          // 将数据转换为字符串
          let strData: string
          if (typeof data === 'string') {
            strData = data
          } else {
            // 处理各种二进制数据类型（Uint8Array, ArrayBuffer, Buffer 等）
            // 注意：Electron IPC 可能会改变数据类型，所以需要更健壮的检测
            try {
              // 尝试将数据转换为 Uint8Array 并解码
              let uint8Data: Uint8Array
              const anyData = data as any

              if (data instanceof Uint8Array) {
                uint8Data = data
              } else if (ArrayBuffer.isView(anyData)) {
                uint8Data = new Uint8Array(anyData.buffer, anyData.byteOffset, anyData.byteLength)
              } else if (anyData instanceof ArrayBuffer) {
                uint8Data = new Uint8Array(anyData)
              } else if (Array.isArray(anyData)) {
                uint8Data = new Uint8Array(anyData)
              } else if (typeof anyData === 'object' && anyData !== null) {
                // 处理类数组对象（如 {0: 76, 1: 105, ...}）
                const values = Object.values(anyData).filter(
                  (v) => typeof v === 'number'
                ) as number[]
                if (values.length > 0) {
                  uint8Data = new Uint8Array(values)
                } else {
                  uint8Data = new Uint8Array(0)
                }
              } else {
                uint8Data = new Uint8Array(0)
              }
              strData = new TextDecoder('utf-8').decode(uint8Data)
            } catch (e) {
              // 解码失败，使用空字符串
              console.warn('[TerminalManager] Failed to decode SSH data:', e)
              strData = ''
            }
          }

          // 只有非空数据才调用回调
          if (strData) {
            instance.outputCallback(strData)
          }
        }

        if (strForDetect) {
          for (const subscriber of [...instance.outputSubscribers]) {
            try {
              subscriber(strForDetect)
            } catch (error) {
              console.warn('[TerminalManager] Output subscriber failed:', error)
            }
          }
        }

        // 更新流量统计（接收）
        try {
          const dataForBlob = typeof data === 'string' ? data : new Uint8Array(data as Uint8Array)
          const bytesIn = new Blob([dataForBlob]).size
          const api = (window as any).electronAPI
          api.connectionStats?.updateTraffic?.(connectionId, bytesIn, 0)
        } catch (error) {
          // 忽略统计错误
        }
      }
    })
    instance.unsubscribers.push(unsubData)

    // 2. SSH Error
    const unsubError = window.electronAPI.ssh.onError((id: string, error: string) => {
      if (id === connectionId) {
        this.writeTerminalOutput(instance, `\r\n\x1b[31mError: ${error}\x1b[0m\r\n`)
      }
    })
    instance.unsubscribers.push(unsubError)

    // 3. SSH Close
    const unsubClose = window.electronAPI.ssh.onClose((id: string, details?: SSHCloseDetails) => {
      if (id === connectionId) {
        instance.inputState.reset(false)
        instance.inputCallback?.('', '')
        const now = Date.now()
        const closeKey =
          details?.closedAt || `${details?.source || 'unknown'}:${details?.reason || ''}`
        if (instance.lastCloseNoticeKey === closeKey || now - instance.lastCloseNoticeAt < 1000) {
          return
        }

        instance.lastCloseNoticeAt = now
        instance.lastCloseNoticeKey = closeKey

        const closeReason = formatSSHCloseDetails(details)
        this.writeTerminalOutput(
          instance,
          `\r\n\x1b[33mConnection closed${closeReason ? ` (${closeReason})` : ''}\x1b[0m\r\n`
        )
      }
    })
    instance.unsubscribers.push(unsubClose)

    // 4. Reconnecting
    const unsubReconnecting = window.electronAPI.ssh.onReconnecting(
      (id: string, attempt: number, maxAttempts: number) => {
        if (id === connectionId) {
          this.writeTerminalOutput(
            instance,
            `\r\n\x1b[33m正在重连... (尝试 ${attempt}/${maxAttempts})\x1b[0m\r\n`
          )
        }
      }
    )
    instance.unsubscribers.push(unsubReconnecting)

    // 5. Reconnected
    const unsubReconnected = window.electronAPI.ssh.onReconnected((id: string) => {
      if (id === connectionId) {
        instance.lastCloseNoticeAt = 0
        instance.lastCloseNoticeKey = ''
        this.writeTerminalOutput(instance, '\r\n\x1b[32m重连成功！\x1b[0m\r\n')
      }
    })
    instance.unsubscribers.push(unsubReconnected)

    // 6. Reconnect Failed
    const unsubReconnectFailed = window.electronAPI.ssh.onReconnectFailed(
      (id: string, reason: string) => {
        if (id === connectionId) {
          this.writeTerminalOutput(instance, `\r\n\x1b[31m重连失败: ${reason}\x1b[0m\r\n`)
        }
      }
    )
    instance.unsubscribers.push(unsubReconnectFailed)

    this.instances.set(connectionId, instance)
    return instance
  }

  /**
   * 获取终端实例
   */
  get(connectionId: string): TerminalInstance | undefined {
    return this.instances.get(connectionId)
  }

  requestScrollToBottom(connectionId: string): void {
    const instance = this.instances.get(connectionId)
    if (!instance) return

    instance.pendingViewportRefresh = true
    instance.pendingScrollToBottom = true

    if (this.hasVisibleContainer(instance)) {
      this.reveal(connectionId, { scrollToBottom: true })
    }
  }

  setSearchActive(connectionId: string, active: boolean): void {
    const instance = this.instances.get(connectionId)
    if (!instance) return
    instance.searchActive = active
    if (active) instance.pendingScrollToBottom = false
  }

  reveal(connectionId: string, options: { scrollToBottom?: boolean } = {}): void {
    const instance = this.instances.get(connectionId)
    if (!instance || !this.hasVisibleContainer(instance)) return

    const shouldScrollToBottom = !instance.searchActive && (options.scrollToBottom || instance.pendingScrollToBottom)
    this.syncTerminalViewport(instance, shouldScrollToBottom)

    instance.pendingViewportRefresh = false
    instance.pendingScrollToBottom = false
  }

  focus(connectionId: string): void {
    const instance = this.instances.get(connectionId)
    if (!instance) return
    this.reveal(connectionId, { scrollToBottom: true })
    instance.terminal.focus()
  }

  writeLocalOutput(connectionId: string, data: string): void {
    const instance = this.instances.get(connectionId)
    if (!instance) return

    instance.pendingViewportRefresh = true
    instance.pendingScrollToBottom = true
    this.writeTerminalOutput(instance, data)
  }

  setRendererMode(connectionId: string, options: any): void {
    const instance = this.instances.get(connectionId)
    if (!instance) return

    if (!shouldUseWebgl(options)) {
      if (instance.webglAddon) {
        instance.webglAddon.dispose()
        instance.webglAddon = undefined
      }
      return
    }

    if (instance.webglAddon) return

    try {
      const webglAddon = new WebglAddon()
      instance.terminal.loadAddon(webglAddon)
      instance.webglAddon = webglAddon
    } catch (error) {
      if (options?.rendererType === 'webgl') {
        console.warn('WebGL renderer not available:', error)
      }
    }
  }

  private writeTerminalOutput(instance: TerminalInstance, data: string | Uint8Array): void {
    const wasScrolledToBottom = this.isScrolledToBottom(instance)
    const wasVisible = this.hasVisibleContainer(instance)

    instance.terminal.write(data, () => {
      if (!this.hasVisibleContainer(instance)) {
        instance.pendingViewportRefresh = true
        if (wasScrolledToBottom && !instance.searchActive) {
          instance.pendingScrollToBottom = true
        }
        return
      }

      if (wasScrolledToBottom || !wasVisible || instance.pendingViewportRefresh) {
        this.syncTerminalViewport(instance, !instance.searchActive && (wasScrolledToBottom || instance.pendingScrollToBottom))
        instance.pendingViewportRefresh = false
        instance.pendingScrollToBottom = false
      }
    })
  }

  private isScrolledToBottom(instance: TerminalInstance): boolean {
    const buffer = instance.terminal.buffer.active
    return buffer.viewportY >= buffer.baseY
  }

  private hasVisibleContainer(instance: TerminalInstance): boolean {
    if (!instance.container || !instance.container.isConnected) {
      return false
    }

    const rect = instance.container.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0 && instance.container.getClientRects().length > 0
  }

  private syncTerminalViewport(instance: TerminalInstance, scrollToBottom = false): void {
    if (scrollToBottom) {
      instance.terminal.scrollToBottom()
    }

    const core = (instance.terminal as any)._core
    core?.viewport?.syncScrollArea?.(true)

    if (instance.terminal.rows > 0) {
      instance.terminal.refresh(0, instance.terminal.rows - 1)
    }
  }

  /**
   * 设置输入回调 - 每次组件挂载时调用，更新回调引用
   * 这样可以解决闭包陷阱问题
   */
  setInputCallback(connectionId: string, callback: InputCallback | null): void {
    const instance = this.instances.get(connectionId)
    if (instance) {
      instance.inputCallback = callback
    }
  }

  /**
   * 设置光标位置回调
   */
  setCursorCallback(
    connectionId: string,
    callback: ((position: { x: number; y: number }) => void) | null
  ): void {
    const instance = this.instances.get(connectionId)
    if (instance) {
      instance.cursorCallback = callback
    }
  }

  /**
   * 设置数据回调（用于广播等功能）
   */
  setDataCallback(connectionId: string, callback: ((data: string) => void) | null): void {
    const instance = this.instances.get(connectionId)
    if (instance) {
      instance.dataCallback = callback
    }
  }

  /**
   * 设置输出回调（用于错误检测等功能）
   */
  setOutputCallback(connectionId: string, callback: ((data: string) => void) | null): void {
    const instance = this.instances.get(connectionId)
    if (instance) {
      console.log(
        `[TerminalManager] setOutputCallback for ${connectionId}, callback: ${callback ? 'set' : 'null'}`
      )
      instance.outputCallback = callback
    } else {
      console.warn(`[TerminalManager] setOutputCallback: instance not found for ${connectionId}`)
    }
  }

  /**
   * 设置选中自动复制功能
   */
  private setupCopyOnSelect(instance: TerminalInstance): void {
    // 先清理旧的监听器
    if (instance.selectionDisposable) {
      instance.selectionDisposable.dispose()
    }

    // 监听选中变化事件
    instance.selectionDisposable = instance.terminal.onSelectionChange(() => {
      if (instance.copyOnSelect && !instance.searchActive) {
        const selection = instance.terminal.getSelection()
        if (selection && selection.trim()) {
          navigator.clipboard
            .writeText(selection)
            .then(() => {
              console.log(
                `[TerminalManager] Auto-copied selection: ${selection.substring(0, 50)}...`
              )
            })
            .catch((err) => {
              console.error('[TerminalManager] Failed to auto-copy selection:', err)
            })
        }
      }
    })
  }

  /**
   * 设置或更新选中自动复制选项
   */
  setCopyOnSelect(connectionId: string, enabled: boolean): void {
    const instance = this.instances.get(connectionId)
    if (instance) {
      instance.copyOnSelect = enabled
      if (enabled && !instance.selectionDisposable) {
        this.setupCopyOnSelect(instance)
      }
      console.log(`[TerminalManager] setCopyOnSelect for ${connectionId}: ${enabled}`)
    }
  }

  /**
   * 更新所有终端的选中自动复制设置
   */
  updateAllCopyOnSelect(enabled: boolean): void {
    for (const [connectionId, instance] of this.instances) {
      instance.copyOnSelect = enabled
      if (enabled && !instance.selectionDisposable) {
        this.setupCopyOnSelect(instance)
      }
      console.log(`[TerminalManager] Updated copyOnSelect for ${connectionId}: ${enabled}`)
    }
  }

  /**
   * 从终端 buffer 中解析当前工作目录
   * 通过读取最后几行并匹配提示符格式来获取
   */
  getCurrentWorkingDirectory(connectionId: string): string | null {
    const instance = this.instances.get(connectionId)
    if (!instance || !instance.terminal) return null

    const terminal = instance.terminal
    const buffer = terminal.buffer.active

    // 从最后一行往前搜索，找到包含提示符的行
    const linesToCheck = 20
    const currentLine = buffer.cursorY + buffer.viewportY

    console.log(
      `[TerminalManager] getCurrentWorkingDirectory: checking lines from ${currentLine}, viewportY=${buffer.viewportY}, cursorY=${buffer.cursorY}`
    )

    for (let i = currentLine; i >= Math.max(0, currentLine - linesToCheck); i--) {
      const line = buffer.getLine(i)
      if (!line) continue

      const lineText = line.translateToString(true)
      if (!lineText.trim()) continue

      console.log(`[TerminalManager] Line ${i}: "${lineText}"`)

      // 尝试匹配常见的提示符格式
      // 格式1: user@host:path$ 或 user@host:path#
      // 例如: root@VM-16-9-debian:~/gin-vue-weapp#
      // 注意：路径可能包含 - . _ 等字符，使用更宽松的匹配
      const match1 = lineText.match(/[\w-]+@[\w.-]+:([~\/][^\s#$]*)[#$]\s*$/)
      if (match1 && match1[1]) {
        const cwd = match1[1].trim()
        console.log(`[TerminalManager] Detected cwd from prompt (format1): ${cwd}`)
        return cwd
      }

      // 格式1b: 提示符可能在行中间（前面有其他输出）
      // 例如: "some output root@VM-16-9-debian:~/gin-vue-weapp#"
      const match1b = lineText.match(/([\w-]+@[\w.-]+):([~\/][^\s#$]*)[#$]\s*$/)
      if (match1b && match1b[2]) {
        const cwd = match1b[2].trim()
        console.log(`[TerminalManager] Detected cwd from prompt (format1b): ${cwd}`)
        return cwd
      }

      // 格式2: [user@host path]$
      const match2 = lineText.match(/\[[\w-]+@[\w.-]+\s+([~\/][^\]]*)\][#$]\s*$/)
      if (match2 && match2[1]) {
        const cwd = match2[1].trim()
        console.log(`[TerminalManager] Detected cwd from prompt (format2): ${cwd}`)
        return cwd
      }

      // 格式3: path$ 或 path# (简化的提示符)
      const match3 = lineText.match(/^([~\/][\w\/._-]*)[#$%>]\s*$/)
      if (match3 && match3[1]) {
        const cwd = match3[1].trim()
        console.log(`[TerminalManager] Detected cwd from prompt (format3): ${cwd}`)
        return cwd
      }

      // 格式4: PS1 可能只显示最后一级目录名
      // 例如: "gin-vue-weapp#" - 这种情况无法获取完整路径，跳过
    }

    console.log(`[TerminalManager] getCurrentWorkingDirectory: no match found`)
    return null
  }

  /**
   * 销毁终端实例
   */
  destroy(connectionId: string): void {
    const instance = this.instances.get(connectionId)
    if (!instance) return

    console.log(`[TerminalManager] Destroying terminal instance ${connectionId}`)

    try {
      // 调用所有取消订阅函数，移除 IPC 事件监听器
      if (instance.unsubscribers) {
        for (const unsubscribe of instance.unsubscribers) {
          try {
            unsubscribe()
          } catch (e) {
            console.warn('Error unsubscribing:', e)
          }
        }
        instance.unsubscribers = []
      }

      // 清理选中事件监听器
      if (instance.selectionDisposable) {
        instance.selectionDisposable.dispose()
      }

      // xterm 5 can enqueue a viewport refresh on the frame after a resize.
      // Detach IPC immediately, but let that refresh finish before releasing the renderer.
      const disposeRenderer = () => {
        try {
          instance.searchAddon?.dispose()
          instance.fitAddon?.dispose()
          instance.webglAddon?.dispose()
          instance.terminal?.dispose()
        } catch (error) {
          console.error('Error disposing terminal renderer:', error)
        }
      }
      if (typeof requestAnimationFrame === 'function' && instance.terminal?.element) {
        // 窗口最小化或被遮挡时 rAF 会暂停，用定时器兜底，保证渲染器（含 WebGL 上下文）及时释放
        let disposed = false
        const disposeOnce = () => {
          if (disposed) return
          disposed = true
          clearTimeout(fallback)
          disposeRenderer()
        }
        const fallback = setTimeout(disposeOnce, 250)
        requestAnimationFrame(() => requestAnimationFrame(disposeOnce))
      } else {
        disposeRenderer()
      }
    } catch (error) {
      console.error('Error disposing terminal:', error)
    }

    this.instances.delete(connectionId)
  }

  /**
   * 调整终端大小
   */
  fit(connectionId: string): void {
    const instance = this.instances.get(connectionId)
    if (instance?.fitAddon) {
      if (!this.hasUsableContainerSize(instance)) {
        return
      }

      instance.fitAddon.fit()
      this.syncRemoteWindowSize(instance)
    }
  }

  subscribeOutput(connectionId: string, callback: (data: string) => void): () => void {
    const instance = this.instances.get(connectionId)
    if (!instance) return () => undefined
    instance.outputSubscribers.add(callback)
    return () => instance.outputSubscribers.delete(callback)
  }

  private hasUsableContainerSize(instance: TerminalInstance): boolean {
    if (!instance.container || !instance.container.isConnected) {
      return false
    }

    const rect = instance.container.getBoundingClientRect()
    return rect.width > 20 && rect.height > 20
  }

  /**
   * 将当前 xterm 行列数同步到远端 PTY。
   * fitAddon.fit() 只有在本地尺寸变化时才会触发 xterm 的 onResize；
   * 初次挂载时如果 onResize 尚未注册，远端会继续使用初始 PTY 尺寸，
   * nano/vim/top 这类全屏程序就会按错误行数重绘底部区域。
   */
  private syncRemoteWindowSize(instance: TerminalInstance): void {
    const cols = instance.terminal.cols
    const rows = instance.terminal.rows

    if (!Number.isFinite(cols) || !Number.isFinite(rows) || cols <= 0 || rows <= 0) {
      return
    }

    try {
      window.electronAPI.ssh.resize(instance.connectionId, cols, rows)
    } catch (error) {
      console.warn(
        `[TerminalManager] Failed to sync terminal size for ${instance.connectionId}:`,
        error
      )
    }
  }

  /**
   * 获取所有实例ID
   */
  getAllIds(): string[] {
    return Array.from(this.instances.keys())
  }

  /**
   * 清理所有实例
   */
  destroyAll(): void {
    for (const connectionId of this.instances.keys()) {
      this.destroy(connectionId)
    }
  }
}

export const terminalManager = new TerminalManager()
