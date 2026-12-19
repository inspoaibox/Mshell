import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { SessionConfig, SessionGroup, SessionGroupOrderAction, SessionOrderAction } from '@/types/session'
import type { TerminalBackgroundConfig } from '@/types/terminal-background'
import { terminalShortcutsManager } from '@/utils/terminal-shortcuts'
import { applyAppShellTheme, type AppColorTheme } from '@/utils/app-appearance'

export type ActiveView =
  | 'hosts'
  | 'sessions'
  | 'templates'
  | 'sftp'
  | 'port-forward'
  | 'snippets'
  | 'lazy-scripts'
  | 'statistics'
  | 'tasks'
  | 'workflows'
  | 'keys'
  | 'logs'
  | 'settings'

export interface Tab {
  id: string
  name: string
  session: SessionConfig
  status?: 'connecting' | 'connected' | 'disconnected' | 'reconnecting' | 'error'
  isSplit?: boolean
}

export interface TerminalOptions {
  theme: string
  fontSize: number
  fontFamily: string
  cursorStyle: 'block' | 'underline' | 'bar'
  cursorBlink: boolean
  scrollback: number
  rendererType: 'auto' | 'dom' | 'canvas' | 'webgl'
  copyOnSelect: boolean
  background?: TerminalBackgroundConfig
}

/**
 * 应用全局状态管理
 * 集中管理所有跨组件共享的状态
 */
export const useAppStore = defineStore('app', () => {
  // ============ 视图状态 ============
  const activeView = ref<ActiveView>('sessions')

  function setActiveView(view: ActiveView) {
    activeView.value = view
  }

  // ============ 标签页管理 ============
  const tabs = ref<Tab[]>([])
  const activeTab = ref<string>('')

  // 当前活动的会话
  const currentSession = computed(() => {
    const tab = tabs.value.find((t) => t.id === activeTab.value)
    return tab?.session || null
  })

  // 添加标签页
  function addTab(tab: Tab) {
    tabs.value.push(tab)
    activeTab.value = tab.id
  }

  // 移除标签页
  async function removeTab(tabId: string) {
    const index = tabs.value.findIndex((t) => t.id === tabId)
    if (index !== -1) {
      console.log(`[Store] Removing tab ${tabId}`)

      // 先断开连接，清理资源
      try {
        const sessionType = tabs.value[index].session.type
        if (sessionType === 'ipmi') {
          await window.electronAPI.ipmi.disconnect(tabId)
        } else if (sessionType === 'vnc') {
          await window.electronAPI.vnc.disconnect(tabId)
        } else if (sessionType === 'rdp') {
          await window.electronAPI.rdp.disconnect(tabId)
        } else {
          await window.electronAPI.ssh.disconnect(tabId)
        }
        console.log(`[Store] Disconnected ${tabId}`)
      } catch (error) {
        console.error(`[Store] Error disconnecting ${tabId}:`, error)
      }

      // A tab may move or close while its disconnect request is pending.
      const position = tabs.value.findIndex(tab => tab.id === tabId)
      if (position < 0) return
      tabs.value.splice(position, 1)

      // 如果关闭的是当前标签，切换到相邻标签
      if (activeTab.value === tabId) {
        if (tabs.value.length > 0) {
          activeTab.value = tabs.value[Math.max(0, position - 1)].id
        } else {
          activeTab.value = ''
        }
      }

      // 触发垃圾回收提示（仅在开发模式）
      if (import.meta.env.DEV && typeof global !== 'undefined' && global.gc) {
        setTimeout(() => {
          global.gc?.()
          console.log('[Store] Garbage collection triggered')
        }, 100)
      }
    }
  }

  // 切换到下一个标签
  function nextTab() {
    const currentIndex = tabs.value.findIndex((t) => t.id === activeTab.value)
    if (currentIndex < tabs.value.length - 1) {
      activeTab.value = tabs.value[currentIndex + 1].id
    }
  }

  // 切换到上一个标签
  function prevTab() {
    const currentIndex = tabs.value.findIndex((t) => t.id === activeTab.value)
    if (currentIndex > 0) {
      activeTab.value = tabs.value[currentIndex - 1].id
    }
  }

  // ============ 会话管理 ============
  const sessions = ref<SessionConfig[]>([])
  const groups = ref<SessionGroup[]>([])
  const isLoadingSessions = ref(false)
  const searchQuery = ref('')
  const filteredSessions = computed(() => {
    if (!searchQuery.value.trim()) {
      return sessions.value
    }
    const query = searchQuery.value.toLowerCase().trim()
    return sessions.value.filter((session) => {
      return (
        session.name.toLowerCase().includes(query) ||
        session.host.toLowerCase().includes(query) ||
        session.username.toLowerCase().includes(query) ||
        (session.provider && session.provider.toLowerCase().includes(query)) ||
        (session.region && session.region.toLowerCase().includes(query)) ||
        (session.notes && session.notes.toLowerCase().includes(query))
      )
    })
  })

  // 加载会话数据
  async function loadSessions() {
    isLoadingSessions.value = true
    try {
      const [allSessions, allGroups] = await Promise.all([
        window.electronAPI.session.getAll(),
        window.electronAPI.session.getAllGroups()
      ])
      sessions.value = allSessions
      groups.value = allGroups
    } catch (error) {
      console.error('Failed to load sessions:', error)
      throw error
    } finally {
      isLoadingSessions.value = false
    }
  }

  // 创建会话
  async function createSession(config: Partial<SessionConfig>) {
    const result = await window.electronAPI.session.create(config)
    if (result.success && result.data) {
      sessions.value.push(result.data)
      await loadSessions() // 重新加载以确保分组正确
      return result.data
    } else {
      throw new Error(result.error || '创建会话失败')
    }
  }

  // 更新会话
  async function updateSession(id: string, updates: Partial<SessionConfig>) {
    const result = await window.electronAPI.session.update(id, updates)
    if (!result.success) {
      throw new Error(result.error || '更新会话失败')
    }
    await loadSessions() // 重新加载
  }

  async function updateSessionOrder(id: string, action: SessionOrderAction) {
    const result = await window.electronAPI.session.updateOrder(id, action)
    if (!result.success || !result.data) throw new Error(result.error || '保存会话排序失败')
    sessions.value = result.data
  }

  // 删除会话
  async function deleteSession(id: string) {
    await window.electronAPI.session.delete(id)
    sessions.value = sessions.value.filter((s) => s.id !== id)
  }

  // 创建分组
  async function createGroup(name: string, description?: string) {
    const newGroup = await window.electronAPI.session.createGroup(name, description)
    groups.value.push(newGroup)
    await loadSessions()
    return newGroup
  }

  // 重命名分组
  async function renameGroup(groupId: string, newName: string) {
    const result = await window.electronAPI.session.renameGroup(groupId, newName)
    if (!result.success) throw new Error(result.error || '重命名分组失败')
    await loadSessions()
  }

  // 删除分组
  async function deleteGroup(groupId: string) {
    const result = await window.electronAPI.session.deleteGroup(groupId)
    if (!result.success) throw new Error(result.error || '删除分组失败')
    await loadSessions()
  }

  async function updateGroupOrder(groupId: string, action: SessionGroupOrderAction) {
    const result = await window.electronAPI.session.updateGroupOrder(groupId, action)
    if (!result.success || !result.data) throw new Error(result.error || '保存分组排序失败')
    groups.value = result.data
  }

  // ============ 对话框状态 ============
  const showSessionForm = ref(false)
  const showQuickConnect = ref(false)
  const showTerminalSettings = ref(false)
  const showAIChat = ref(false)
  const editingSession = ref<SessionConfig | null>(null)

  // 打开会话编辑表单
  function openSessionForm(session?: SessionConfig) {
    editingSession.value = session || null
    showSessionForm.value = true
  }

  // 关闭会话表单
  function closeSessionForm() {
    showSessionForm.value = false
    editingSession.value = null
  }

  // ============ 终端配置 ============
  const terminalOptions = ref<TerminalOptions>({
    theme: 'dark',
    fontSize: 14,
    fontFamily: "'JetBrains Mono', monospace",
    cursorStyle: 'block',
    cursorBlink: true,
    scrollback: 10000,
    rendererType: 'webgl',
    copyOnSelect: false,
    background: {
      enabled: false,
      source: 'url',
      image: '',
      opacity: 18,
      fit: 'cover'
    }
  })

  // 更新终端配置
  function updateTerminalOptions(options: Partial<TerminalOptions>) {
    terminalOptions.value = { ...terminalOptions.value, ...options }
  }

  // ============ 应用设置 ============
  async function loadSettings() {
    try {
      const settings = await window.electronAPI.settings.get()
      if (settings) {
        applySettings(settings)
      }
    } catch (error) {
      console.error('Failed to load settings:', error)
    }
  }

  // Language and other settings updates broadcast the entire saved configuration.
  // Preserve an active appearance preview until the saved shell preferences change.
  let lastShell: { theme: AppColorTheme; appearance?: string; navigationMode?: string } | undefined

  function applySettings(settings: any) {
    // 应用主题
    if (settings.general) {
      const { theme = 'dark', appearance, navigationMode = 'auto' } = settings.general
      if (!lastShell || theme !== lastShell.theme || appearance !== lastShell.appearance ||
          navigationMode !== lastShell.navigationMode) {
        lastShell = { theme, appearance, navigationMode }
        applyAppShellTheme(lastShell)
      }
    }

    // 应用终端设置
    if (settings.terminal) {
      updateTerminalOptions({
        theme: settings.terminal.theme,
        fontSize: settings.terminal.fontSize,
        fontFamily: settings.terminal.fontFamily,
        cursorStyle: settings.terminal.cursorStyle,
        cursorBlink: settings.terminal.cursorBlink,
        scrollback: settings.terminal.scrollback,
        rendererType: settings.terminal.rendererType || 'auto',
        copyOnSelect: settings.terminal.copyOnSelect || false,
        background: settings.terminal.background
      })
    }

    if (settings.terminalShortcuts) {
      terminalShortcutsManager.replaceAll(settings.terminalShortcuts)
    }
  }

  // ============ 初始化 ============
  async function initialize() {
    await Promise.all([loadSessions(), loadSettings()])
  }

  return {
    // 视图状态
    activeView,
    setActiveView,

    // 标签页
    tabs,
    activeTab,
    currentSession,
    addTab,
    removeTab,
    nextTab,
    prevTab,

    // 会话管理
    sessions,
    groups,
    isLoadingSessions,
    searchQuery,
    filteredSessions,
    loadSessions,
    createSession,
    updateSession,
    deleteSession,
    createGroup,
    renameGroup,
    deleteGroup,
    updateGroupOrder,
    updateSessionOrder,

    // 对话框
    showSessionForm,
    showQuickConnect,
    showTerminalSettings,
    showAIChat,
    editingSession,
    openSessionForm,
    closeSessionForm,

    // 终端配置
    terminalOptions,
    updateTerminalOptions,

    // 设置
    loadSettings,
    applySettings,

    // 初始化
    initialize
  }
})
