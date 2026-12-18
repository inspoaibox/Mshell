import { reactive } from 'vue'
import { terminalShortcutsManager } from './terminal-shortcuts'

/**
 * 终端顶部工具栏：工具定义、面板快捷键，以及所有终端标签共享的显示配置。
 * 配置保存在模块级单例中，任一标签修改后其它标签立即同步，避免互相覆盖。
 */

export const TOOLBAR_TOOL_IDS = [
  'font',
  'theme',
  'background',
  'snippet',
  'search',
  'history',
  'monitor',
  'docker',
  'file',
  'ai',
  'quickCommand',
  'firewall',
  'fail2ban',
  'ports'
] as const

export type ToolbarToolId = (typeof TOOLBAR_TOOL_IDS)[number]

/** 会打开右侧工具面板的工具 */
export type ToolbarPanelId = Exclude<ToolbarToolId, 'font' | 'theme' | 'background' | 'search'>

export interface ToolbarToolMeta {
  id: ToolbarToolId
  /** locale key：toolbar.tools.<id> */
  labelKey: string
  /** Ctrl+Shift+<key>（macOS 为 ⌘⇧<key>） */
  shortcutKey?: string
  /** 需要 SSH 连接才能使用 */
  requiresConnection?: boolean
}

export const TOOLBAR_TOOLS: Record<ToolbarToolId, ToolbarToolMeta> = {
  font: { id: 'font', labelKey: 'toolbar.tools.font' },
  theme: { id: 'theme', labelKey: 'toolbar.tools.theme' },
  background: { id: 'background', labelKey: 'toolbar.tools.background' },
  snippet: { id: 'snippet', labelKey: 'toolbar.tools.snippet', shortcutKey: 'S' },
  search: { id: 'search', labelKey: 'toolbar.tools.search' },
  history: { id: 'history', labelKey: 'toolbar.tools.history', shortcutKey: 'H' },
  monitor: { id: 'monitor', labelKey: 'toolbar.tools.monitor', shortcutKey: 'M', requiresConnection: true },
  docker: { id: 'docker', labelKey: 'toolbar.tools.docker', shortcutKey: 'D', requiresConnection: true },
  file: { id: 'file', labelKey: 'toolbar.tools.file', shortcutKey: 'E', requiresConnection: true },
  ai: { id: 'ai', labelKey: 'toolbar.tools.ai', shortcutKey: 'K' },
  quickCommand: { id: 'quickCommand', labelKey: 'toolbar.tools.quickCommand', shortcutKey: 'Q' },
  firewall: { id: 'firewall', labelKey: 'toolbar.tools.firewall', shortcutKey: 'G', requiresConnection: true },
  fail2ban: { id: 'fail2ban', labelKey: 'toolbar.tools.fail2ban', shortcutKey: 'B', requiresConnection: true },
  ports: { id: 'ports', labelKey: 'toolbar.tools.ports', shortcutKey: 'P', requiresConnection: true }
}

export interface ToolbarConfig {
  version: 2
  order: ToolbarToolId[]
  hidden: ToolbarToolId[]
  /** 后台检测并显示状态角标 */
  badges: boolean
  /** 启用面板快捷键 */
  shortcuts: boolean
}

export const TOOLBAR_STORAGE_KEY = 'terminal-toolbar-config-v2'
const LEGACY_STORAGE_KEY = 'terminal-toolbar-config'

const isToolId = (value: unknown): value is ToolbarToolId =>
  typeof value === 'string' && (TOOLBAR_TOOL_IDS as readonly string[]).includes(value)

export const defaultToolbarConfig = (): ToolbarConfig => ({
  version: 2,
  order: [...TOOLBAR_TOOL_IDS],
  hidden: [],
  badges: true,
  shortcuts: true
})

/** 补齐新增工具、去掉未知或重复项 */
export const normalizeToolbarConfig = (value: unknown): ToolbarConfig => {
  const fallback = defaultToolbarConfig()
  if (!value || typeof value !== 'object') return fallback
  const input = value as Partial<ToolbarConfig>
  const order: ToolbarToolId[] = []
  for (const id of Array.isArray(input.order) ? input.order : []) {
    if (isToolId(id) && !order.includes(id)) order.push(id)
  }
  for (const id of TOOLBAR_TOOL_IDS) if (!order.includes(id)) order.push(id)
  const hidden = (Array.isArray(input.hidden) ? input.hidden : []).filter(
    (id, index, list): id is ToolbarToolId => isToolId(id) && list.indexOf(id) === index
  )
  return {
    version: 2,
    order,
    hidden,
    badges: input.badges !== false,
    shortcuts: input.shortcuts !== false
  }
}

/** 旧版格式：{ font: true, docker: false, ... } */
export const migrateLegacyToolbarConfig = (value: unknown): ToolbarConfig => {
  const config = defaultToolbarConfig()
  if (value && typeof value === 'object') {
    config.hidden = TOOLBAR_TOOL_IDS.filter(
      (id) => (value as Record<string, unknown>)[id] === false
    )
  }
  return config
}

const readStoredConfig = (): ToolbarConfig => {
  try {
    const saved = localStorage.getItem(TOOLBAR_STORAGE_KEY)
    if (saved) return normalizeToolbarConfig(JSON.parse(saved))
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY)
    if (legacy) return migrateLegacyToolbarConfig(JSON.parse(legacy))
  } catch (error) {
    console.error('Failed to load toolbar config:', error)
  }
  return defaultToolbarConfig()
}

const state = reactive<ToolbarConfig>(readStoredConfig())

const assign = (next: ToolbarConfig) => {
  state.order = next.order
  state.hidden = next.hidden
  state.badges = next.badges
  state.shortcuts = next.shortcuts
}

const persist = () => {
  try {
    localStorage.setItem(TOOLBAR_STORAGE_KEY, JSON.stringify(state))
  } catch (error) {
    console.error('Failed to save toolbar config:', error)
  }
}

if (typeof window !== 'undefined') {
  // 其它窗口修改配置时同步
  window.addEventListener('storage', (event) => {
    if (event.key !== TOOLBAR_STORAGE_KEY || !event.newValue) return
    try {
      assign(normalizeToolbarConfig(JSON.parse(event.newValue)))
    } catch {}
  })
}

export const toolbarConfig = state as Readonly<ToolbarConfig>

export const toolbarActions = {
  setVisible(id: ToolbarToolId, visible: boolean) {
    state.hidden = visible
      ? state.hidden.filter((item) => item !== id)
      : [...new Set([...state.hidden, id])]
    persist()
  },
  move(id: ToolbarToolId, targetIndex: number) {
    const order = state.order.filter((item) => item !== id)
    const index = Math.max(0, Math.min(order.length, targetIndex))
    order.splice(index, 0, id)
    state.order = order
    persist()
  },
  showAll() {
    state.hidden = []
    persist()
  },
  reset() {
    assign(defaultToolbarConfig())
    persist()
  },
  setBadges(enabled: boolean) {
    state.badges = enabled
    persist()
  },
  setShortcuts(enabled: boolean) {
    state.shortcuts = enabled
    persist()
  },
  /** 测试用：重新从存储读取 */
  reload() {
    assign(readStoredConfig())
  }
}

export const isMacPlatform = () =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '')

export const formatToolShortcut = (id: ToolbarToolId, mac = isMacPlatform()): string => {
  const key = TOOLBAR_TOOLS[id].shortcutKey
  if (!key) return ''
  return mac ? `⌘⇧${key}` : `Ctrl+Shift+${key}`
}

/**
 * 键盘事件对应的面板快捷键；与用户自定义的终端快捷键（复制、粘贴等）冲突时让给终端。
 */
export const matchToolShortcut = (
  event: KeyboardEvent,
  mac = isMacPlatform()
): ToolbarPanelId | undefined => {
  const primary = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  if (!primary || !event.shiftKey || event.altKey || event.repeat) return undefined
  const key = event.key.length === 1 ? event.key.toUpperCase() : ''
  if (!key) return undefined
  const tool = TOOLBAR_TOOL_IDS.find((id) => TOOLBAR_TOOLS[id].shortcutKey === key)
  if (!tool) return undefined
  const terminal = terminalShortcutsManager.getAll()
  const conflicts = (Object.keys(terminal) as Array<keyof typeof terminal>).some((name) =>
    terminalShortcutsManager.matches(event, name)
  )
  return conflicts ? undefined : (tool as ToolbarPanelId)
}
