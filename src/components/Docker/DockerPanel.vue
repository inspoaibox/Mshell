<template>
  <div class="docker-panel">
    <div class="docker-header">
      <div>
        <h3>{{ t('docker.title') }}</h3>
        <p>{{ subtitle }}</p>
      </div>
      <div class="header-actions">
        <el-button
          :icon="Refresh"
          :loading="refreshing"
          :disabled="busy || !connected"
          @click="loadOverview"
          >{{ t('docker.refresh') }}</el-button
        >
        <el-button :icon="Close" link @click="$emit('close')" />
      </div>
    </div>

    <div class="refresh-toolbar">
      <label
        >{{ t('docker.autoRefresh') }}
        <select v-model.number="refreshInterval" :aria-label="t('docker.refreshInterval')">
          <option :value="5000">{{ t('docker.seconds', { count: 5 }) }}</option>
          <option :value="10000">{{ t('docker.seconds', { count: 10 }) }}</option>
          <option :value="30000">{{ t('docker.seconds', { count: 30 }) }}</option>
          <option :value="0">{{ t('docker.off') }}</option>
        </select>
      </label>
      <span role="status">{{ refreshStatus }}</span>
    </div>
    <div v-loading="loading || installing || cleaning || actionLoading" class="docker-content">
      <el-alert
        v-if="errorMessage"
        type="error"
        :title="errorMessage"
        show-icon
        :closable="false"
      />

      <template v-if="overview">
        <div class="env-summary">
          <div class="env-status-card" :class="{ 'is-ready': overview.environment.installed }">
            <span class="env-status-dot" />
            <div>
              <span class="label">Docker</span>
              <strong>{{ overview.environment.installed ? t('docker.installed') : t('docker.notInstalled') }}</strong>
            </div>
          </div>
          <div
            class="env-status-card"
            :class="{ 'is-ready': overview.environment.composeInstalled }"
          >
            <span class="env-status-dot" />
            <div>
              <span class="label">Compose</span>
              <strong>{{ overview.environment.composeInstalled ? t('docker.installed') : t('docker.notDetected') }}</strong>
            </div>
          </div>
          <div class="env-detail-card">
            <span class="label">{{ t('docker.serviceStatus') }}</span>
            <strong>{{ overview.environment.serviceStatus || 'unknown' }}</strong>
          </div>
          <div class="env-detail-card">
            <span class="label">{{ t('docker.serverSystem') }}</span>
            <strong :title="osLabel">{{ osLabel }}</strong>
          </div>
        </div>

        <div v-if="overview.environment.dockerVersion" class="version-line">
          {{ overview.environment.dockerVersion }}
          <span v-if="overview.environment.composeVersion">
            / {{ overview.environment.composeVersion }}</span
          >
        </div>

        <el-alert
          v-if="overview.environment.installed && !overview.environment.socketAccessible"
          type="warning"
          :title="accessMessage"
          show-icon
          :closable="false"
        />

        <el-alert
          v-for="warning in overview.warnings"
          :key="warning"
          :title="warning"
          type="warning"
          :closable="false"
        />
        <div
          v-if="!overview.environment.installed || !overview.environment.composeInstalled"
          class="install-box"
        >
          <div>
            <h4>
              {{
                overview.environment.installed
                  ? t('docker.composeNotReady')
                  : t('docker.dockerNotDetected')
              }}
            </h4>
            <p>{{ t('docker.installHint') }}</p>
          </div>
          <el-button
            type="primary"
            :icon="Download"
            :loading="installing"
            :disabled="busy || !connected || stale"
            @click="installDocker"
          >
            {{ overview.environment.installed ? t('docker.completeInstall') : t('docker.oneClickInstall') }}
          </el-button>
        </div>

        <template v-if="overview.environment.installed && overview.environment.socketAccessible">
          <div class="container-toolbar">
            <div class="container-title">
              <strong>{{ t('docker.containers') }}</strong>
              <span>{{ t('docker.count', { count: overview.containers.length }) }}</span>
            </div>
            <div class="container-toolbar-actions">
              <el-button
                size="small"
                type="warning"
                plain
                :icon="Delete"
                :loading="cleaning"
                :disabled="!canOperate"
                @click="cleanupUnused"
              >
                {{ t('docker.cleanupUnused') }}
              </el-button>
              <el-input v-model="keyword" size="small" clearable :placeholder="t('docker.searchPlaceholder')" />
            </div>
          </div>

          <div class="container-stats">
            <button
              type="button"
              class="stat-item is-all"
              :class="{ 'is-active': stateFilter === 'all' }"
              @click="setStateFilter('all')"
            >
              {{ t('docker.all', { count: overview.containers.length }) }}
            </button>
            <button
              type="button"
              class="stat-item is-running"
              :class="{ 'is-active': stateFilter === 'running' }"
              @click="setStateFilter('running')"
            >
              {{ t('docker.running', { count: runningCount }) }}
            </button>
            <button
              type="button"
              class="stat-item is-paused"
              :class="{ 'is-active': stateFilter === 'paused' }"
              @click="setStateFilter('paused')"
            >
              {{ t('docker.paused', { count: pausedCount }) }}
            </button>
            <button
              type="button"
              class="stat-item is-stopped"
              :class="{ 'is-active': stateFilter === 'stopped' }"
              @click="setStateFilter('stopped')"
            >
              {{ t('docker.stopped', { count: stoppedCount }) }}
            </button>
            <button
              type="button"
              class="stat-item"
              :class="{ 'is-active': stateFilter === 'other' }"
              @click="setStateFilter('other')"
            >
              {{ t('docker.restartingOther', { count: otherCount }) }}
            </button>
          </div>

          <el-scrollbar class="container-list">
            <el-empty v-if="containerGroups.length === 0" :description="t('docker.noMatchingContainers')" />
            <div
              v-for="group in containerGroups"
              :key="group.key"
              class="container-group"
              :class="{
                'is-compose': group.type === 'compose',
                'is-expanded': isGroupExpanded(group)
              }"
            >
              <div
                class="group-header"
                :class="{ 'is-clickable': group.type === 'compose' }"
                @click="toggleGroup(group)"
              >
                <button
                  v-if="group.type === 'compose'"
                  class="group-toggle"
                  type="button"
                  :aria-label="isGroupExpanded(group) ? t('docker.collapseProject') : t('docker.expandProject')"
                  @click.stop="toggleGroup(group)"
                >
                  <el-icon>
                    <ArrowDown v-if="isGroupExpanded(group)" />
                    <ArrowRight v-else />
                  </el-icon>
                </button>
                <div class="group-title">
                  <span class="group-kind">
                    {{ group.type === 'compose' ? t('docker.composeProject') : t('docker.standaloneContainer') }}
                  </span>
                  <strong :title="group.name">{{ group.name }}</strong>
                  <span>
                    {{ t('docker.groupSummary', { count: group.containers.length, running: group.runningCount, paused: group.pausedCount, stopped: group.stoppedCount }) }}
                    <template v-if="group.visibleContainers.length !== group.containers.length">
                      {{ t('docker.matchedCount', { count: group.visibleContainers.length }) }}</template
                    >
                  </span>
                </div>
                <div class="group-actions" @click.stop>
                  <el-dropdown
                    v-if="group.type === 'compose'"
                    trigger="click"
                    placement="bottom-end"
                    @command="handleGroupCommand($event, group)"
                  >
                    <el-button
                      class="docker-project-trigger"
                      size="small"
                      :icon="MoreFilled"
                      circle
                      :aria-label="t('docker.projectActions')"
                      :disabled="!canOperate"
                    />
                    <template #dropdown>
                      <el-dropdown-menu>
                        <el-dropdown-item
                          v-if="groupActionCount('start', group) > 0"
                          command="start"
                          :icon="VideoPlay"
                        >
                          {{ t('docker.startProject') }}
                        </el-dropdown-item>
                        <el-dropdown-item
                          v-if="groupActionCount('pause', group) > 0"
                          command="pause"
                          :icon="VideoPause"
                        >
                          {{ t('docker.pauseProject') }}
                        </el-dropdown-item>
                        <el-dropdown-item
                          v-if="groupActionCount('unpause', group) > 0"
                          command="unpause"
                          :icon="VideoPlay"
                        >
                          {{ t('docker.resumeProject') }}
                        </el-dropdown-item>
                        <el-dropdown-item
                          v-if="groupActionCount('restart', group) > 0"
                          command="restart"
                          :icon="Refresh"
                        >
                          {{ t('docker.restartProject') }}
                        </el-dropdown-item>
                        <el-dropdown-item
                          v-if="groupActionCount('stop', group) > 0"
                          command="stop"
                          :icon="SwitchButton"
                        >
                          {{ t('docker.stopProject') }}
                        </el-dropdown-item>
                        <el-dropdown-item command="remove" :icon="Delete" divided>
                          {{ t('docker.removeProjectContainers') }}
                        </el-dropdown-item>
                      </el-dropdown-menu>
                    </template>
                  </el-dropdown>
                </div>
              </div>

              <div v-if="isGroupExpanded(group)" class="group-containers">
                <div
                  v-for="container in group.visibleContainers"
                  :key="container.id"
                  class="container-card"
                >
                  <div class="container-card-main">
                    <div class="container-heading">
                      <div class="name-cell">
                        <span class="container-name" :title="container.name">
                          {{ container.name }}
                        </span>
                        <span class="container-id">
                          {{ shortId(container.id) }}
                          <template v-if="container.composeService">
                            · {{ container.composeService }}
                          </template>
                        </span>
                      </div>
                      <span class="state-pill" :class="stateClass(container.state)">
                        {{ stateLabel(container.state) }}
                      </span>
                    </div>

                    <div class="image-line" :title="container.image">
                      {{ container.image || '-' }}
                    </div>

                    <div class="container-metrics">
                      <div>
                        <span class="label">CPU</span>
                        <strong>{{ container.cpu || '-' }}</strong>
                      </div>
                      <div>
                        <span class="label">{{ t('docker.memory') }}</span>
                        <strong>{{ container.memory || '-' }}</strong>
                      </div>
                      <div>
                        <span class="label">{{ t('docker.ports') }}</span>
                        <strong :title="container.ports">{{ container.ports || '-' }}</strong>
                      </div>
                    </div>
                  </div>

                  <div class="container-card-actions">
                    <el-dropdown
                      trigger="click"
                      placement="bottom-end"
                      @command="handleContainerCommand($event, container)"
                    >
                      <el-button
                        class="docker-action-trigger"
                        size="small"
                        :icon="MoreFilled"
                        circle
                        :aria-label="t('docker.containerActions')"
                        :disabled="!canOperate"
                      />
                      <template #dropdown>
                        <el-dropdown-menu>
                          <el-dropdown-item
                            v-if="isActionTarget('start', container)"
                            command="start"
                            :icon="VideoPlay"
                          >
                            {{ t('docker.start') }}
                          </el-dropdown-item>
                          <el-dropdown-item
                            v-if="container.state === 'running'"
                            command="pause"
                            :icon="VideoPause"
                          >
                            {{ t('docker.pause') }}
                          </el-dropdown-item>
                          <el-dropdown-item
                            v-if="container.state === 'paused'"
                            command="unpause"
                            :icon="VideoPlay"
                          >
                            {{ t('docker.resume') }}
                          </el-dropdown-item>
                          <el-dropdown-item
                            v-if="isActionTarget('restart', container)"
                            command="restart"
                            :icon="Refresh"
                          >
                            {{ t('docker.restart') }}
                          </el-dropdown-item>
                          <el-dropdown-item
                            v-if="isActionTarget('stop', container)"
                            command="stop"
                            :icon="SwitchButton"
                          >
                            {{ t('docker.stop') }}
                          </el-dropdown-item>
                          <el-dropdown-item command="remove" :icon="Delete" divided>
                            {{ t('docker.remove') }}
                          </el-dropdown-item>
                        </el-dropdown-menu>
                      </template>
                    </el-dropdown>
                  </div>
                </div>
              </div>
            </div>
          </el-scrollbar>
        </template>
      </template>

      <el-empty v-else-if="!loading" :description="t('docker.noDockerInfo')" />

      <div v-if="lastOutput" class="output-box">
        <div class="output-title">{{ operationSummary || t('docker.output') }}</div>
        <pre>{{ lastOutput }}</pre>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, h, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useLocale } from '../../composables/useLocale'
import { ElCheckbox, ElMessage, ElMessageBox } from 'element-plus'
import {
  ArrowDown,
  ArrowRight,
  Close,
  Delete,
  Download,
  MoreFilled,
  Refresh,
  SwitchButton,
  VideoPause,
  VideoPlay
} from '@element-plus/icons-vue'
import { isDockerActionTarget as isActionTarget } from '@/types/docker'
import type {
  DockerContainer,
  DockerContainerAction,
  DockerContainerActionOptions,
  DockerOverview,
  DockerOperationResult
} from '@/types/docker'

type DockerStateFilter = 'all' | 'running' | 'paused' | 'stopped' | 'other'
interface DockerContainerGroup {
  key: string
  name: string
  type: 'compose' | 'standalone'
  containers: DockerContainer[]
  visibleContainers: DockerContainer[]
  runningCount: number
  pausedCount: number
  stoppedCount: number
}
const props = withDefaults(defineProps<{ connectionId: string; active?: boolean }>(), {
  active: true
})
defineEmits<{ close: [] }>()
const { t, locale } = useLocale()
const overview = ref<DockerOverview | null>(null)
const refreshing = ref(false)
const installing = ref(false)
const cleaning = ref(false)
const actionLoading = ref(false)
const confirming = ref(false)
const busy = computed(
  () => installing.value || cleaning.value || actionLoading.value || confirming.value
)
const loading = computed(() => refreshing.value && !overview.value)
const connected = ref(true)
const visible = ref(!document.hidden)
const stale = ref(true)
const keyword = ref('')
const errorMessage = ref('')
const lastOutput = ref('')
const operationSummary = ref('')
const lastUpdated = ref('')
const refreshInterval = ref(5000)
const expandedProjectKeys = ref<Set<string>>(new Set())
const stateFilter = ref<DockerStateFilter>('all')
let disposed = false
let generation = 0
let timer: ReturnType<typeof setTimeout> | undefined
let pending: Promise<void> | undefined
let refreshRequested = false
const cleanups: Array<() => void> = []
const canRefresh = computed(() => props.active && visible.value && connected.value && !busy.value)
const canOperate = computed(
  () =>
    props.active &&
    connected.value &&
    !busy.value &&
    !stale.value &&
    !!overview.value?.environment.socketAccessible
)
const refreshStatus = computed(() => {
  if (!connected.value) return t('docker.disconnected')
  if (busy.value) return t('docker.operationInProgress')
  if (!props.active || !visible.value) return t('docker.pageHidden')
  if (refreshing.value) return t('docker.refreshing')
  if (stale.value && overview.value) return t('docker.refreshFailed')
  return lastUpdated.value ? t('docker.updatedAt', { time: lastUpdated.value }) : t('docker.waitingDetection')
})
const accessMessage = computed(() => {
  const env = overview.value?.environment
  if (!env) return ''
  const reason =
    env.accessStatus === 'permission-denied'
      ? t('docker.accessDenied')
      : t('docker.serviceUnavailable')
  return reason + (env.accessError ? '\n' + env.accessError : '')
})
const subtitle = computed(() => {
  if (!overview.value) return t('docker.dockerCheck')
  if (!overview.value.environment.installed) return t('docker.dockerNotInstalled')
  return overview.value.environment.socketAccessible ? t('docker.dockerAvailable') : t('docker.dockerUnavailable')
})
const osLabel = computed(() => {
  const os = overview.value?.environment.os
  return os
    ? os.prettyName || [os.id, os.versionId].filter(Boolean).join(' ') || os.packageManager
    : '-'
})
const isStopped = (container: DockerContainer) => ['exited', 'created'].includes(container.state)
const matchesFilter = (container: DockerContainer) => {
  const filter = stateFilter.value
  if (filter === 'running' || filter === 'paused') {
    if (container.state !== filter) return false
  } else if (filter === 'stopped' && !isStopped(container)) return false
  else if (
    filter === 'other' &&
    (isStopped(container) || ['running', 'paused'].includes(container.state))
  )
    return false
  const query = keyword.value.trim().toLowerCase()
  return (
    !query ||
    [
      container.name,
      container.image,
      container.status,
      container.id,
      container.composeProject,
      container.composeService
    ].some((value) => value.toLowerCase().includes(query))
  )
}
const setStateFilter = (filter: DockerStateFilter) => {
  stateFilter.value = stateFilter.value === filter && filter !== 'all' ? 'all' : filter
}
const containerGroups = computed<DockerContainerGroup[]>(() => {
  const groups = new Map<string, DockerContainerGroup>()
  // Filtering changes only the displayed children, never a project's operation targets.
  for (const container of overview.value?.containers || []) {
    const project = container.composeProject.trim()
    const key = project ? 'compose:' + project : 'standalone:' + container.id
    const group = groups.get(key) || {
      key,
      name: project || container.name,
      type: project ? ('compose' as const) : ('standalone' as const),
      containers: [],
      visibleContainers: [],
      runningCount: 0,
      pausedCount: 0,
      stoppedCount: 0
    }
    group.containers.push(container)
    groups.set(key, group)
  }
  for (const group of groups.values()) {
    group.containers.sort((a, b) =>
      (a.composeService || a.name).localeCompare(b.composeService || b.name)
    )
    group.visibleContainers = group.containers.filter(matchesFilter)
    group.runningCount = group.containers.filter((c) => c.state === 'running').length
    group.pausedCount = group.containers.filter((c) => c.state === 'paused').length
    group.stoppedCount = group.containers.filter(isStopped).length
  }
  return [...groups.values()]
    .filter((group) => group.visibleContainers.length)
    .sort((a, b) =>
      a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'compose' ? -1 : 1
    )
})
const isGroupExpanded = (group: DockerContainerGroup) =>
  group.type !== 'compose' ||
  !!keyword.value.trim() ||
  stateFilter.value !== 'all' ||
  expandedProjectKeys.value.has(group.key)
const toggleGroup = (group: DockerContainerGroup) => {
  const keys = new Set(expandedProjectKeys.value)
  if (keys.has(group.key)) keys.delete(group.key)
  else keys.add(group.key)
  expandedProjectKeys.value = keys
}
const runningCount = computed(
  () => overview.value?.containers.filter((c) => c.state === 'running').length || 0
)
const pausedCount = computed(
  () => overview.value?.containers.filter((c) => c.state === 'paused').length || 0
)
const stoppedCount = computed(() => overview.value?.containers.filter(isStopped).length || 0)
const otherCount = computed(
  () =>
    (overview.value?.containers.length || 0) -
    runningCount.value -
    pausedCount.value -
    stoppedCount.value
)
const stopTimer = () => {
  if (timer) clearTimeout(timer)
  timer = undefined
}
const schedule = () => {
  stopTimer()
  if (!disposed && canRefresh.value && refreshInterval.value > 0 && !pending)
    timer = setTimeout(() => {
      void loadOverview()
    }, refreshInterval.value)
}
const loadOverview = (): Promise<void> => {
  if (disposed || !canRefresh.value) return Promise.resolve()
  stopTimer()
  if (pending) {
    refreshRequested = true
    return pending
  }
  const version = generation
  const id = props.connectionId
  refreshing.value = true
  pending = Promise.resolve().then(async () => {
    try {
      const result = await window.electronAPI.docker.getOverview(id)
      if (
        disposed ||
        version !== generation ||
        id !== props.connectionId ||
        !connected.value ||
        !props.active ||
        !visible.value
      )
        return
      if (!result.success || !result.data) throw new Error(result.error || t('docker.inspectionFailed'))
      overview.value = result.data
      stale.value = false
      errorMessage.value = ''
      lastUpdated.value = new Intl.DateTimeFormat(locale.value, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      }).format(new Date())
    } catch (error) {
      if (disposed || version !== generation || id !== props.connectionId) return
      stale.value = true
      errorMessage.value = error instanceof Error ? error.message : String(error)
    } finally {
      pending = undefined
      refreshing.value = false
      if (refreshRequested) {
        refreshRequested = false
        void loadOverview()
      } else schedule()
    }
  })
  return pending
}
type ApiOperation = { success: boolean; data?: DockerOperationResult; error?: string }
const runOperation = async (
  label: string,
  kind: 'install' | 'cleanup' | 'container',
  confirm: () => Promise<unknown>,
  execute: (id: string) => Promise<ApiOperation>
) => {
  if (busy.value || !connected.value || stale.value || !props.active) return
  const id = props.connectionId
  const version = generation
  const flag = kind === 'install' ? installing : kind === 'cleanup' ? cleaning : actionLoading
  confirming.value = true
  stopTimer()
  let started = false
  try {
    await confirm()
    if (
      disposed ||
      id !== props.connectionId ||
      version !== generation ||
      !connected.value ||
      !props.active
    )
      return
    confirming.value = false
    flag.value = true
    started = true
    generation++
    stale.value = true
    lastOutput.value = ''
    operationSummary.value = ''
    const result = await execute(id)
    if (disposed || id !== props.connectionId) return
    lastOutput.value = result.data?.output || result.error || t('docker.noOperationResult')
    if (result.data) {
      const ok = result.data.items.filter((item) => item.status === 'success').length
      const failed = result.data.items.filter((item) => item.status === 'failed').length
      const skipped = result.data.items.filter((item) => item.status === 'skipped').length
      operationSummary.value = t('docker.operationResult', { label, success: ok, failed, skipped })
      if (result.data.status === 'success') ElMessage.success(t('docker.operationSucceeded', { label }))
      else if (result.data.status === 'partial')
        ElMessage.warning(t('docker.operationPartial', { label }))
      else ElMessage.error(t('docker.operationFailed', { label }))
    } else {
      operationSummary.value = t('docker.resultNotConfirmed', { label })
      ElMessage.error(result.error || t('docker.operationFailed', { label }))
    }
  } catch (error) {
    if (disposed || id !== props.connectionId || error === 'cancel' || error === 'close') return
    lastOutput.value = error instanceof Error ? error.message : String(error)
    operationSummary.value = started
      ? t('docker.resultNotConfirmed', { label })
      : t('docker.notExecuted', { label })
    ElMessage.error(lastOutput.value)
  } finally {
    if (!disposed && id === props.connectionId) {
      confirming.value = false
      flag.value = false
      // Failures and timeouts can follow partial remote changes, so always re-read.
      if (started) await loadOverview()
      else schedule()
    }
  }
}
const installDocker = () =>
  runOperation(
    t('docker.startInstallTitle'),
    'install',
    () =>
      ElMessageBox.confirm(
        t('docker.startInstallMessage'),
        t('docker.startInstallTitle'),
        { type: 'warning' }
      ),
    (id) => window.electronAPI.docker.install(id)
  )
const cleanupUnused = () =>
  runOperation(
    t('docker.cleanupTitle'),
    'cleanup',
    () =>
      ElMessageBox.confirm(
        t('docker.cleanupMessage'),
        t('docker.cleanupTitle'),
        { type: 'warning', confirmButtonText: t('docker.cleanupStart'), cancelButtonText: t('docker.cancelButton') }
      ),
    (id) => window.electronAPI.docker.cleanupUnused(id)
  )

const confirmRemoveContainers = async (
  title: string,
  containers: DockerContainer[]
): Promise<DockerContainerActionOptions> => {
  const options = reactive({ removeImage: false, removeNetworks: false })
  await ElMessageBox({
    title: t('docker.removeContainerTitle'),
    message: h({
      setup: () => () =>
        h('div', { style: 'line-height:1.7' }, [
          h('p', t('docker.confirmRemove', { target: title })),
          h('p', containers.map((c) => c.name).join('、')),
          h(
            ElCheckbox,
            {
              modelValue: options.removeImage,
              'onUpdate:modelValue': (value: unknown) => {
                options.removeImage = value === true
              }
            },
            () => t('docker.removeImage')
          ),
          h(
            ElCheckbox,
            {
              modelValue: options.removeNetworks,
              'onUpdate:modelValue': (value: unknown) => {
                options.removeNetworks = value === true
              }
            },
            () => t('docker.removeNetworks')
          )
        ])
    }),
    type: 'warning',
    showCancelButton: true,
    confirmButtonText: t('docker.confirmButton'),
    cancelButtonText: t('docker.cancelButton'),
    confirmButtonClass: 'el-button--danger'
  })
  return { ...options }
}
const actionLabel = (action: DockerContainerAction) =>
  ({
    start: t('docker.start'),
    pause: t('docker.pause'),
    unpause: t('docker.resume'),
    restart: t('docker.restart'),
    stop: t('docker.stop'),
    remove: t('docker.remove')
  })[action]
const groupActionCount = (action: DockerContainerAction, group: DockerContainerGroup) =>
  group.containers.filter((container) => isActionTarget(action, container)).length
const runContainerAction = (
  action: DockerContainerAction,
  containers: DockerContainer[],
  project?: string
) => {
  if (!canOperate.value) return
  const targets = containers.filter((container) => isActionTarget(action, container))
  if (!targets.length) {
    ElMessage.warning(t('docker.noOperationTargets'))
    return
  }
  let options: DockerContainerActionOptions = {}
  const label = actionLabel(action) + (project ? t('docker.projectContainersSuffix') : t('docker.containers'))
  const title = project
    ? t('docker.projectContainerTarget', { project, count: targets.length })
    : t('docker.singleContainerTarget', { name: targets[0].name })
  return runOperation(
    label,
    'container',
    async () => {
      if (action === 'remove') options = await confirmRemoveContainers(title, targets)
      else if (project || action === 'stop' || action === 'restart') {
        await ElMessageBox.confirm(
          t('docker.confirmAction', { action: actionLabel(action), target: title }) +
            (project
              ? t('docker.hiddenTargets', { names: targets.map((c) => c.name).join('、') }) +
                t('docker.batchActionNote')
              : ''),
          label,
          { type: 'warning' }
        )
      }
    },
    (id) =>
      project
        ? window.electronAPI.docker.containerBatchAction(
            id,
            action,
            targets.map((c) => c.id),
            options
          )
        : window.electronAPI.docker.containerAction(id, action, targets[0].id, options)
  )
}
const isDockerContainerAction = (command: unknown): command is DockerContainerAction =>
  typeof command === 'string' &&
  ['start', 'pause', 'unpause', 'restart', 'stop', 'remove'].includes(command)
const handleContainerCommand = (command: unknown, container: DockerContainer) => {
  if (isDockerContainerAction(command)) void runContainerAction(command, [container])
}
const handleGroupCommand = (command: unknown, group: DockerContainerGroup) => {
  if (isDockerContainerAction(command))
    void runContainerAction(command, group.containers, group.name)
}
const shortId = (id: string) => id.slice(0, 12)
const stateLabel = (state: string) =>
  (
    ({
      running: t('docker.stateRunning'),
      paused: t('docker.statePaused'),
      exited: t('docker.stateExited'),
      created: t('docker.stateCreated'),
      restarting: t('docker.stateRestarting'),
      removing: t('docker.stateRemoving'),
      dead: t('docker.stateDead')
    }) as Record<string, string>
  )[state] ||
  state ||
  t('docker.unknown')
const stateClass = (state: string) =>
  (
    ({ running: 'is-running', paused: 'is-paused', exited: 'is-stopped' }) as Record<string, string>
  )[state] || 'is-other'

const onVisibility = () => {
  visible.value = !document.hidden
}
watch(refreshInterval, schedule)
watch(
  () => [props.connectionId, props.active, connected.value, visible.value] as const,
  (next, previous) => {
    generation++
    stopTimer()
    if (previous && next[0] !== previous[0]) {
      overview.value = null
      stale.value = true
      lastUpdated.value = ''
      lastOutput.value = ''
      operationSummary.value = ''
      errorMessage.value = ''
      connected.value = true
      installing.value = cleaning.value = actionLoading.value = confirming.value = false
      expandedProjectKeys.value = new Set()
    }
    if (canRefresh.value) void loadOverview()
  }
)
onMounted(() => {
  document.addEventListener('visibilitychange', onVisibility)
  const ssh = window.electronAPI.ssh
  const close = ssh?.onClose?.((id) => {
    if (id !== props.connectionId) return
    connected.value = false
    stale.value = true
    errorMessage.value = t('docker.sshDisconnected')
  })
  const reconnect = ssh?.onReconnected?.((id) => {
    if (id !== props.connectionId) return
    if (!connected.value) connected.value = true
    else {
      generation++
      if (canRefresh.value) void loadOverview()
    }
  })
  if (close) cleanups.push(close)
  if (reconnect) cleanups.push(reconnect)
  void loadOverview()
})
onUnmounted(() => {
  disposed = true
  generation++
  stopTimer()
  document.removeEventListener('visibilitychange', onVisibility)
  cleanups.forEach((cleanup) => cleanup())
})
</script>

<style scoped>
.docker-panel {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  background: var(--bg-main);
  color: var(--text-primary);
}

.docker-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--border-color);
  background: var(--bg-secondary);
}

.docker-header h3 {
  margin: 0;
  font-size: var(--text-base);
  font-weight: 700;
}

.docker-header p {
  margin: 4px 0 0;
  color: var(--text-tertiary);
  font-size: var(--text-xs);
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.refresh-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--border-color);
  color: var(--text-secondary);
  font-size: var(--text-xs);
}

.refresh-toolbar select {
  margin-left: 6px;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  padding: 3px 5px;
  color: var(--text-primary);
  background: var(--bg-secondary);
}

.docker-content {
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  overflow: hidden;
}

.env-summary {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.env-status-card,
.env-detail-card {
  min-width: 0;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-sm);
  background: var(--bg-secondary);
}

.env-status-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 12px;
}

.env-status-dot {
  width: 8px;
  height: 8px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: var(--danger-color);
  box-shadow: 0 0 0 4px rgba(239, 68, 68, 0.12);
}

.env-status-card.is-ready .env-status-dot {
  background: var(--success-color);
  box-shadow: 0 0 0 4px rgba(34, 197, 94, 0.12);
}

.env-detail-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
}

.env-status-card strong,
.env-detail-card strong {
  display: block;
  min-width: 0;
  overflow: hidden;
  color: var(--text-primary);
  font-size: var(--text-sm);
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.label {
  color: var(--text-tertiary);
  font-size: var(--text-xs);
}

.version-line {
  min-width: 0;
  overflow: hidden;
  color: var(--text-secondary);
  font-size: var(--text-xs);
  line-height: 1.45;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.install-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-sm);
  background: var(--bg-secondary);
}

.install-box h4 {
  margin: 0 0 6px;
  font-size: var(--text-base);
}

.install-box p {
  margin: 0;
  color: var(--text-tertiary);
  font-size: var(--text-sm);
}

.container-toolbar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.container-title {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 2px;
}

.container-title strong {
  color: var(--text-primary);
  font-size: var(--text-sm);
}

.container-title span {
  color: var(--text-tertiary);
  font-size: var(--text-xs);
}

.container-toolbar-actions {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.container-toolbar-actions .el-input {
  width: min(220px, 100%);
}

.container-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.stat-item {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 9px;
  border: 1px solid var(--border-light);
  border-radius: 999px;
  appearance: none;
  background: var(--bg-secondary);
  color: var(--text-secondary);
  cursor: pointer;
  font-family: inherit;
  font-size: var(--text-xs);
  line-height: 1;
  transition:
    border-color 0.15s ease,
    background 0.15s ease,
    color 0.15s ease;
}

.stat-item:hover,
.stat-item.is-active {
  border-color: var(--primary-color);
  background: rgba(59, 130, 246, 0.1);
  color: var(--primary-color);
}

.stat-item.is-running {
  border-color: rgba(34, 197, 94, 0.32);
  color: var(--success-color);
}

.stat-item.is-running.is-active,
.stat-item.is-running:hover {
  background: rgba(34, 197, 94, 0.1);
}

.stat-item.is-paused {
  border-color: rgba(245, 158, 11, 0.35);
  color: var(--warning-color);
}

.stat-item.is-paused.is-active,
.stat-item.is-paused:hover {
  background: rgba(245, 158, 11, 0.1);
}

.stat-item.is-stopped {
  color: var(--text-tertiary);
}

.stat-item.is-stopped.is-active,
.stat-item.is-stopped:hover {
  border-color: var(--border-color);
  background: var(--bg-tertiary);
  color: var(--text-primary);
}

.container-list {
  flex: 1;
  min-height: 0;
}

.container-list :deep(.el-scrollbar__view) {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-right: 2px;
}

.container-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-sm);
  background: var(--bg-secondary);
}

.container-group.is-compose {
  border-color: rgba(59, 130, 246, 0.24);
  box-shadow: inset 3px 0 0 rgba(59, 130, 246, 0.42);
}

.group-header {
  display: flex;
  min-width: 0;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.group-header.is-clickable {
  cursor: pointer;
}

.group-toggle {
  display: inline-flex;
  width: 24px;
  height: 24px;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  margin: -2px 0 0 -2px;
  padding: 0;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-sm);
  background: var(--bg-main);
  color: var(--text-secondary);
  cursor: pointer;
}

.group-toggle:hover {
  border-color: var(--primary-color);
  color: var(--primary-color);
}

.group-title {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 3px;
}

.group-kind {
  color: var(--primary-color);
  font-size: 11px;
  font-weight: 700;
}

.group-title strong {
  min-width: 0;
  overflow: hidden;
  color: var(--text-primary);
  font-size: var(--text-sm);
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.group-title span:last-child {
  color: var(--text-tertiary);
  font-size: var(--text-xs);
}

.group-actions {
  display: flex;
  flex: 0 0 auto;
  align-items: flex-start;
}

.group-containers {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.container-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 10px;
  padding: 10px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-sm);
  background: var(--bg-main);
}

.container-card-main {
  min-width: 0;
}

.container-heading {
  display: flex;
  min-width: 0;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.name-cell {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.container-name,
.image-line,
.container-metrics strong {
  display: block;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.container-name {
  color: var(--text-primary);
  font-size: var(--text-sm);
  font-weight: 700;
  line-height: 1.35;
}

.container-id {
  color: var(--text-tertiary);
  font-family: var(--font-mono);
  font-size: 11px;
}

.image-line {
  margin-top: 7px;
  color: var(--text-secondary);
  font-size: var(--text-xs);
}

.state-pill {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 999px;
  font-size: var(--text-xs);
  font-weight: 600;
  line-height: 1;
}

.state-pill.is-running {
  border-color: rgba(34, 197, 94, 0.35);
  background: rgba(34, 197, 94, 0.1);
  color: var(--success-color);
}

.state-pill.is-paused {
  border-color: rgba(245, 158, 11, 0.38);
  background: rgba(245, 158, 11, 0.1);
  color: var(--warning-color);
}

.state-pill.is-stopped {
  border-color: var(--border-light);
  background: var(--bg-tertiary);
  color: var(--text-tertiary);
}

.state-pill.is-other {
  border-color: rgba(239, 68, 68, 0.28);
  background: rgba(239, 68, 68, 0.1);
  color: var(--danger-color);
}

.container-metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: 10px;
}

.container-metrics > div {
  min-width: 0;
  padding: 7px 8px;
  border-radius: var(--radius-sm);
  background: var(--bg-main);
}

.container-metrics strong {
  margin-top: 2px;
  color: var(--text-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
}

.container-card-actions {
  display: flex;
  align-items: flex-start;
}

.docker-action-trigger,
.docker-project-trigger {
  width: 30px;
  height: 30px;
  min-width: 30px;
  padding: 0;
  color: var(--text-secondary);
}

.output-box {
  flex-shrink: 0;
}

.output-title {
  margin-bottom: 6px;
  color: var(--text-secondary);
  font-size: var(--text-xs);
  font-weight: 700;
}

.output-box pre {
  max-height: 120px;
  margin: 0;
  padding: 10px;
  overflow: auto;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-sm);
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
}

:global(:root.app-appearance-terminal .docker-panel),
:global(:root.app-appearance-minimal .docker-panel) {
  background: var(--bg-main);
}

:global(:root.app-appearance-terminal .docker-header),
:global(:root.app-appearance-minimal .docker-header) {
  padding: 9px 12px;
}

:global(:root.app-appearance-terminal .docker-header h3),
:global(:root.app-appearance-minimal .docker-header h3) {
  font-family: var(--font-mono);
}
</style>

