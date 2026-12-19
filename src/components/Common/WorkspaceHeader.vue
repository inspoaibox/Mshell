<template>
  <header class="workspace-header" translate="no">
    <button v-if="currentAppearance === 'aurora'" class="aurora-switch" :title="t('workspace.switcher')" @click="open('drawer')"><ShellIcon name="templates" /></button>
    <button v-if="zen" :title="t('workspace.switcher')" @click="open('drawer')">
      <el-icon><Fold /></el-icon>
    </button>
    <button
      v-if="!zen || store.activeView !== 'sessions'"
      :class="{ selected: store.activeView === 'hosts' }"
      @click="emit('navigate', 'hosts')"
    >
      <ShellIcon name="sessions" />{{ t('workspace.hosts') }}
    </button>
    <div class="strip" ref="strip" @wheel="scrollTabs">
      <DraggableTab
        v-for="(tab, index) in store.tabs"
        :key="tab.id"
        :index="index"
        :tab-id="tab.id"
        :tab-data="tab"
        :is-active="isActive(tab)"
        @click="emit('tab', tab.id)"
        @reorder="(from, to) => emit('reorder', from, to)"
      >
        <div class="tab" :class="{ selected: isActive(tab) }">
          <button :title="tab.name" @click.stop="emit('tab', tab.id)">
            <i :class="tab.status" :title="t(statusKeys[tab.status || 'open'])"></i
            ><span>{{ tab.name }}</span>
          </button>
          <button
            class="close"
            :title="t('common.close') + ' ' + tab.name"
            @click.stop="emit('close', tab.id)"
          >
            <el-icon><Close /></el-icon>
          </button>
        </div>
      </DraggableTab>
    </div>
    <button :title="t('session.quickConnect')" @click="store.showQuickConnect = true">
      <ShellIcon name="new" />
    </button>
    <div class="drag-area"></div>
    <button :title="t('workspace.palette') + ' · Ctrl+Alt+K'" @click="open('palette')">
      <ShellIcon name="search" /><kbd>Ctrl Alt K</kbd>
    </button>
    <button
      v-if="zen && store.activeView === 'sessions' && canTools"
      :aria-pressed="toolbar"
      :title="t('workspace.tools')"
      @click="emit('toolbar')"
    >
      <el-icon><Operation /></el-icon>
    </button>
    <button
      v-if="zen && store.activeView === 'sessions' && store.tabs.length"
      :title="t('workspace.focus')"
      @click="emit('focus')"
    >
      <el-icon><FullScreen /></el-icon>
    </button>
    <button v-if="!zen" :title="t('workspace.split')" @click="emit('split')">
      <ShellIcon name="split" />
    </button>
    <button v-if="!zen" :title="t('preferences.ai')" @click="store.showAIChat = !store.showAIChat">
      <ShellIcon name="ai" />
    </button>
    <button :title="t('settings.title')" @click="emit('navigate', 'settings')">
      <ShellIcon name="settings" />
    </button>
    <component
      :is="drawer ? ElDrawer : ElDialog"
      v-if="mode"
      :model-value="true"
      append-to-body
      :title="t(drawer ? 'workspace.switcher' : 'workspace.palette')"
      direction="ltr"
      size="340px"
      width="540px"
      :show-close="true"
      @open-auto-focus="input?.focus()"
      @close="mode = null"
      @opened="input?.focus()"
    >
      <div class="palette-body" translate="no" :class="{ drawer }">
        <input
          ref="input"
          type="text"
          v-model="query"
          :placeholder="t('workspace.find')"
          :aria-label="t('workspace.find')"
          @keydown="keySelect"
          autocomplete="off"
        />
        <div class="choices" ref="choices">
          <template v-for="(entry, index) in matches" :key="entry.id">
            <h4 v-if="entry.section !== matches[index - 1]?.section">{{ t(entry.section) }}</h4>
            <button
              :class="{ highlight: index === cursor }"
              @click="choose(entry)"
              @focus="cursor = index"
            >
              <el-icon><component :is="entry.icon" /></el-icon>
              <span>{{ entry.name }}</span
              ><small>{{ entry.detail }}</small>
            </button>
          </template>
          <p v-if="!matches.length">{{ t('workspace.noResults') }}</p>
        </div>
        <footer>
          <span>↑ ↓ {{ t('workspace.select') }}</span>
          <span>↵ {{ t('workspace.open') }}</span>
          <span>Esc {{ t('common.close') }}</span>
        </footer>
      </div>
    </component>
  </header>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch, type Component } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElDialog, ElDrawer } from 'element-plus'
import {
  ChatDotRound,
  Close,
  Connection,
  FullScreen,
  Grid,
  Lightning,
  Fold,
  Operation,
  Plus,
  Setting,
  Switch,
  Upload
} from '@element-plus/icons-vue'
import { useAppStore, type ActiveView, type Tab } from '@/stores/app'
import type { SessionConfig } from '@/types/session'
import { TOOLBAR_TOOLS, TOOLBAR_TOOL_IDS, type ToolbarToolId } from '@/utils/terminal-toolbar'
import { matchesHost, statusKeys } from '../Session/workspace'
import { currentAppearance } from '@/utils/app-appearance'
import ShellIcon from './ShellIcon.vue'
import DraggableTab from '../Terminal/DraggableTab.vue'

const props = defineProps<{ zen: boolean; toolbar: boolean; canTools: boolean }>()
const emit = defineEmits<{
  navigate: [view: ActiveView]
  tab: [id: string]
  close: [id: string]
  reorder: [from: number, to: number]
  focus: []
  split: []
  toolbar: []
  import: []
  connect: [session: SessionConfig]
  tool: [id: ToolbarToolId]
}>()
const store = useAppStore()
const { t } = useI18n()
const mode = ref<'palette' | 'drawer' | null>(null)
const drawer = computed(() => mode.value === 'drawer')
const query = ref('')
const cursor = ref(0)
const strip = ref<HTMLElement>()
const input = ref<HTMLInputElement>()
const choices = ref<HTMLElement>()
const isActive = (tab: Tab) => store.activeView === 'sessions' && store.activeTab === tab.id
watch(
  () => [store.activeTab, store.activeView, store.tabs.length],
  () => {
    strip.value?.querySelector('.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  },
  { flush: 'post' }
)
function scrollTabs(event: WheelEvent) {
  if (strip.value && event.deltaY) {
    strip.value.scrollLeft += event.deltaY
    event.preventDefault()
  }
}
function open(value: 'palette' | 'drawer' = 'palette') {
  query.value = ''
  cursor.value = 0
  mode.value = value
}
defineExpose({ open })
const views: ActiveView[] = [
  'hosts',
  'templates',
  'sftp',
  'port-forward',
  'snippets',
  'lazy-scripts',
  'statistics',
  'tasks',
  'workflows',
  'keys',
  'logs',
  'settings'
]
interface Entry {
  id: string
  name: string
  detail?: string
  section: string
  icon: Component
  run: () => void
}
const matches = computed(() => {
  if (!mode.value) return []
  const search = query.value.trim().toLowerCase()
  const rows: Entry[] = []
  const add = (entry: Entry) => {
    if (!search || `${entry.name} ${entry.detail || ''} ${entry.id}`.toLowerCase().includes(search))
      rows.push(entry)
  }
  for (const tab of store.tabs)
    add({
      id: 'tab:' + tab.id,
      section: 'workspace.tabs',
      icon: Switch,
      name: tab.name,
      detail: tab.session.host,
      run: () => emit('tab', tab.id)
    })
  const actions: Entry[] = []
  function action(id: string, label: string, icon: Component, run: () => void, detail?: string) {
    actions.push({ id, name: t(label), icon, run, detail, section: 'workspace.actions' })
  }
  action('quick', 'session.quickConnect', Lightning, () => (store.showQuickConnect = true))
  action('new', 'workspace.new', Plus, () => store.openSessionForm())
  action('import', 'workspace.import', Upload, () => emit('import'))
  action('split', 'workspace.split', Grid, () => emit('split'))
  action('assistant', 'preferences.ai', ChatDotRound, () => (store.showAIChat = !store.showAIChat))
  if (props.zen && store.tabs.length)
    action('focus', 'workspace.focus', FullScreen, () => emit('focus'))
  if (props.canTools) {
    if (props.zen) action('toolbar', 'workspace.tools', Operation, () => emit('toolbar'))
    for (const id of TOOLBAR_TOOL_IDS) {
      if (id === 'font' || id === 'theme' || id === 'background') continue
      action(
        'tool:' + id,
        TOOLBAR_TOOLS[id].labelKey,
        Operation,
        () => emit('tool', id),
        t('settings.terminal')
      )
    }
  }
  for (const view of views)
    action(
      view,
      view === 'hosts' ? 'workspace.hosts' : `navigation.${view}`,
      view === 'settings' ? Setting : Grid,
      () => emit('navigate', view)
    )
  const groups = new Map(store.groups.flatMap((g) => g.sessions.map((id) => [id, g.name] as const)))
  const hosts = store.sessions
    .filter((h) => matchesHost(h, search, groups.get(h.id)))
    .sort((a, b) => +new Date(b.lastConnected || 0) - +new Date(a.lastConnected || 0))
  const hostRow = (host: SessionConfig) =>
    rows.push({
      id: 'host:' + host.id,
      name: host.name || host.host,
      section: 'workspace.hosts',
      icon: Connection,
      detail: host.host,
      run: () => emit('connect', host)
    })
  if (drawer.value || search) hosts.forEach(hostRow)
  else hosts.slice(0, 4).forEach(hostRow)
  actions.forEach(add)
  return rows
})
// 只在搜索词或面板类型变化时回到第一项；标签连接状态、会话统计更新时保持当前选中
watch([query, mode], () => {
  cursor.value = 0
  if (choices.value) choices.value.scrollTop = 0
})
watch(matches, (rows) => {
  if (cursor.value >= rows.length) cursor.value = Math.max(0, rows.length - 1)
})
function choose(entry: Entry) {
  mode.value = null
  nextTick(entry.run)
}
function keySelect(event: KeyboardEvent) {
  if (event.isComposing || !matches.value.length) return
  if (event.key === 'Enter') {
    event.preventDefault()
    choose(matches.value[cursor.value])
    return
  }
  if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return
  event.preventDefault()
  cursor.value =
    (cursor.value + (event.key === 'ArrowDown' ? 1 : -1) + matches.value.length) %
    matches.value.length
  nextTick(() => choices.value?.querySelector('.highlight')?.scrollIntoView({ block: 'nearest' }))
}
</script>

<style scoped>
.workspace-header > button .shell-icon {font-size:18px}
.app-appearance-orbit .workspace-header > button.selected {background:rgba(var(--primary-color-rgb),.12);color:var(--primary-color)}
.app-appearance-zen .workspace-header > button {border-radius:0;font:12px var(--font-mono)}
.app-appearance-zen .workspace-header > button .shell-icon {font-size:16px}
.workspace-header,
.strip,
.tab,
button {
  display: flex;
  align-items: center;
  min-width: 0;
}
.workspace-header {
  flex: none;
  height: var(--shell-header-height);
  gap: 4px;
  padding: 0 12px;
  background: var(--surface-panel);
  border-bottom: 1px solid var(--line-default);
  -webkit-app-region: drag;
}
button {
  flex: none;
  padding: 0 10px;
  height: 32px;
  gap: 7px;
  justify-content: center;
  border: 0;
  border-radius: var(--radius-md);
  background: none;
  color: var(--text-secondary);
  font-size: 13px;
  cursor: pointer;
  -webkit-app-region: no-drag;
}
button:hover,
.selected,
button[aria-pressed='true'] {
  color: var(--text-primary);
  background: var(--bg-tertiary);
}
button:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: -2px;
}
button span,
small {
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
  min-width: 0;
}
.el-icon {
  font-size: 16px;
}
kbd,
footer,
small {
  color: var(--text-tertiary);
  font: 11px var(--font-mono);
}
.drag-area {
  flex: 1;
  min-width: 36px;
}
.strip {
  gap: 5px;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  -webkit-app-region: no-drag;
}
.strip :deep(.draggable-tab) {
  flex: none;
  padding: 0;
}
.tab {
  border-radius: var(--radius-md);
  padding-right: 4px;
}
.tab button {
  max-width: 175px;
}
.tab.selected button {
  color: var(--text-primary);
}
button.close {
  width: 22px;
  height: 22px;
  padding: 0;
}
.close:hover {
  color: var(--danger-color);
  background: var(--danger-soft-bg);
}
.tab i:not(.el-icon) {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--text-tertiary);
  flex: none;
}
.tab i.connected {
  background: var(--success-color);
}
.tab i.connecting,
.tab i.reconnecting {
  background: var(--warning-color);
}
.tab i.error,
.tab i.disconnected {
  background: var(--error-color);
}
.app-appearance-zen .tab {
  border-radius: 0;
  height: 36px;
  font-family: var(--font-mono);
}
.app-appearance-zen .tab.selected {
  box-shadow: inset 0 -2px var(--primary-color);
  background: none;
}
.palette-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-height: 60vh;
}
.palette-body.drawer {
  max-height: 100%;
  height: 100%;
}
input {
  min-height: 39px;
  padding: 0 12px;
  border-radius: var(--radius-md);
  background: var(--surface-sunken);
  color: var(--text-primary);
  border: 1px solid var(--line-default);
  outline-color: var(--focus-ring);
}
.choices {
  flex: 1 1 auto;
  overflow-y: auto;
  min-height: 0;
}
.choices h4 {
  font-size: 12px;
  color: var(--text-tertiary);
  margin: 12px 10px 6px;
}
.choices button {
  width: 100%;
  height: 38px;
  justify-content: start;
}
.choices .highlight {
  background: rgba(var(--primary-color-rgb), 0.14);
  color: var(--primary-color);
}
small {
  margin-left: auto;
  max-width: 44%;
}
footer {
  display: flex;
  gap: 16px;
  font: 12px var(--font-sans);
}
</style>
