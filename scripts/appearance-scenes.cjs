/**
 * 外观回归截图的"场景"定义：对话框、下拉/弹出层、tooltip、悬停/聚焦状态、各页面子标签、终端与侧边面板。
 * 由 appearance-screenshots.cjs 在 --scenes 时加载。
 *
 * 每个场景：
 *   name     截图文件名 scene-<name>-<外观>-<模式>.png
 *   view     截图前切换到的页面（默认 sessions）
 *   terminal 需要先创建模拟终端标签（主进程的 ssh:connect 已被 appearance-main-guard.cjs 替换，不会真实连接）
 *   open     打开场景；找不到元素时抛错，该张截图跳过并在最后列出
 *   close    关闭场景（之后还会执行通用复位：Esc、点击空白、关闭消息框/提示、清除强制伪类）
 *   wait     open 之后等待的毫秒数
 *
 * 选择器只依赖 V0.2.29 起就存在的模板结构和 store 字段，旧版本构建也能运行。
 */

// 顶部操作按钮：0 分屏、1 AI 助手、2 新建会话（主按钮）、3 批量导入、4 快速连接
const HEADER_BUTTONS = '.app-header .header-actions > button'
const TOOL_BUTTON = '.terminal-tab .terminal-header .action-btn'
// 终端工具栏和分屏按钮用 DOM click 打开：极光外观悬停时按钮上移 1px，真实鼠标悬停会让弹出层位置随机差 1px

const FAKE_SESSION = `{
  id: 'shot-session-demo',
  name: 'demo-server',
  host: '192.0.2.10',
  port: 22,
  username: 'root',
  password: '',
  authType: 'password',
  type: 'ssh',
  notes: '截图用示例会话',
  createdAt: new Date('2026-01-01T08:00:00Z'),
  updatedAt: new Date('2026-01-01T08:00:00Z')
}`

const fakeSession = (id, name, host) =>
  FAKE_SESSION.replace("'shot-session-demo'", `'${id}'`).replace("'demo-server'", `'${name}'`).replace("'192.0.2.10'", `'${host}'`)

// 模拟终端标签：ID 中的 connecting / reconnecting 决定主进程模拟连接的行为
const TERMINAL_TABS = [
  { id: 'shot-term-main', name: 'demo-server', host: '192.0.2.10' },
  { id: 'shot-term-connecting', name: 'staging-db', host: '192.0.2.20' },
  { id: 'shot-term-reconnecting', name: 'backup-node', host: '192.0.2.30' }
]

const store = (expr) => `__shot.store().${expr}`
const toggleSidebar = `(() => { const el = document.querySelector('.sidebar-collapse-toggle'); if (!el) throw new Error('找不到 .sidebar-collapse-toggle'); el.click(); return true })()`

const SETTINGS_TABS = ['sftp', 'security', 'terminal', 'ssh', 'themes', 'backup', 'shortcuts', 'updates', 'sync', 'ai', 'agent-mcp', 'about']

const PANELS = [
  ['snippet', '命令片段'],
  ['history', '命令历史'],
  ['monitor', '监控'],
  ['docker', 'Docker 管理'],
  ['file', '文件管理'],
  ['ai', 'AI 助手'],
  ['quick-command', '快捷命令'],
  ['firewall', '防火墙管理'],
  ['fail2ban', 'Fail2Ban 管理'],
  ['ports', '端口管理']
]

const settingsTab = async (c, tab) => {
  await c.domClick(`#tab-${tab}`)
  await c.sleep(400)
}

const activateTerminal = async (c, id = 'shot-term-main') => {
  await c.ev(store(`activeView = 'sessions'`))
  await c.ev(store(`activeTab = '${id}'`))
  await c.sleep(300)
}

const SCENES = [
  // ---------- 会话页：tooltip、悬停/聚焦 ----------
  { name: 'tooltip-header', open: (c) => c.hover(HEADER_BUTTONS, null, 1), wait: 700 },
  {
    name: 'states-sessions',
    open: async (c) => {
      await c.force(HEADER_BUTTONS, null, 2, ['hover'])
      await c.force(HEADER_BUTTONS, null, 3, ['hover'])
      await c.force(HEADER_BUTTONS, null, 4, ['focus', 'focus-visible'])
      await c.force('.session-list .session-card', null, 0, ['hover'])
      await c.force('.session-list .el-collapse-item__header', null, 1, ['hover'])
      await c.focus('.session-list .search-wrapper input')
    }
  },
  { name: 'sidebar-hover', open: (c) => c.hover('.sidebar .nav-item:not(.is-active)', null, 1), wait: 700 },
  {
    name: 'sidebar-collapsed-tooltip',
    // 折叠按钮只在复古、极光外观显示，用脚本点击；其它外观截到的是折叠状态在该外观下的样子
    open: async (c) => {
      await c.ev(toggleSidebar)
      await c.sleep(400)
      await c.hover('.sidebar .nav-item:not(.is-active)', null, 2)
    },
    close: async (c) => {
      await c.ev(toggleSidebar)
      await c.sleep(300)
    },
    wait: 700
  },

  // ---------- 对话框与消息框 ----------
  { name: 'dialog-session-new', open: (c) => c.ev(store('openSessionForm()')), wait: 800 },
  { name: 'dialog-session-edit', open: (c) => c.ev(store(`openSessionForm(${FAKE_SESSION})`)), wait: 800 },
  { name: 'dialog-quick-connect', open: (c) => c.ev(store('showQuickConnect = true')), wait: 700 },
  { name: 'dialog-batch-import', open: (c) => c.click(HEADER_BUTTONS, null, 3), wait: 700 },
  { name: 'dialog-new-group', open: (c) => c.click('.session-list-header .header-top button'), wait: 700 },
  { name: 'dialog-terminal-settings', open: (c) => c.ev(store('showTerminalSettings = true')), wait: 800 },
  {
    name: 'messagebox-confirm',
    open: (c) =>
      c.ev(
        `__shot.gp().$confirm('确定要删除会话 "demo-server" 吗？此操作不可恢复。', '删除确认', { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' }).catch(() => {}), true`
      ),
    wait: 700
  },
  {
    name: 'messagebox-prompt',
    open: (c) =>
      c.ev(`__shot.gp().$prompt('请输入新的分组名称', '重命名分组', { inputValue: '生产环境', confirmButtonText: '确定', cancelButtonText: '取消' }).catch(() => {}), true`),
    wait: 700
  },
  {
    name: 'toasts',
    open: (c) =>
      c.ev(`(() => {
        document.documentElement.classList.remove('__shot-hide-toasts')
        const gp = __shot.gp()
        gp.$message({ message: '会话已保存', type: 'success', duration: 0 })
        gp.$message({ message: 'SSH 未连接，重连后可用', type: 'warning', duration: 0 })
        gp.$message({ message: '连接失败：认证被拒绝', type: 'error', duration: 0 })
        gp.$message({ message: '已复制到剪贴板', type: 'info', duration: 0 })
        gp.$notify({ title: '连接成功', message: '已连接到 192.0.2.10', type: 'success', duration: 0 })
        gp.$notify({ title: '连接断开', message: '正在尝试重连... (2/5)', type: 'warning', duration: 0 })
        return true
      })()`),
    close: (c) => c.ev(`document.documentElement.classList.add('__shot-hide-toasts'), true`),
    wait: 700
  },
  {
    name: 'ai-chat-panel',
    open: (c) => c.ev(store('showAIChat = true')),
    close: (c) => c.ev(store('showAIChat = false')),
    wait: 1000
  },

  // ---------- 设置页：各子标签、下拉、子对话框 ----------
  ...SETTINGS_TABS.map((tab) => ({ name: `settings-${tab}`, view: 'settings', open: (c) => settingsTab(c, tab), wait: 900 })),
  {
    name: 'settings-select-open',
    view: 'settings',
    open: async (c) => {
      await settingsTab(c, 'terminal')
      await c.click('#pane-terminal .el-select__wrapper', null, 1)
    },
    wait: 800
  },
  {
    name: 'states-settings',
    view: 'settings',
    open: async (c) => {
      await settingsTab(c, 'security')
      await c.force('#pane-security .el-switch', null, 0, ['hover'])
      await c.force('#pane-security .el-input-number__increase', null, 0, ['hover'])
      await c.focus('#pane-security .el-input-number input')
    }
  },
  {
    name: 'dialog-create-backup',
    view: 'settings',
    open: async (c) => {
      await settingsTab(c, 'backup')
      await c.click('#pane-backup .backup-actions button', null, 0)
    },
    wait: 800
  },
  {
    name: 'dialog-restore-backup',
    view: 'settings',
    open: async (c) => {
      await settingsTab(c, 'backup')
      await c.click('#pane-backup .backup-actions button', null, 1)
    },
    wait: 1000
  },
  {
    name: 'dialog-edit-shortcut',
    view: 'settings',
    open: async (c) => {
      await settingsTab(c, 'shortcuts')
      await c.click('#pane-shortcuts .shortcut-actions button', null, 0)
    },
    close: (c) => c.domClick('.el-dialog__footer button', '取消'),
    wait: 800
  },
  { name: 'settings-general', view: 'settings', open: (c) => settingsTab(c, 'general'), wait: 700 },

  // ---------- 其它页面与其中的下拉/对话框 ----------
  { name: 'page-keys', view: 'keys', open: () => {}, wait: 900 },
  { name: 'dropdown-keys-import', view: 'keys', open: (c) => c.hover('.ssh-key-panel .header-actions .el-dropdown'), wait: 900 },
  { name: 'dialog-keys-generate', view: 'keys', open: (c) => c.click('.ssh-key-panel .header-actions button', '生成密钥'), wait: 800 },
  { name: 'page-templates', view: 'templates', open: () => {}, wait: 900 },
  { name: 'page-tasks', view: 'tasks', open: () => {}, wait: 900 },
  { name: 'dialog-task-create', view: 'tasks', open: (c) => c.click('.task-scheduler-panel .header-actions button', '创建任务'), wait: 800 },
  { name: 'page-workflows', view: 'workflows', open: () => {}, wait: 900 },
  { name: 'dialog-snippet-add', view: 'snippets', open: (c) => c.click('.snippet-panel .sidebar-header button'), wait: 800 },
  { name: 'tooltip-snippet-add', view: 'snippets', open: (c) => c.hover('.snippet-panel .sidebar-header button'), wait: 700 },

  // ---------- 终端区域（模拟连接）----------
  { name: 'terminal-connected', terminal: true, open: (c) => activateTerminal(c), wait: 900 },
  { name: 'terminal-connecting', terminal: true, open: (c) => activateTerminal(c, 'shot-term-connecting'), wait: 900 },
  { name: 'terminal-reconnecting', terminal: true, open: (c) => activateTerminal(c, 'shot-term-reconnecting'), wait: 900 },
  {
    name: 'terminal-tab-hover',
    terminal: true,
    open: async (c) => {
      await activateTerminal(c)
      await c.force('.premium-tabs .el-tabs__item:not(.is-active)', null, 0, ['hover'])
    },
    wait: 600
  },
  {
    name: 'terminal-toolbar-tooltip',
    terminal: true,
    open: async (c) => {
      await activateTerminal(c)
      await c.hover(TOOL_BUTTON, '监控')
    },
    wait: 700
  },
  ...[
    ['terminal-toolbar-settings', '工具栏设置'],
    ['terminal-theme-menu', '主题'],
    ['terminal-background-popover', '终端背景'],
    ['terminal-search', '搜索']
  ].map(([name, label]) => ({
    name,
    terminal: true,
    open: async (c) => {
      await activateTerminal(c)
      await c.domClick(TOOL_BUTTON, label)
    },
    close: name === 'terminal-search' ? (c) => c.domClick(TOOL_BUTTON, '搜索') : undefined,
    wait: 900
  })),
  {
    name: 'terminal-font-menu',
    terminal: true,
    open: async (c) => {
      await activateTerminal(c)
      await c.domClick('.terminal-tab .font-btn')
    },
    wait: 900
  },
  ...PANELS.map(([name, label]) => ({
    name: `panel-${name}`,
    terminal: true,
    open: async (c) => {
      await activateTerminal(c)
      await c.domClick(TOOL_BUTTON, label)
      await c.sleep(300)
      // 面板打开后会异步检测（模拟连接下最终显示错误）；等加载遮罩消失，避免截到加载中
      await c.waitGone('#app-tool-dock-host .el-loading-mask, #app-tool-dock-host .is-loading')
    },
    close: (c) => c.domClick(`${TOOL_BUTTON}[aria-pressed="true"]`),
    wait: 1200
  })),
  {
    name: 'terminal-split',
    terminal: true,
    // 分屏会重新挂载各终端；"连接中"标签重新挂载后会等待已有连接约 10 秒再转为错误状态，结果随时间变化，
    // 所以分屏前先关掉它（分屏是最后一个场景），只保留已连接和重连中的两个标签
    open: async (c) => {
      await c.ev(`(async () => {
        const store = __shot.store()
        if (store.tabs.some((tab) => tab.id === 'shot-term-connecting')) await store.removeTab('shot-term-connecting')
        return true
      })()`)
      await activateTerminal(c)
      await c.domClick(HEADER_BUTTONS, null, 0)
    },
    close: (c) => c.domClick('.split-toolbar button', '退出分屏'),
    wait: 1500
  }
]

/** 创建模拟终端标签（只在会话页，所有终端场景共用） */
async function prepareTerminal(c) {
  await c.ev(`(() => {
    const store = __shot.store()
    store.activeView = 'sessions'
    if (store.terminalOptions) store.terminalOptions.cursorBlink = false
    return true
  })()`)
  // xterm 创建时按当时已加载的字体测量字符宽度；先加载终端字体，否则结果取决于之前的场景是否用过该字体
  await c.ev(`(() => {
    const options = __shot.store().terminalOptions || {}
    const font = \`\${options.fontSize || 14}px \${options.fontFamily || 'monospace'}\`
    return Promise.all([document.fonts.load(font), document.fonts.load('bold ' + font)]).then(() => true)
  })()`)
  for (const tab of TERMINAL_TABS) {
    await c.ev(store(`addTab({ id: '${tab.id}', name: '${tab.name}', isSplit: false, session: ${fakeSession(tab.id, tab.name, tab.host)} })`))
    await c.sleep(300)
  }
  await c.ev(store(`activeTab = 'shot-term-main'`))
  await c.waitFor('.terminal-tab .xterm', 15000)
  await c.sleep(2500)
}

async function cleanupTerminal(c) {
  for (const tab of TERMINAL_TABS) await c.ev(`${store(`removeTab('${tab.id}')`)}.then(() => true)`)
}

module.exports = { SCENES, prepareTerminal, cleanupTerminal }
