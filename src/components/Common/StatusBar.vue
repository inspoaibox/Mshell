<template>
  <div class="status-bar">
    <div class="status-left">
      <span class="status-item status-item--connections">
        <el-icon><Connection /></el-icon>
        {{ t('workspace.sessions', { count: activeConnections }) }}
      </span>
      <span class="status-item status-item--session" v-if="currentSession">
        {{ currentSession.username }}@{{ currentSession.host }}:{{ currentSession.port }}
      </span>
    </div>

    <div class="status-right">
      <span class="status-item status-item--transfer" v-if="transferring">
        <el-icon class="is-loading"><Loading /></el-icon>
        {{ t('workspace.transfer', { count: transferCount }) }}
      </span>
      <el-popover
        v-if="mcpVisible"
        v-model:visible="mcpPopoverVisible"
        trigger="click"
        placement="top-end"
        :width="260"
        popper-class="mcp-status-popover"
      >
        <template #reference>
          <button
            type="button"
            class="status-item mcp-chip"
            :class="`mcp-chip--${mcpChipTone}`"
            :title="t('agentMcp.statusBar.title')"
          >
            <span class="mcp-chip-dot"></span>
            <span class="mcp-chip-label">{{ mcpChipLabel }}</span>
            <span v-if="mcpRemaining" class="mcp-chip-remaining">{{ mcpRemaining }}</span>
            <span v-if="mcpPending > 0" class="mcp-chip-badge">{{ mcpPending }}</span>
          </button>
        </template>
        <div class="mcp-popover">
          <div class="mcp-popover-title">{{ t('agentMcp.statusBar.title') }}</div>
          <div class="mcp-popover-row">
            <span>{{ t('agentMcp.status.label') }}</span>
            <strong :class="`mcp-text--${mcpState}`">{{ mcpStateLabel }}</strong>
          </div>
          <div v-if="mcpState === 'failed' && mcpStatus?.lastError" class="mcp-popover-error">
            {{ mcpStatus.lastError }}
          </div>
          <div class="mcp-popover-row">
            <span>{{ t('agentMcp.permission.label') }}</span>
            <strong>{{ mcpModeLabel }}<template v-if="mcpRemaining"> · {{ mcpRemaining }}</template></strong>
          </div>
          <div v-if="mcpPending > 0" class="mcp-popover-row mcp-popover-pending">
            {{ t('agentMcp.statusBar.pending', { count: mcpPending }) }}
          </div>
          <div class="mcp-popover-actions">
            <el-button
              v-if="mcpStatus?.permissionMode !== 'query'"
              size="small"
              class="mcp-action-query"
              :loading="mcpBusy === 'query'"
              @click="switchToQuery"
            >
              {{ t('agentMcp.statusBar.switchToQuery') }}
            </el-button>
            <el-button
              size="small"
              class="mcp-action-stop"
              :loading="mcpBusy === 'stop'"
              @click="stopService"
            >
              {{ t('agentMcp.statusBar.stop') }}
            </el-button>
            <el-button size="small" type="primary" plain class="mcp-action-settings" @click="openSettings">
              {{ t('agentMcp.statusBar.openSettings') }}
            </el-button>
          </div>
        </div>
      </el-popover>
      <span class="status-item status-item--version">
        {{ displayVersion }}
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import { Connection, Loading } from '@element-plus/icons-vue'
import type { SessionConfig } from '@/types/session'
import type { McpStatus } from '@/types/mcp'
import { formatRemaining, getMcpStatusState } from '@/components/Mcp/mcp-status'

interface Props {
  activeConnections?: number
  currentSession?: SessionConfig | null
  transferCount?: number
  appVersion?: string
  mcpStatus?: McpStatus | null
}

const props = withDefaults(defineProps<Props>(), {
  activeConnections: 0,
  currentSession: null,
  transferCount: 0,
  appVersion: '',
  mcpStatus: null
})

const emit = defineEmits<{
  (event: 'open-mcp-settings'): void
}>()

const { t } = useI18n()

const dynamicVersion = ref('')
const mcpPopoverVisible = ref(false)
const mcpBusy = ref<'' | 'query' | 'stop'>('')
const now = ref(Date.now())
let ticker: ReturnType<typeof setInterval> | undefined

onMounted(async () => {
  if (window.electronAPI?.app && window.electronAPI.app.getVersion) {
    try {
      const v = await window.electronAPI.app.getVersion()
      dynamicVersion.value = `v${v}`
    } catch (e) {
      console.error('Failed to get app version:', e)
    }
  }
})

// Use dynamic version if available, otherwise fallback to prop
const displayVersion = computed(() => dynamicVersion.value || props.appVersion)

const transferring = computed(() => props.transferCount > 0)

const mcpVisible = computed(() => !!props.mcpStatus?.enabled)
const mcpState = computed(() => getMcpStatusState(props.mcpStatus))
const mcpPending = computed(() => props.mcpStatus?.pendingApprovals || 0)
const mcpModeLabel = computed(() =>
  t(`agentMcp.permission.${props.mcpStatus?.permissionMode || 'query'}`)
)
const mcpRemaining = computed(() =>
  props.mcpStatus?.permissionMode === 'execute'
    ? formatRemaining(props.mcpStatus.executeUntil, now.value)
    : ''
)
const mcpChipLabel = computed(() => t('agentMcp.statusBar.chip', { mode: mcpModeLabel.value }))
const mcpChipTone = computed(() => {
  if (mcpState.value === 'failed') return 'error'
  if (props.mcpStatus?.permissionMode === 'execute') return 'execute'
  if (props.mcpStatus?.permissionMode === 'confirm') return 'confirm'
  return 'query'
})
const mcpStateLabel = computed(() =>
  mcpState.value === 'running'
    ? t('agentMcp.status.running')
    : mcpState.value === 'failed'
      ? t('agentMcp.statusBar.failed')
      : t('agentMcp.status.stopped')
)

watch(
  () => [props.mcpStatus?.permissionMode, props.mcpStatus?.executeUntil],
  () => {
    const needsTicker =
      props.mcpStatus?.permissionMode === 'execute' && !!props.mcpStatus?.executeUntil
    if (needsTicker && !ticker) {
      now.value = Date.now()
      ticker = setInterval(() => {
        now.value = Date.now()
      }, 1000)
    } else if (!needsTicker && ticker) {
      clearInterval(ticker)
      ticker = undefined
    }
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  if (ticker) clearInterval(ticker)
})

const runAction = async (
  kind: 'query' | 'stop',
  action: () => Promise<{ success: boolean; error?: string }> | undefined,
  successMessage: string
) => {
  mcpBusy.value = kind
  try {
    const result = await action()
    if (result && !result.success) {
      ElMessage.error(result.error || t('agentMcp.statusBar.actionFailed'))
      return
    }
    ElMessage.success(successMessage)
    mcpPopoverVisible.value = false
  } catch (error: any) {
    ElMessage.error(error?.message || t('agentMcp.statusBar.actionFailed'))
  } finally {
    mcpBusy.value = ''
  }
}

const switchToQuery = () =>
  runAction(
    'query',
    () => window.electronAPI?.mcp?.setPermissionMode?.('query'),
    t('agentMcp.statusBar.switched')
  )

const stopService = () =>
  runAction('stop', () => window.electronAPI?.mcp?.stop?.(), t('agentMcp.statusBar.stopped'))

const openSettings = () => {
  mcpPopoverVisible.value = false
  emit('open-mcp-settings')
}
</script>

<style scoped>
.status-bar {
  height: 24px;
  background: var(--bg-secondary);
  color: var(--text-secondary);
  border-top: 1px solid var(--border-color);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 12px;
  font-size: var(--text-sm);
  min-width: 0;
}

.status-left,
.status-right {
  display: flex;
  align-items: center;
  gap: 16px;
  min-width: 0;
}

.status-left {
  flex: 1;
  overflow: hidden;
}

.status-right {
  flex-shrink: 0;
}

.status-item {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  white-space: nowrap;
}

.status-item--connections {
  color: var(--primary-color);
  font-weight: 600;
}

.status-item--session {
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
}

.status-item--transfer {
  color: var(--warning-color);
}

.status-item--version {
  color: var(--text-tertiary);
}

.status-item .el-icon {
  font-size: var(--text-base);
  flex-shrink: 0;
}

.mcp-chip {
  height: 18px;
  padding: 0 8px;
  border: 1px solid var(--border-color);
  border-radius: 9px;
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: 11px;
  line-height: 16px;
  cursor: pointer;
}

.mcp-chip:hover {
  border-color: var(--primary-color);
  color: var(--text-primary);
}

.mcp-chip-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--success-color, #67c23a);
  flex-shrink: 0;
}

.mcp-chip--confirm .mcp-chip-dot {
  background: var(--primary-color, #409eff);
}

.mcp-chip--execute {
  border-color: var(--warning-color, #e6a23c);
  color: var(--warning-color, #e6a23c);
  font-weight: 600;
}

.mcp-chip--execute .mcp-chip-dot {
  background: var(--danger-color, #f56c6c);
}

.mcp-chip--error {
  border-color: var(--danger-color, #f56c6c);
  color: var(--danger-color, #f56c6c);
}

.mcp-chip--error .mcp-chip-dot {
  background: var(--danger-color, #f56c6c);
}

.mcp-chip-remaining {
  font-variant-numeric: tabular-nums;
}

.mcp-chip-badge {
  min-width: 14px;
  height: 14px;
  padding: 0 4px;
  border-radius: 7px;
  background: var(--danger-color, #f56c6c);
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  line-height: 14px;
  text-align: center;
}

.mcp-popover {
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 12px;
}

.mcp-popover-title {
  color: var(--text-primary);
  font-weight: 600;
}

.mcp-popover-row {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  color: var(--text-secondary);
}

.mcp-popover-row strong {
  color: var(--text-primary);
}

.mcp-text--running {
  color: var(--success-color, #67c23a) !important;
}

.mcp-text--failed {
  color: var(--danger-color, #f56c6c) !important;
}

.mcp-popover-error {
  color: var(--danger-color, #f56c6c);
  word-break: break-word;
}

.mcp-popover-pending {
  color: var(--warning-color, #e6a23c);
  font-weight: 600;
}

.mcp-popover-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.mcp-popover-actions .el-button {
  margin-left: 0;
}
</style>
