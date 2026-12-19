<template>
  <section class="library" translate="no" :class="{ zen }">
    <header class="line">
      <h1>{{ zen ? 'MShell' : t('navigation.sessions') }}</h1>
      <button @click="store.showQuickConnect = true">
        <el-icon><Lightning /></el-icon>{{ t('session.quickConnect') }}
      </button>
      <button class="primary" @click="store.openSessionForm()">
        <el-icon><Plus /></el-icon>{{ t('workspace.new') }}
      </button>
    </header>
    <div class="line">
      <label class="search"
        ><code v-if="zen" aria-hidden="true">&gt;</code><el-icon v-else><Search /></el-icon>
        <input
          type="search"
          @keydown="selectResult"
          v-model="query"
          :placeholder="t('workspace.search')"
          :aria-label="t('workspace.search')"
        />
      </label>
      <button v-if="!zen" :aria-pressed="!list" :title="t('workspace.cards')" @click="list = false">
        <el-icon><Grid /></el-icon>
      </button>
      <button v-if="!zen" :aria-pressed="list" :title="t('workspace.list')" @click="list = true">
        <el-icon><List /></el-icon>
      </button>
    </div>
    <div class="line section-title" v-if="!zen">
      <h2>
        {{ t('workspace.groups') }} <small>{{ groups.length }}</small>
      </h2>
      <button @click="emit('createGroup')">
        <el-icon><FolderAdd /></el-icon>{{ t('session.newGroup') }}
      </button>
    </div>
    <div class="folders" v-if="!zen && groups.length">
      <button
        v-for="group in groups"
        :key="group.id"
        :title="group.name"
        :aria-pressed="groupId === group.id"
        @click="selectGroup(group.id)"
        @contextmenu.prevent="emit('groupMenu', group, $event)"
      >
        <svg viewBox="0 0 48 40" aria-hidden="true">
          <path
            d="M2 10Q2 4 7 4H18L24 9H41Q46 9 46 14V32Q46 38 40 38H7Q2 38 2 32Z"
            fill="currentColor"
            opacity=".68"
          />
          <rect x="6" y="13" width="36" height="15" rx="2" fill="white" opacity=".85" />
          <path
            d="M2 21Q2 17 6 17H43Q48 17 47 22L45 34Q44 38 40 38H7Q3 38 3 34Z"
            fill="currentColor"
          />
        </svg>
        <span class="ellipsis"
          ><strong class="ellipsis">{{ group.isPinned ? '↑ ' : '' }}{{ group.name }}</strong>
          <small>{{ t('workspace.sessions', { count: group.sessions.length }) }}</small></span
        >
        <el-icon><ArrowRight /></el-icon>
      </button>
    </div>
    <div class="line filters">
      <select
        v-if="zen"
        v-model="groupId"
        :aria-label="t('workspace.groups')"
        @contextmenu.prevent="selected && emit('groupMenu', selected, $event)"
      >
        <option value="">{{ t('workspace.groups') }}</option>
        <option v-for="group in groups" :key="group.id" :value="group.id">{{ group.name }}</option>
      </select>
      <button
        v-if="zen && selected"
        :title="t('workspace.extra')"
        @click="emit('groupMenu', selected, $event)"
      >
        <el-icon><MoreFilled /></el-icon>
      </button>
      <button v-if="zen" :title="t('session.newGroup')" @click="emit('createGroup')">
        <el-icon><FolderAdd /></el-icon>
      </button>
      <button
        v-for="name in filters"
        :key="name"
        :aria-pressed="filter === name"
        @click="filter = name"
      >
        {{ t(`workspace.${name}`) }} <small v-if="filter === name">{{ visible.length }}</small>
      </button>
      <button v-if="selected && !zen" @click="groupId = ''" :title="t('workspace.reset')">
        <span class="ellipsis">{{ selected.name }}</span> ×
      </button>
      <button class="sort" @click="sort = (sort + 1) % 3">
        <el-icon><Sort /></el-icon>{{ t(`workspace.${orders[sort]}`) }}
      </button>
    </div>
    <div v-if="zen" class="key-help">
      ↑ ↓ {{ t('workspace.select') }}&emsp;↵ {{ t('session.connect') }}&emsp;Ctrl+Alt+K
      {{ t('workspace.palette') }}
    </div>
    <div class="hosts" ref="records" :class="{ list: zen || list }">
      <article
        v-for="(host, index) in visible"
        :class="{ highlight: zen && index === cursor }"
        :key="host.id"
        @contextmenu.prevent="emit('menu', host, $event)"
      >
        <button
          class="host"
          @click="emit('connect', host)"
          :title="`${host.name} · ${host.host}:${host.port}`"
        >
          <span class="machine"
            ><el-icon :size="21"><component :is="icons[host.type || 'ssh']" /></el-icon
          ></span>
          <span class="identity ellipsis"
            ><strong class="ellipsis">{{ host.name || host.host }}</strong>
            <code class="ellipsis">{{ host.host }}:{{ host.port }}</code></span
          >
          <span class="tags"
            ><small>{{ (host.type || 'ssh').toUpperCase() }}</small>
            <small class="ellipsis" v-if="host.region || host.provider">{{
              host.region || host.provider
            }}</small>
            <span :class="['state', states.get(host.id)]">{{
              t(statusKeys[states.get(host.id) || 'idle'])
            }}</span>
          </span>
        </button>
        <button
          class="favorite"
          :aria-pressed="favorites.has(host.id)"
          :title="t(favorites.has(host.id) ? 'workspace.unfavorite' : 'workspace.favorite')"
          @click="toggleFavorite(host.id)"
        >
          <el-icon><StarFilled v-if="favorites.has(host.id)" /><Star v-else /></el-icon>
        </button>
        <button class="more" :title="t('workspace.extra')" @click="emit('menu', host, $event)">
          <el-icon><MoreFilled /></el-icon>
        </button>
      </article>
    </div>
    <div v-if="!visible.length && !store.isLoadingSessions" class="empty">
      <p>{{ t(store.sessions.length ? 'workspace.noResults' : 'workspace.empty') }}</p>
      <button v-if="store.sessions.length" @click="reset">{{ t('workspace.reset') }}</button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  ArrowRight,
  Connection,
  Cpu,
  FolderAdd,
  Grid,
  Lightning,
  List,
  Monitor,
  MoreFilled,
  Plus,
  Search,
  Sort,
  Star,
  StarFilled,
  VideoCamera
} from '@element-plus/icons-vue'
import { currentAppearance } from '@/utils/app-appearance'
import { useAppStore } from '@/stores/app'
import type { SessionConfig, SessionGroup } from '@/types/session'
import { sortSessions } from '@/utils/session-order'
import { sortSessionGroups } from '@/utils/session-groups'
import { statusKeys, hostStates, matchesHost } from './workspace'

const emit = defineEmits<{
  connect: [host: SessionConfig]
  menu: [host: SessionConfig, event: MouseEvent]
  groupMenu: [group: SessionGroup, event: MouseEvent]
  createGroup: []
}>()
const { t } = useI18n()
const store = useAppStore()
const zen = computed(() => currentAppearance.value === 'zen')
const records = ref<HTMLElement>()
const cursor = ref(0)
function selectResult(event: KeyboardEvent) {
  if (event.isComposing || !visible.value.length) return
  if (event.key === 'Enter' && !event.repeat && (zen.value || visible.value.length === 1))
    emit('connect', visible.value[cursor.value])
  if (zen.value && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
    event.preventDefault()
    cursor.value =
      (cursor.value + visible.value.length + (event.key === 'ArrowDown' ? 1 : -1)) %
      visible.value.length
    nextTick(() => records.value?.children[cursor.value]?.scrollIntoView({ block: 'nearest' }))
  }
}
const icons = { ssh: Connection, rdp: Monitor, vnc: VideoCamera, ipmi: Cpu }
const groups = computed(() => sortSessionGroups(store.groups))
const filters = ['all', 'favorites', 'recent'] as const
const orders = ['defaultSort', 'byName', 'byStatus']
const filter = ref<(typeof filters)[number]>('all')
const groupId = ref('')
const selected = computed(() => groups.value.find((g) => g.id === groupId.value))
watch(groups, () => {
  if (!selected.value) groupId.value = ''
})
const query = ref('')
const sort = ref(0)
const list = ref(localStorage.getItem('mshell.hostView') === 'list')
watch(list, (enabled) => localStorage.setItem('mshell.hostView', enabled ? 'list' : 'grid'))
const favoriteKey = 'mshell.favoriteHosts'
function readFavorites(): Set<string> {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(favoriteKey) || '[]')
    if (Array.isArray(ids)) return new Set(ids.filter((id) => typeof id === 'string'))
  } catch {
    /* Ignore malformed local preferences. */
  }
  return new Set()
}
const favorites = ref(readFavorites())
function toggleFavorite(id: string) {
  if (favorites.value.has(id)) favorites.value.delete(id)
  else favorites.value.add(id)
  localStorage.setItem(favoriteKey, JSON.stringify([...favorites.value]))
}
function selectGroup(id: string) {
  groupId.value = groupId.value === id ? '' : id
}
function reset() {
  groupId.value = ''
  filter.value = 'all'
  query.value = ''
}
const states = computed(() => hostStates(store.tabs))
const groupNames = computed(
  () => new Map(groups.value.flatMap((g) => g.sessions.map((id) => [id, g.name] as const)))
)
const ordered = computed(() => sortSessions(store.sessions))
const visible = computed(() => {
  const members = selected.value && new Set(selected.value.sessions)
  const search = query.value.trim().toLowerCase()

  const rows = ordered.value.filter((host) => {
    if (members && !members.has(host.id)) return false
    if (filter.value === 'favorites' && !favorites.value.has(host.id)) return false
    if (filter.value === 'recent' && !host.lastConnected) return false
    return matchesHost(host, search, groupNames.value.get(host.id))
  })
  if (filter.value === 'recent')
    rows.sort((a, b) => +new Date(b.lastConnected!) - +new Date(a.lastConnected!))
  if (sort.value === 1) rows.sort((a, b) => a.name.localeCompare(b.name))
  if (sort.value === 2)
    rows.sort(
      (a, b) =>
        Number(states.value.get(b.id) === 'connected') -
        Number(states.value.get(a.id) === 'connected')
    )
  return rows
})
watch([query, filter, groupId, sort, zen], () => (cursor.value = 0))
watch(visible, (rows) => {
  if (cursor.value >= rows.length) cursor.value = Math.max(0, rows.length - 1)
})
</script>

<style scoped>
.library {
  flex: 1;
  overflow: auto;
  container-type: inline-size;
  padding: clamp(18px, 3vw, 48px);
  color: var(--text-primary);
  font-size: 13px;
}
.line,
.search,
.tags,
button,
.state {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.line {
  margin-bottom: 18px;
  flex-wrap: wrap;
}
h1,
h2 {
  margin: 0 auto 0 0;
  font-size: 24px;
  font-weight: 600;
}
h2 {
  font-size: 15px;
}
small,
code {
  font-size: 12px;
  color: var(--text-secondary);
  font-weight: 400;
}
code {
  font-family: var(--font-mono);
}
button,
.search,
article {
  color: var(--text-primary);
  background: var(--surface-raised);
  border: 1px solid var(--line-default);
  border-radius: var(--radius-md);
}
button {
  font: inherit;
  min-height: 35px;
  padding: 0 12px;
  cursor: pointer;
  justify-content: center;
  white-space: nowrap;
}
button:hover,
article:hover {
  background: var(--bg-hover);
  border-color: var(--line-strong);
}
button[aria-pressed='true'] {
  color: var(--primary-color);
  border-color: var(--primary-color);
  background: rgba(var(--primary-color-rgb), 0.09);
}
button.primary {
  background: var(--primary-color);
  color: var(--on-primary);
  font-weight: 600;
}
button.primary:hover {
  background: var(--primary-hover);
}
.search {
  flex: 1;
  padding: 0 14px;
  height: 39px;
  color: var(--text-secondary);
  background: var(--surface-panel);
}
input {
  background: none;
  font: inherit;
  border: 0;
  outline: 0;
  color: var(--text-primary);
  width: 100%;
}
input::placeholder {
  color: var(--text-tertiary);
}
.search:focus-within,
button:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 1px;
}
.folders,
.hosts {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 210px), 1fr));
  gap: 14px;
}
.folders button {
  border-radius: var(--radius-lg);
  padding: 16px;
  justify-content: start;
  gap: 12px;
  text-align: left;
}
.folders button > svg {
  width: 40px;
  flex: none;
  color: #39c69f;
}
.folders button:nth-child(4n + 2) > svg {
  color: #719ff2;
}
.folders button:nth-child(4n + 3) > svg {
  color: #eba74f;
}
.folders button:nth-child(4n + 4) > svg {
  color: #ad8ce9;
}
.folders .el-icon {
  margin-left: auto;
  color: var(--text-tertiary);
}
.ellipsis {
  display: block;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
strong {
  font-size: 14px;
  font-weight: 600;
  margin-bottom: 4px;
}
.section-title,
.filters {
  margin: 20px 0 12px;
}
.section-title button,
.filters button {
  background: transparent;
  border-color: transparent;
  color: var(--text-secondary);
  padding-inline: 8px;
}
.filters button[aria-pressed='true'] {
  background: rgba(var(--primary-color-rgb), 0.09);
  color: var(--primary-color);
}
.section-title button:hover,
.filters button:hover {
  color: var(--text-primary);
  background: var(--bg-hover);
}
.filters .sort {
  margin-left: auto;
}
.hosts {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 288px), 1fr));
}
article {
  position: relative;
  border-radius: var(--radius-lg);
  display: flex;
  align-items: start;
  content-visibility: auto;
  contain-intrinsic-size: auto 116px;
}
.host {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 20px 12px;
  width: 100%;
  text-align: left;
  padding: 18px;
  border: 0;
  background: transparent;
  align-items: center;
  border-radius: inherit;
}
.identity {
  padding-right: 51px;
}
.machine {
  display: grid;
  place-items: center;
  background: rgba(var(--primary-color-rgb), 0.11);
  width: 40px;
  height: 40px;
  color: var(--primary-color);
  border-radius: var(--radius-lg);
}
.tags {
  grid-column: 1/-1;
}
.tags small {
  padding: 2px 6px;
  background: var(--surface-panel);
  border-radius: 4px;
  font-size: 11px;
}
.state {
  margin-left: auto;
  color: var(--text-secondary);
  font-size: 12px;
  flex: none;
}
.state:before {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  border: 1px solid currentColor;
}
.connected {
  color: var(--primary-color);
}
.connected:before {
  background: currentColor;
}
.error {
  color: var(--danger-color);
}
.favorite,
.more {
  position: absolute;
  top: 15px;
  right: 38px;
  padding: 0;
  width: 28px;
  min-height: 28px;
  background: none;
  border-color: transparent;
  color: var(--text-tertiary);
  font-size: 17px;
}
.more {
  right: 9px;
  font-size: 14px;
}
.favorite[aria-pressed='true'] {
  background: transparent;
  border-color: transparent;
  color: var(--warning-color);
}
.list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.list article {
  contain-intrinsic-size: auto 66px;
}
.list .host {
  grid-template-columns: auto minmax(0, 1fr) 38%;
  padding: 12px 80px 12px 12px;
}
.list .tags {
  grid-column: auto;
}
.list .identity {
  padding-right: 0;
}
.list .favorite,
.list .more {
  top: 18px;
}
.empty {
  padding: 40px;
  text-align: center;
  color: var(--text-secondary);
}
.empty button {
  margin: 15px auto;
}
@container (max-width:640px) {
  .list .tags small {
    display: none;
  }
  .list .host {
    grid-template-columns: auto minmax(0, 1fr) auto;
  }
  .host {
    padding: 13px;
  }
  .folders,
  .hosts {
    gap: 10px;
  }
}
.zen {
  width: min(100%, 970px);
  margin-inline: auto;
}
.zen h1 {
  font: 600 19px var(--font-mono);
}
.zen h1::before {
  content: '>_ ';
  color: var(--text-tertiary);
}
.zen select {
  max-width: 150px;
  padding: 6px;
  background: var(--surface-panel);
  border: 1px solid var(--line-default);
  border-radius: var(--radius-sm);
  color: inherit;
}
.zen .list {
  gap: 0;
}
.zen .list article {
  background: transparent;
  border-width: 0 0 1px;
  border-radius: 0;
  contain-intrinsic-size: auto 50px;
}
.zen .list .machine {
  display: none;
}
.zen .list .host {
  grid-template-columns: minmax(0, 1fr) 35%;
  padding-block: 11px;
  font-family: var(--font-mono);
}
.zen .identity {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
  align-items: center;
}
.zen strong {
  font-weight: 500;
  margin: 0;
}
.zen .list .more,
.zen .list .favorite {
  top: 8px;
}
.zen .search {
  border: 0;
  border-radius: 0;
  border-bottom: 1px solid var(--line-strong);
  background: transparent;
  padding: 0 4px;
  font: 14px var(--font-mono);
}
.zen .search code {
  font-size: 20px;
  color: var(--primary-color);
}
.zen .search:focus-within {
  outline: none;
  border-bottom-color: var(--primary-color);
}
.zen .key-help {
  color: var(--text-tertiary);
  font: 12px var(--font-mono);
  padding: 4px 0 15px;
}
.zen .list .highlight {
  box-shadow: inset 2px 0 var(--primary-color);
  background: var(--bg-hover);
}
</style>
