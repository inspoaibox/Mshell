<template>
  <section class="start" :class="currentAppearance" translate="no">
    <div class="start-inner">
      <template v-if="currentAppearance === 'modern'">
        <h1>{{ t('home.readyToConnect') }}</h1>
        <p>{{ t('home.selectSessionHint') }}</p>
        <div class="shortcuts">
          <button v-for="action in actions" :key="action.key" @click="action.run">
            <ShellIcon :name="action.icon" />{{ t(action.key) }}
          </button>
        </div>
      </template>
      <template v-else-if="currentAppearance === 'terminal'">
        <div class="prompt">
          <ShellIcon name="brand" /><input
            v-model="search"
            :placeholder="t('workspace.search')"
            :aria-label="t('workspace.search')"
            @keydown="keySelect"
          />
        </div>
      </template>
      <template v-else>
        <div class="window-title">
          <ShellIcon name="brand" />MShell <span> / {{ t('navigation.sessions') }}</span
          ><i />
        </div>
        <div class="retro-actions">
          <button v-for="action in actions" :key="action.key" @click="action.run">
            <ShellIcon :name="action.icon" />{{ t(action.key) }}
          </button>
        </div>
        <div class="retro-path">
          <span>MSHELL:\</span
          ><select v-model="group" :aria-label="t('workspace.groups')">
            <option value="">{{ t('workspace.all') }}</option>
            <option v-for="g in store.groups" :value="g.id" :key="g.id">{{ g.name }}</option>
          </select>
        </div>
      </template>
      <div class="table-title" v-if="currentAppearance !== 'modern' || rows.length">
        <strong>{{
          t(currentAppearance === 'modern' && recent.length ? 'workspace.recent' : 'workspace.all')
        }}</strong>
        <span>{{ t('session.host') }}</span
        ><span>{{ t('session.port') }}</span>
      </div>
      <div class="records" ref="records">
        <button
          v-for="(host, index) in rows"
          :key="host.id"
          class="record"
          :class="{ selected: currentAppearance === 'terminal' && cursor === index }"
          @click="emit('connect', host)"
          @contextmenu.prevent="emit('menu', host, $event)"
        >
          <span><ShellIcon name="sessions" />{{ host.name || host.host }}</span>
          <code>{{ host.host }}</code
          ><code>{{ host.port }}</code>
        </button>
        <p v-if="!rows.length && currentAppearance !== 'modern'">
          {{ t(search ? 'workspace.noResults' : 'workspace.empty') }}
        </p>
      </div>
      <div v-if="currentAppearance === 'terminal'" class="instructions">
        ↑ ↓ {{ t('workspace.select') }}&emsp;↵ {{ t('session.connect') }}&emsp;Esc
        {{ t('workspace.reset') }}
      </div>
      <div v-else-if="currentAppearance === 'minimal'" class="instructions">
        {{ t('workspace.sessions', { count: rows.length }) }}
      </div>
    </div>
  </section>
</template>
<script setup lang="ts">
import { computed, ref, nextTick, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { SessionConfig } from '@/types/session'
import { currentAppearance } from '@/utils/app-appearance'
import { useAppStore } from '@/stores/app'
import ShellIcon from '../Common/ShellIcon.vue'
import { matchesHost } from './workspace'
const emit = defineEmits<{
  connect: [session: SessionConfig]
  menu: [session: SessionConfig, event: MouseEvent]
  import: []
}>()
const store = useAppStore()
const { t } = useI18n()
const search = ref(''),
  group = ref(''),
  cursor = ref(0),
  records = ref<HTMLElement>()
const actions = [
  { icon: 'quick', key: 'session.quickConnect', run: () => (store.showQuickConnect = true) },
  { icon: 'new', key: 'session.newSession', run: () => store.openSessionForm() },
  { icon: 'import', key: 'workspace.import', run: () => emit('import') }
] as const
const recent = computed(() =>
  store.sessions
    .filter((s) => s.lastConnected)
    .sort((a, b) => +new Date(b.lastConnected!) - +new Date(a.lastConnected!))
)
const rows = computed(() => {
  if (currentAppearance.value === 'modern')
    return (recent.value.length ? recent.value : store.sessions).slice(0, 5)
  if (currentAppearance.value === 'minimal') {
    const members = store.groups.find((g) => g.id === group.value)?.sessions
    return store.sessions.filter((s) => !members || members.includes(s.id))
  }
  const names = new Map(store.groups.flatMap((g) => g.sessions.map((id) => [id, g.name] as const)))
  return store.sessions.filter((s) =>
    matchesHost(s, search.value.trim().toLowerCase(), names.get(s.id))
  )
})
// 只在筛选条件变化时回到第一项；会话统计或连接状态更新时保持当前选中
watch([search, group, currentAppearance], () => {
  cursor.value = 0
  if (records.value) records.value.scrollTop = 0
})
watch(rows, (list) => {
  if (cursor.value >= list.length) cursor.value = Math.max(0, list.length - 1)
})
function keySelect(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'Escape') search.value = ''
  if (!rows.value.length) return
  if (e.key === 'Enter' && !e.repeat) emit('connect', rows.value[cursor.value])
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault()
    cursor.value =
      (cursor.value + rows.value.length + (e.key === 'ArrowDown' ? 1 : -1)) % rows.value.length
    nextTick(() => records.value?.children[cursor.value]?.scrollIntoView({ block: 'nearest' }))
  }
}
</script>
<style scoped>
.start {
  height: 100%;
  overflow: auto;
  display: flex;
  padding: clamp(16px, 3vw, 50px);
  color: var(--text-primary);
  container-type: inline-size;
}
.start-inner {
  width: 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
button,
input,
select {
  font: inherit;
  color: inherit;
  background: transparent;
  border: 0;
  min-width: 0;
}
button,
select {
  cursor: pointer;
}
button:hover {
  background: var(--bg-hover);
}
button:focus-visible,
input:focus-visible,
select:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: -2px;
}
.records {
  overflow: auto;
  min-height: 0;
  flex: 1;
  scrollbar-width: thin;
}
.record,
.table-title {
  display: grid;
  align-items: center;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 56px;
  gap: 12px;
  padding: 10px;
  width: 100%;
  text-align: left;
}
.record {
  border-bottom: 1px solid var(--line-subtle);
  font-size: 13px;
  content-visibility: auto;
  contain-intrinsic-size: auto 40px;
}
.record span,
.record code,
.table-title span {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.record svg {
  display: inline;
  vertical-align: middle;
  margin-right: 10px;
  color: var(--primary-color);
  font-size: 17px;
}
.record code,
.table-title,
.instructions,
p {
  color: var(--text-secondary);
  font-size: 12px;
}
.record code {
  font-family: var(--font-mono);
}
.table-title {
  border-bottom: 1px solid var(--line-default);
}
.instructions,
p {
  padding: 12px 8px;
}
.modern .start-inner {
  width: min(100%, 670px);
  margin: auto;
  flex: none;
}
.modern h1 {
  font-size: 26px;
  letter-spacing: -0.7px;
}
.modern p {
  padding: 6px 0 24px;
  font-size: 14px;
}
.shortcuts {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 14px;
  margin-bottom: 28px;
}
.shortcuts button {
  padding: 20px 14px;
  display: grid;
  justify-items: start;
  gap: 15px;
  background: var(--surface-panel);
  border: 1px solid var(--line-default);
  border-radius: 14px;
  text-align: left;
  font-size: 14px;
  font-weight: 600;
}
.shortcuts button:hover {
  border-color: var(--primary-color);
}
.shortcuts svg {
  font-size: 24px;
  color: var(--primary-color);
}

.modern .records {
  flex: none;
}
.modern .record {
  padding-block: 14px;
}
.terminal {
  padding: 10px 16px;
  font: 13px var(--font-mono);
}
.prompt {
  border-bottom: 1px solid var(--primary-color);
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--primary-color);
  font-size: 20px;
}
.prompt input {
  flex: 1;
  padding: 12px;
  font: 13px var(--font-mono);
  color: var(--text-primary);
}
.prompt input::placeholder {
  color: var(--text-secondary);
}
.terminal .record {
  padding: 6px 10px;
  contain-intrinsic-size: auto 32px;
}
.terminal .selected {
  box-shadow: inset 3px 0 var(--primary-color);
  background: rgba(var(--primary-color-rgb), 0.1);
}
.minimal {
  padding: 12px;
  font: 12px var(--font-mono);
  background: var(--minimal-shell-bg);
}
.minimal .start-inner {
  border: 3px double var(--line-strong);
  background: var(--minimal-shell-panel);
}
.window-title,
.retro-actions,
.retro-path,
.retro-actions button {
  display: flex;
  align-items: center;
  gap: 8px;
}
.window-title {
  padding: 7px 10px;
  background: var(--primary-color);
  color: var(--on-primary);
  font-weight: bold;
}
.window-title i {
  flex: 1;
  height: 9px;
  background: repeating-linear-gradient(currentColor 0 1px, transparent 1px 4px);
  opacity: 0.6;
}
.retro-actions {
  padding: 6px;
  flex-wrap: wrap;
  gap: 5px;
}
.retro-actions button,
.retro-path select {
  border: 1px solid var(--line-strong);
  box-shadow: inset 1px 1px var(--line-strong);
  padding: 5px 9px;
  background: var(--minimal-shell-panel-alt);
}
.retro-actions button:active {
  box-shadow: inset 2px 2px var(--line-default);
}
.retro-path {
  padding: 6px 8px;
}
.retro-path select {
  flex: 1;
  color: var(--text-primary);
}
.minimal .table-title,
.minimal .instructions {
  background: var(--minimal-shell-panel-alt);
  border-block: 1px solid var(--line-strong);
  padding: 6px 10px;
}
.minimal .record {
  padding: 6px 10px;
  font-size: 12px;
}
.minimal .record:hover {
  background: var(--primary-color);
  color: var(--on-primary);
}
.minimal .record:hover :is(svg, code) {
  color: inherit;
}
@container (max-width:435px) {
  .shortcuts {
    gap: 6px;
  }
  .shortcuts button {
    padding: 12px 8px;
    font-size: 12px;
  }
  .record,
  .table-title {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 34px;
    gap: 6px;
  }
  .record code {
    font-size: 11px;
  }
}
</style>
