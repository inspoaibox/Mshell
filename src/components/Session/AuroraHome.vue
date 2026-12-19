<template>
  <section class="aurora-home" translate="no">
    <div class="hub">
      <header class="sky">
        <svg viewBox="0 0 1100 260" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="aurora-silk" x1="0" x2=".95" y1="0" y2=".2">
              <stop stop-color="#335a92" stop-opacity="0" />
              <stop offset=".48" stop-color="#6788f5" />
              <stop offset=".8" stop-color="#67edda" />
              <stop offset="1" stop-color="#a6f8d3" />
            </linearGradient>
            <linearGradient id="aurora-haze" x1="0" y1="0" x2=".2" y2="1">
              <stop stop-color="#68b4ff" stop-opacity="0" />
              <stop offset="1" stop-color="#59e2cd" stop-opacity=".45" />
            </linearGradient>
            <filter id="aurora-blur"><feGaussianBlur stdDeviation="14" /></filter>
          </defs>
          <path
            d="M340 242 Q440 42 670 108T1130 12V-40H340Z"
            fill="url(#aurora-haze)"
            filter="url(#aurora-blur)"
          />
          <g fill="none" stroke="url(#aurora-silk)">
            <path
              d="M260 220C540 -180 690 370 1130 -10"
              stroke-width="42"
              filter="url(#aurora-blur)"
              opacity=".55"
            />
            <path
              v-for="n in 40"
              :key="n"
              :d="`M260 ${210 + n}C${500 + n * 2} ${-180 + n * 2} ${670 + n * 3} ${360 - n * 5} 1130 ${-5 - n * 3}`"
              :opacity="0.48 - n * 0.011"
            />
          </g>
          <circle
            v-for="n in 52"
            :key="n"
            :cx="380 + ((n * 587) % 720)"
            :cy="(n * n * 37) % 224"
            :r="n % 6 === 0 ? 1.4 : 0.7"
            fill="white"
            opacity=".65"
          />
          <path
            d="M0 245 310 231 417 213 466 216 563 184 620 203 710 177 738 184 830 146 900 174 979 134 1010 141 1100 98V260H0Z"
            fill="#123356"
            opacity=".69"
          />
          <path
            d="M0 260 350 236 501 213 618 237 704 212 751 213 871 187 914 192 1063 150 1100 159V260Z"
            fill="#0f243c"
          />
        </svg>
        <div class="intro">
          <span class="wordmark"><ShellIcon name="brand" /> MShell</span>
          <h1>{{ t('workspace.auroraTitle') }}</h1>
          <div class="actions">
            <button @click="store.showQuickConnect = true">
              <ShellIcon name="quick" />{{ t('session.quickConnect') }}</button
            ><button @click="store.openSessionForm()">
              <ShellIcon name="new" />{{ t('workspace.new') }}
            </button>
          </div>
        </div>
      </header>
      <div class="columns">
        <section class="directory">
          <div class="heading">
            <h2>
              {{ t('workspace.savedHosts') }} <small>{{ visible.length }}</small>
            </h2>
            <label
              ><ShellIcon name="search" /><input
                v-model="query"
                type="search"
                :placeholder="t('workspace.launch')"
                :aria-label="t('workspace.search')"
                @keydown.enter="connectMatch"
            /></label>
          </div>
          <div class="filters">
            <button :aria-pressed="!groupId" @click="groupId = ''">
              {{ t('workspace.groupFilter') }}
            </button>
            <button
              v-for="group in groups"
              :key="group.id"
              :title="group.name"
              :aria-pressed="groupId === group.id"
              @click="groupId = group.id"
              @contextmenu.prevent="emit('groupMenu', group, $event)"
            >
              <span>{{ group.name }}</span>
            </button>
            <button :title="t('session.newGroup')" @click="emit('createGroup')">
              <el-icon><FolderAdd /></el-icon>
            </button>
          </div>
          <article
            v-for="host in visible"
            :key="host.id"
            @contextmenu.prevent="emit('menu', host, $event)"
          >
            <button class="item" @click="emit('connect', host)">
              <span class="symbol"><ShellIcon name="sessions" /></span>
              <span class="name"
                ><strong>{{ host.name || host.host }}</strong
                ><code>{{ host.username }}@{{ host.host }}:{{ host.port }}</code></span
              >
              <small>{{ (host.type || 'ssh').toUpperCase() }}</small>
              <span class="status" :class="states.get(host.id)">{{
                t(statusKeys[states.get(host.id) || 'idle'])
              }}</span>
            </button>
            <button :title="t('workspace.extra')" @click="emit('menu', host, $event)">
              <el-icon><MoreFilled /></el-icon>
            </button>
          </article>
          <p v-if="!visible.length">
            {{ t(store.sessions.length ? 'workspace.noResults' : 'workspace.empty') }}
          </p>
        </section>
        <aside>
          <section v-if="recent.length">
            <h2>{{ t('workspace.recent') }}</h2>
            <button
              class="recent"
              v-for="host in recent"
              :key="host.id"
              @click="emit('connect', host)"
              @contextmenu.prevent="emit('menu', host, $event)"
            >
              <span class="symbol">{{ (host.name || host.host).slice(0, 1).toUpperCase() }}</span>
              <span class="name"
                ><strong>{{ host.name }}</strong
                ><code>{{ host.host }}</code></span
              ><el-icon><TopRight /></el-icon>
            </button>
          </section>
          <section>
            <h2>{{ t('workspace.actions') }}</h2>
            <button
              class="link"
              v-for="view in shortcuts"
              :key="view"
              @click="store.activeView = view"
            >
              <ShellIcon :name="view" />{{ t(`navigation.${view}`)
              }}<el-icon><ArrowRight /></el-icon>
            </button>
          </section>
        </aside>
      </div>
    </div>
  </section>
</template>
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowRight, FolderAdd, MoreFilled, TopRight } from '@element-plus/icons-vue'
import { useAppStore } from '@/stores/app'
import { sortSessionGroups } from '@/utils/session-groups'
import { sortSessions } from '@/utils/session-order'
import type { SessionConfig, SessionGroup } from '@/types/session'
import ShellIcon from '../Common/ShellIcon.vue'
import { statusKeys, hostStates, matchesHost } from './workspace'
const emit = defineEmits<{
  connect: [host: SessionConfig]
  menu: [host: SessionConfig, event: MouseEvent]
  groupMenu: [group: SessionGroup, event: MouseEvent]
  createGroup: []
}>()
const { t } = useI18n(),
  store = useAppStore()
const shortcuts = ['sftp', 'snippets', 'keys'] as const
const states = computed(() => hostStates(store.tabs))
const query = ref(''),
  groupId = ref('')
const groups = computed(() => sortSessionGroups(store.groups))
watch(groups, (gs) => {
  if (!gs.some((g) => g.id === groupId.value)) groupId.value = ''
})
const recent = computed(() =>
  store.sessions
    .filter((h) => h.lastConnected)
    .sort((a, b) => +new Date(b.lastConnected!) - +new Date(a.lastConnected!))
    .slice(0, 4)
)
const groupFor = computed(
  () => new Map(groups.value.flatMap((g) => g.sessions.map((id) => [id, g] as const)))
)
const ordered = computed(() => sortSessions(store.sessions))
const visible = computed(() => {
  const filter = query.value.trim().toLowerCase()
  return ordered.value.filter((h) => {
    const g = groupFor.value.get(h.id)
    return (!groupId.value || g?.id === groupId.value) && matchesHost(h, filter, g?.name)
  })
})
function connectMatch(e: KeyboardEvent) {
  if (!e.isComposing && !e.repeat && visible.value.length === 1) emit('connect', visible.value[0])
}
</script>
<style scoped>
.aurora-home {
  height: 100%;
  overflow: auto;
  container-type: inline-size;
  background: transparent;
  color: var(--text-primary);
  font-size: 13px;
}
.hub {
  max-width: 1440px;
  margin: auto;
  padding: 0 18px 18px;
}
.sky {
  min-height: 200px;
  position: relative;
  isolation: isolate;
  overflow: hidden;
  border-radius: 22px;
  background: linear-gradient(118deg, #10253f, #173b5b 55%, #225f71);
  color: #f4fcff;
}
.sky > svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: -1;
}
.intro {
  padding: 30px clamp(24px, 3vw, 48px);
  background: linear-gradient(90deg, #0a223ceb, transparent 73%);
}
.wordmark,
.actions,
button,
.filters,
.heading,
label,
article,
.symbol,
.status {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.wordmark {
  color: #97f2e3;
  font-size: 15px;
  letter-spacing: 0.02em;
  font-weight: 600;
}
.wordmark .shell-icon {
  font-size: 24px;
}
h1 {
  font-size: 32px;
  margin: 7px 0 24px;
  color: inherit;
  letter-spacing: -0.025em;
}
h2 {
  font-size: 16px;
  font-weight: 600;
  margin: 0;
  white-space: nowrap;
}
button,
input {
  font: inherit;
  color: inherit;
  background: none;
  border: 0;
  min-width: 0;
}
button {
  cursor: pointer;
  border-radius: 10px;
  padding: 8px;
  text-align: left;
}
button:hover {
  background: var(--bg-hover);
}
button:focus-visible,
label:focus-within {
  outline: 2px solid var(--focus-ring);
  outline-offset: 1px;
}
button svg,
label svg {
  font-size: 17px;
}
.actions button {
  font-weight: 600;
  padding: 10px 18px;
  border-radius: 30px;
  border: 1px solid #ffffff50;
  background: #ffffff12;
}
.actions button:first-child {
  background: #a2f0e1;
  color: #0c3443;
  border-color: transparent;
}
.actions button:hover {
  background: white;
  color: #153545;
}
.columns {
  margin-top: 18px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(235px, 26%, 328px);
  gap: 18px;
  align-items: start;
}
.directory,
aside section {
  background: var(--surface-panel);
  border: 1px solid var(--line-subtle);
  border-radius: 20px;
  box-shadow: var(--shadow-sm);
  padding: 22px;
}
.heading {
  justify-content: space-between;
  flex-wrap: wrap;
}
.heading small {
  font-size: 12px;
  color: var(--text-tertiary);
  margin-left: 5px;
}
label {
  width: min(56%, 325px);
  padding: 9px 13px;
  border-radius: 22px;
  background: var(--surface-sunken);
  color: var(--text-secondary);
}
input {
  width: 100%;
  outline: 0;
}
input::placeholder {
  color: var(--text-tertiary);
}
.filters {
  margin: 16px 0;
  gap: 5px;
  overflow-x: auto;
  scrollbar-width: thin;
  padding: 3px;
}
.filters button {
  padding: 6px 12px;
  flex: none;
  max-width: 205px;
  border-radius: 16px;
  color: var(--text-secondary);
  white-space: nowrap;
}
.filters button[aria-pressed='true'] {
  color: var(--primary-color);
  background: rgba(var(--primary-color-rgb), 0.12);
  font-weight: 600;
}
article {
  border-top: 1px solid var(--line-subtle);
  padding: 4px 0;
  content-visibility: auto;
  contain-intrinsic-size: auto 64px;
  gap: 0;
}
.item {
  flex: 1;
  gap: 14px;
}
.symbol {
  flex: none;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 12px;
  color: var(--primary-color);
  background: rgba(var(--primary-color-rgb), 0.1);
  font-weight: 600;
}
.symbol svg {
  font-size: 20px;
}
.name {
  flex: 1;
  min-width: 0;
}
code,
strong,
.filters span {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
code {
  font: 12px var(--font-mono);
  margin-top: 4px;
  color: var(--text-tertiary);
}
.status,
small,
.el-icon {
  color: var(--text-secondary);
  font-size: 12px;
}
.status {
  width: 105px;
  justify-content: end;
  white-space: nowrap;
}
.status::before {
  content: '';
  height: 6px;
  width: 6px;
  border-radius: 50%;
  background: var(--text-tertiary);
}
.connected::before {
  background: var(--success-color);
}
.error::before {
  background: var(--error-color);
}
aside section + section {
  margin-top: 16px;
}
aside h2 {
  margin-bottom: 12px;
}
aside button {
  width: 100%;
  padding: 11px 6px;
}
aside .el-icon {
  margin-left: auto;
}
.recent .symbol {
  border-radius: 50%;
}
.link svg {
  color: var(--primary-color);
}
p {
  padding: 20px 0;
  color: var(--text-secondary);
}
@container (max-width:900px) {
  .columns {
    grid-template-columns: 1fr;
  }
  aside {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  aside section + section {
    margin: 0;
  }
  .hub {
    padding: 0 10px 12px;
  }
  .intro {
    padding: 20px 24px;
  }
  .sky {
    min-height: 0;
  }
  h1 {
    font-size: 26px;
    margin-bottom: 14px;
  }
  .directory {
    padding: 16px;
  }
}
@container (max-width:575px) {
  .item small {
    display: none;
  }
  .status {
    width: auto;
  }
  aside {
    display: block;
  }
  aside section + section {
    margin-top: 12px;
  }
  .actions button {
    padding: 8px 11px;
  }
}
</style>
