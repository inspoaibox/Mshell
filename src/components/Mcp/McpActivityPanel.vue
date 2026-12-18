<template>
  <div class="mcp-activity">
    <div class="mcp-activity-block">
      <div class="mcp-activity-heading">
        <strong>{{ t('agentMcp.activity.clients') }}</strong>
      </div>
      <div v-if="clients.length === 0" class="mcp-activity-empty">
        {{ t('agentMcp.activity.noClients') }}
      </div>
      <ul v-else class="mcp-client-list">
        <li v-for="client in clients" :key="client.name">
          <span class="mcp-client-name">{{ client.name }}</span>
          <span v-if="client.version" class="mcp-client-version">v{{ client.version }}</span>
          <span class="mcp-client-meta">
            {{ t('agentMcp.activity.lastSeen') }} {{ formatRelative(client.lastSeenAt) }}
          </span>
          <span class="mcp-client-meta">
            {{ t('agentMcp.activity.requests') }} {{ client.requestCount }}
          </span>
        </li>
      </ul>
    </div>

    <div class="mcp-activity-block">
      <div class="mcp-activity-heading">
        <strong>{{ t('agentMcp.activity.calls') }}</strong>
        <div class="mcp-activity-filters">
          <el-checkbox v-model="onlyWrite" size="small">
            {{ t('agentMcp.activity.onlyWrite') }}
          </el-checkbox>
          <el-checkbox v-model="onlyFailed" size="small">
            {{ t('agentMcp.activity.onlyFailed') }}
          </el-checkbox>
          <el-button size="small" :loading="loading" @click="refresh">
            {{ t('agentMcp.activity.refresh') }}
          </el-button>
          <el-button size="small" :disabled="entries.length === 0" @click="clearActivity">
            {{ t('agentMcp.activity.clear') }}
          </el-button>
          <el-button size="small" link type="primary" @click="openAudit">
            {{ t('agentMcp.activity.viewAudit') }}
          </el-button>
        </div>
      </div>

      <el-table
        :data="visibleEntries"
        size="small"
        max-height="320"
        :empty-text="t('agentMcp.activity.noCalls')"
        class="mcp-activity-table"
      >
        <el-table-column :label="t('agentMcp.activity.time')" width="84">
          <template #default="{ row }">{{ formatTime(row.time) }}</template>
        </el-table-column>
        <el-table-column :label="t('agentMcp.activity.client')" width="110" show-overflow-tooltip>
          <template #default="{ row }">{{ row.clientName || '-' }}</template>
        </el-table-column>
        <el-table-column :label="t('agentMcp.activity.tool')" min-width="140" show-overflow-tooltip>
          <template #default="{ row }">
            <code class="mcp-activity-tool">{{ row.tool }}</code>
            <el-tag v-if="row.write" size="small" type="warning" effect="plain" class="mcp-write-flag">
              {{ t('agentMcp.activity.write') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('agentMcp.activity.session')" width="110" show-overflow-tooltip>
          <template #default="{ row }">{{ row.sessionName || row.connectionId || '-' }}</template>
        </el-table-column>
        <el-table-column :label="t('agentMcp.activity.summary')" min-width="180">
          <template #default="{ row }">
            <el-tooltip
              :content="row.error ? `${row.summary}\n${row.error}` : row.summary"
              placement="top"
              :show-after="300"
              popper-class="mcp-activity-tooltip"
            >
              <span class="mcp-activity-summary">{{ row.summary }}</span>
            </el-tooltip>
          </template>
        </el-table-column>
        <el-table-column :label="t('agentMcp.activity.status')" width="80">
          <template #default="{ row }">
            <el-tag size="small" :type="statusTagType(row.status)">
              {{ statusLabel(row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('agentMcp.activity.duration')" width="76" align="right">
          <template #default="{ row }">{{ formatDuration(row.durationMs) }}</template>
        </el-table-column>
      </el-table>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { McpActivityEntry, McpActivityStatus, McpClientInfo } from '@/types/mcp'

const MAX_ENTRIES = 200

const emit = defineEmits<{ (event: 'open-audit'): void }>()
const { t, locale } = useI18n()

const entries = ref<McpActivityEntry[]>([])
const clients = ref<McpClientInfo[]>([])
const onlyWrite = ref(false)
const onlyFailed = ref(false)
const loading = ref(false)
let unsubscribe: (() => void) | undefined
let clientRefreshTimer: ReturnType<typeof setTimeout> | undefined

const visibleEntries = computed(() =>
  entries.value.filter(
    (entry) => (!onlyWrite.value || entry.write) && (!onlyFailed.value || entry.status !== 'success')
  )
)

const sortByTimeDesc = (list: McpActivityEntry[]) =>
  [...list].sort((a, b) => String(b.time).localeCompare(String(a.time))).slice(0, MAX_ENTRIES)

const loadClients = async () => {
  try {
    const result = await window.electronAPI?.mcp?.getClients?.()
    if (result?.success && Array.isArray(result.data)) {
      clients.value = [...result.data].sort((a, b) =>
        String(b.lastSeenAt).localeCompare(String(a.lastSeenAt))
      )
    }
  } catch (error) {
    console.warn('[McpActivityPanel] Failed to load clients:', error)
  }
}

const loadActivity = async () => {
  try {
    const result = await window.electronAPI?.mcp?.getActivity?.()
    if (result?.success && Array.isArray(result.data)) {
      entries.value = sortByTimeDesc(result.data)
    }
  } catch (error) {
    console.warn('[McpActivityPanel] Failed to load activity:', error)
  }
}

const refresh = async () => {
  loading.value = true
  try {
    await Promise.all([loadActivity(), loadClients()])
  } finally {
    loading.value = false
  }
}

const scheduleClientRefresh = () => {
  if (clientRefreshTimer) return
  clientRefreshTimer = setTimeout(() => {
    clientRefreshTimer = undefined
    void loadClients()
  }, 1000)
}

const handleActivity = (entry: McpActivityEntry) => {
  const rest = entries.value.filter((item) => item.id !== entry.id)
  entries.value = [entry, ...rest].slice(0, MAX_ENTRIES)
  scheduleClientRefresh()
}

const clearActivity = async () => {
  try {
    await ElMessageBox.confirm(t('agentMcp.activity.clearConfirm'), t('agentMcp.activity.clearTitle'), {
      type: 'warning'
    })
  } catch {
    return
  }
  try {
    const result = await window.electronAPI?.mcp?.clearActivity?.()
    if (result && !result.success) {
      ElMessage.error(result.error || t('agentMcp.activity.clearFailed'))
      return
    }
    entries.value = []
    ElMessage.success(t('agentMcp.activity.cleared'))
  } catch (error: any) {
    ElMessage.error(error?.message || t('agentMcp.activity.clearFailed'))
  }
}

const openAudit = () => emit('open-audit')

const statusTagType = (status: McpActivityStatus) => {
  switch (status) {
    case 'success':
      return 'success'
    case 'error':
      return 'danger'
    case 'denied':
    case 'timeout':
      return 'warning'
    default:
      return 'info'
  }
}

const statusLabel = (status: string) => {
  const key = `agentMcp.activity.statuses.${status}`
  const label = t(key)
  return label === key ? status : label
}

const formatTime = (value: string) => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleTimeString(locale.value === 'zh-CN' ? 'zh-CN' : 'en-US', { hour12: false })
}

const formatRelative = (value: string) => {
  const time = new Date(value).getTime()
  if (Number.isNaN(time)) return '-'
  const diff = Math.max(0, Date.now() - time)
  if (diff < 60_000) return t('agentMcp.activity.justNow')
  if (diff < 3_600_000) return t('agentMcp.activity.minutesAgo', { count: Math.floor(diff / 60_000) })
  if (diff < 86_400_000) return t('agentMcp.activity.hoursAgo', { count: Math.floor(diff / 3_600_000) })
  return t('agentMcp.activity.daysAgo', { count: Math.floor(diff / 86_400_000) })
}

const formatDuration = (ms: number) => {
  if (!Number.isFinite(ms)) return '-'
  if (ms < 1000) return `${Math.round(ms)} ms`
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`
}

onMounted(() => {
  void refresh()
  unsubscribe = window.electronAPI?.mcp?.onActivity?.(handleActivity)
})

onBeforeUnmount(() => {
  unsubscribe?.()
  if (clientRefreshTimer) clearTimeout(clientRefreshTimer)
})

defineExpose({ refresh })
</script>

<style scoped>
.mcp-activity {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-md, 12px);
  min-width: 0;
}

.mcp-activity-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--spacing-sm, 8px);
  margin-bottom: 6px;
  color: var(--text-primary);
}

.mcp-activity-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--spacing-sm, 8px);
}

.mcp-activity-filters .el-checkbox {
  margin-right: 0;
}

.mcp-activity-empty {
  color: var(--text-tertiary);
  font-size: var(--text-sm, 12px);
}

.mcp-client-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.mcp-client-list li {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 10px;
  font-size: var(--text-sm, 12px);
}

.mcp-client-name {
  color: var(--text-primary);
  font-weight: 600;
}

.mcp-client-version,
.mcp-client-meta {
  color: var(--text-tertiary);
}

.mcp-activity-tool,
.mcp-activity-summary {
  font-family: var(--font-mono, monospace);
  font-size: 12px;
}

.mcp-write-flag {
  margin-left: 4px;
}

.mcp-activity-summary {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>

<style>
.mcp-activity-tooltip {
  max-width: 520px;
  font-family: var(--font-mono, monospace);
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
