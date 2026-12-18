<template>
  <div class="settings-section mcp-settings">
    <div class="mcp-section-header">
      <h3>{{ t('agentMcp.sectionTitle') }}</h3>
      <el-button :icon="QuestionFilled" @click="guideVisible = true">
        {{ t('agentMcp.guide') }}
      </el-button>
    </div>
    <el-alert type="info" :closable="false" show-icon class="mcp-notice">
      <template #title>{{ t('agentMcp.noticeTitle') }}</template>
      <template #default>{{ t('agentMcp.noticeBody') }}</template>
    </el-alert>

    <el-form label-position="left" class="mcp-form">
      <el-form-item :label="t('agentMcp.enable')">
        <div class="mcp-status-area">
          <el-switch
            :model-value="status.enabled"
            :loading="toggling"
            class="mcp-enable-switch"
            @change="handleToggle"
          />
          <el-tag :type="statusTag.type" effect="light" class="mcp-status-tag">
            {{ statusTag.label }}
          </el-tag>
          <span v-if="statusState === 'stopped'" class="form-hint mcp-hint-inline">
            {{ t('agentMcp.status.stoppedHint') }}
          </span>
          <span v-if="statusState === 'running' && status.activeRequests > 0" class="form-hint mcp-hint-inline">
            {{ t('agentMcp.status.activeRequests', { count: status.activeRequests }) }}
          </span>
          <span v-if="statusState === 'running' && status.pendingApprovals > 0" class="form-hint mcp-hint-inline mcp-pending">
            {{ t('agentMcp.status.pendingApprovals', { count: status.pendingApprovals }) }}
          </span>
          <el-button
            v-if="statusState === 'failed'"
            size="small"
            type="primary"
            class="mcp-retry"
            :loading="toggling"
            @click="retryStart"
          >
            {{ t('agentMcp.status.retry') }}
          </el-button>
          <el-button
            v-if="statusState === 'running'"
            size="small"
            class="mcp-test"
            :loading="testing"
            @click="testConnection"
          >
            {{ t('agentMcp.status.test') }}
          </el-button>
        </div>
      </el-form-item>

      <el-alert
        v-if="statusState === 'failed'"
        type="error"
        :closable="false"
        show-icon
        class="mcp-inline-alert mcp-last-error"
        :title="`${t('agentMcp.status.failed')}：${status.lastError || t('agentMcp.status.unknownError')}`"
      />
      <el-alert
        v-if="testResult"
        :type="testResult.ok ? 'success' : 'error'"
        :closable="true"
        show-icon
        class="mcp-inline-alert mcp-test-result"
        :title="testResult.text"
        @close="testResult = null"
      />

      <el-form-item :label="t('agentMcp.permission.label')">
        <div class="mcp-permission-field">
          <el-radio-group
            :model-value="status.permissionMode"
            :disabled="permissionLoading"
            class="mcp-permission-group"
            @change="handlePermissionChange"
          >
            <el-radio-button value="query">{{ t('agentMcp.permission.query') }}</el-radio-button>
            <el-radio-button value="confirm">{{ t('agentMcp.permission.confirm') }}</el-radio-button>
            <el-radio-button value="execute">{{ t('agentMcp.permission.execute') }}</el-radio-button>
          </el-radio-group>
          <span class="form-hint">{{ permissionDescription }}</span>
        </div>
      </el-form-item>

      <el-alert
        v-if="status.permissionMode !== 'query'"
        :type="status.permissionMode === 'execute' ? 'warning' : 'info'"
        :closable="false"
        show-icon
        class="mcp-inline-alert"
      >
        <template #title>
          {{
            status.permissionMode === 'execute'
              ? t('agentMcp.permission.executeTitle')
              : t('agentMcp.permission.confirmTitle')
          }}
        </template>
        <template #default>
          <div>
            {{
              status.permissionMode === 'execute'
                ? t('agentMcp.permission.executeNotice')
                : t('agentMcp.permission.confirmNotice')
            }}
          </div>
          <div v-if="status.permissionMode === 'execute'" class="mcp-execute-timer">
            <strong class="mcp-execute-remaining">
              {{
                executeRemaining
                  ? t('agentMcp.permission.remaining', { time: executeRemaining })
                  : t('agentMcp.permission.unlimited')
              }}
            </strong>
            <el-button size="small" class="mcp-back-to-query" @click="switchToQuery">
              {{ t('agentMcp.permission.backToQuery') }}
            </el-button>
          </div>
        </template>
      </el-alert>

      <el-form-item :label="t('agentMcp.port.label')" class="mcp-port-item">
        <div class="mcp-inline-field">
          <el-input-number
            v-model="portInput"
            :min="1024"
            :max="65535"
            :step="1"
            step-strictly
            controls-position="right"
            class="mcp-port-input"
          />
          <el-button
            :disabled="portInput === status.port"
            :loading="portSaving"
            class="mcp-port-save"
            @click="savePort"
          >
            {{ t('agentMcp.port.save') }}
          </el-button>
          <span class="form-hint">{{ t('agentMcp.port.hint') }}</span>
        </div>
        <div v-if="portError" class="mcp-field-error">{{ portError }}</div>
      </el-form-item>

      <el-form-item :label="t('agentMcp.endpoint.label')">
        <div class="mcp-inline-field">
          <el-input :model-value="status.endpoint" readonly />
          <el-button @click="copyText(status.endpoint, t('agentMcp.endpoint.copied'))">
            {{ t('agentMcp.token.copy') }}
          </el-button>
        </div>
      </el-form-item>

      <el-form-item :label="t('agentMcp.token.label')">
        <div class="mcp-inline-field">
          <el-input :model-value="tokenVisible ? status.token : maskedToken" readonly />
          <el-button @click="tokenVisible = !tokenVisible">
            {{ tokenVisible ? t('agentMcp.token.hide') : t('agentMcp.token.show') }}
          </el-button>
          <el-button @click="copyToken">{{ t('agentMcp.token.copy') }}</el-button>
          <el-button type="danger" plain :loading="regenerating" @click="regenerateToken">
            {{ t('agentMcp.token.regenerate') }}
          </el-button>
        </div>
      </el-form-item>

      <el-form-item :label="t('agentMcp.protect.label')">
        <div class="mcp-protect-field">
          <el-switch
            :model-value="status.protectSecrets"
            :loading="protectLoading"
            class="mcp-protect-switch"
            @change="handleProtectChange"
          />
          <span class="form-hint">{{ t('agentMcp.protect.hint') }}</span>
        </div>
      </el-form-item>

      <el-form-item :label="t('agentMcp.client.label')" class="mcp-client-item">
        <div ref="clientConfigAnchor" class="mcp-client-anchor">
          <McpClientConfig
            ref="clientConfigRef"
            :token="status.token"
            :endpoint="status.endpoint"
            :token-changed="tokenChanged"
            @written="tokenChanged = false"
          />
        </div>
      </el-form-item>
    </el-form>

    <el-collapse v-model="expandedPanels" class="mcp-activity-collapse">
      <el-collapse-item :title="t('agentMcp.activity.title')" name="activity">
        <McpActivityPanel v-if="activityMounted" @open-audit="openAuditLog" />
      </el-collapse-item>
    </el-collapse>

    <div class="mcp-safety-list">
      <strong>{{ t('agentMcp.safety.title') }}</strong>
      <ul>
        <li>{{ t('agentMcp.safety.localOnly') }}</li>
        <li>{{ t('agentMcp.safety.connectedOnly') }}</li>
        <li>{{ t('agentMcp.safety.limits') }}</li>
        <li>{{ t('agentMcp.safety.whitelist') }}</li>
        <li>{{ t('agentMcp.safety.modes') }}</li>
        <li>{{ t('agentMcp.safety.audit') }}</li>
      </ul>
    </div>

    <McpGuideDialog
      v-model="guideVisible"
      :endpoint="status.endpoint"
      @open-client-config="scrollToClientConfig"
    />

    <el-dialog
      v-model="executeDialogVisible"
      :title="t('agentMcp.permission.dialogTitle')"
      width="520px"
      append-to-body
      :close-on-click-modal="false"
      class="mcp-execute-dialog"
    >
      <el-alert type="warning" :closable="false" show-icon :title="t('agentMcp.permission.executeTitle')">
        <ul class="mcp-risk-list">
          <li>{{ t('agentMcp.permission.dialogRisk1') }}</li>
          <li>{{ t('agentMcp.permission.dialogRisk2') }}</li>
          <li>{{ t('agentMcp.permission.dialogRisk3') }}</li>
        </ul>
      </el-alert>
      <div class="mcp-duration-field">
        <span>{{ t('agentMcp.permission.duration') }}</span>
        <el-radio-group v-model="executeDuration" class="mcp-duration-group">
          <el-radio-button v-for="option in durationOptions" :key="option.value" :value="option.value">
            {{ option.label }}
          </el-radio-button>
        </el-radio-group>
      </div>
      <template #footer>
        <el-button @click="executeDialogVisible = false">{{ t('agentMcp.permission.cancel') }}</el-button>
        <el-button
          type="warning"
          class="mcp-confirm-execute"
          :loading="permissionLoading"
          @click="confirmExecute"
        >
          {{ t('agentMcp.permission.confirmExecute') }}
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage, ElMessageBox } from 'element-plus'
import { QuestionFilled } from '@element-plus/icons-vue'
import type { McpPermissionMode, McpStatus } from '@/types/mcp'
import { useAppStore } from '@/stores/app'
import McpClientConfig from './McpClientConfig.vue'
import McpActivityPanel from './McpActivityPanel.vue'
import McpGuideDialog from './McpGuideDialog.vue'
import { formatRemaining, getMcpStatusState } from './mcp-status'

const { t } = useI18n()
const appStore = useAppStore()

const status = ref<McpStatus>({
  enabled: false,
  permissionMode: 'query',
  allowWriteEnabled: false,
  running: false,
  host: '127.0.0.1',
  port: 47821,
  endpoint: 'http://127.0.0.1:47821/mcp',
  token: '',
  protectSecrets: true,
  activeRequests: 0,
  pendingApprovals: 0
})

const toggling = ref(false)
const testing = ref(false)
const testResult = ref<{ ok: boolean; text: string } | null>(null)
const permissionLoading = ref(false)
const executeDialogVisible = ref(false)
const executeDuration = ref(60)
const portInput = ref(47821)
const portSaving = ref(false)
const portError = ref('')
const tokenVisible = ref(false)
const regenerating = ref(false)
const tokenChanged = ref(false)
const protectLoading = ref(false)
const guideVisible = ref(false)
const expandedPanels = ref<string[]>([])
const activityMounted = ref(false)
const clientConfigAnchor = ref<HTMLElement | null>(null)
const now = ref(Date.now())
let ticker: ReturnType<typeof setInterval> | undefined
let unsubscribeStatus: (() => void) | undefined

const durationOptions = computed(() => [
  { value: 30, label: t('agentMcp.permission.minutes', { count: 30 }) },
  { value: 60, label: t('agentMcp.permission.hours', { count: 1 }) },
  { value: 120, label: t('agentMcp.permission.hours', { count: 2 }) },
  { value: 480, label: t('agentMcp.permission.hours', { count: 8 }) },
  { value: 0, label: t('agentMcp.permission.noLimit') }
])

const statusState = computed(() => getMcpStatusState(status.value))
const statusTag = computed(() => {
  switch (statusState.value) {
    case 'running':
      return { type: 'success' as const, label: t('agentMcp.status.running') }
    case 'failed':
      return { type: 'danger' as const, label: t('agentMcp.status.failed') }
    default:
      return { type: 'info' as const, label: t('agentMcp.status.stopped') }
  }
})

const permissionDescription = computed(() => {
  switch (status.value.permissionMode) {
    case 'confirm':
      return t('agentMcp.permission.descConfirm')
    case 'execute':
      return t('agentMcp.permission.descExecute')
    default:
      return t('agentMcp.permission.descQuery')
  }
})

const executeRemaining = computed(() =>
  status.value.permissionMode === 'execute' ? formatRemaining(status.value.executeUntil, now.value) : ''
)

const maskedToken = computed(() => {
  const token = status.value.token
  if (!token) return t('agentMcp.token.notGenerated')
  if (token.length <= 8) return '*'.repeat(token.length)
  return `${token.slice(0, 4)}${'*'.repeat(Math.max(4, token.length - 8))}${token.slice(-4)}`
})

const applyStatus = (next: McpStatus) => {
  const portChanged = next.port !== status.value.port
  status.value = { ...status.value, ...next }
  if (portChanged || !portSaving.value) portInput.value = next.port
}

const loadStatus = async () => {
  try {
    const result = await window.electronAPI?.mcp?.getStatus?.()
    if (result?.success && result.data) applyStatus(result.data)
  } catch (error) {
    console.error('Failed to load MCP status:', error)
  }
}

const handleToggle = async (value: string | number | boolean) => {
  const enabled = Boolean(value)
  toggling.value = true
  testResult.value = null
  try {
    const result = enabled
      ? await window.electronAPI.mcp.start()
      : await window.electronAPI.mcp.stop()
    await loadStatus()
    if (!result?.success) {
      ElMessage.error(result?.error || t('agentMcp.toggleFailed'))
      return
    }
    ElMessage.success(enabled ? t('agentMcp.started') : t('agentMcp.stopped'))
  } catch (error) {
    console.error('Failed to toggle MCP service:', error)
    ElMessage.error(t('agentMcp.toggleFailed'))
    await loadStatus()
  } finally {
    toggling.value = false
  }
}

const retryStart = () => handleToggle(true)

const testConnection = async () => {
  const test = window.electronAPI?.mcp?.testConnection
  if (!test) return
  testing.value = true
  testResult.value = null
  try {
    const result = await test()
    if (result?.success && result.data) {
      const { latencyMs, serverName, serverVersion, toolCount } = result.data
      const parts = [t('agentMcp.status.testOk', { latency: Math.round(latencyMs) })]
      const server = [serverName, serverVersion].filter(Boolean).join(' ')
      if (server) parts.push(server)
      if (typeof toolCount === 'number') parts.push(t('agentMcp.status.toolCount', { count: toolCount }))
      testResult.value = { ok: true, text: parts.join(' · ') }
    } else {
      testResult.value = {
        ok: false,
        text: t('agentMcp.status.testFailed', { error: result?.error || t('agentMcp.status.unknownError') })
      }
    }
  } catch (error: any) {
    testResult.value = {
      ok: false,
      text: t('agentMcp.status.testFailed', { error: error?.message || t('agentMcp.status.unknownError') })
    }
  } finally {
    testing.value = false
  }
}

const modeLabel = (mode: McpPermissionMode) => t(`agentMcp.permission.${mode}`)

const applyPermission = async (mode: McpPermissionMode, durationMinutes?: number) => {
  permissionLoading.value = true
  try {
    const options = mode === 'execute' && durationMinutes ? { durationMinutes } : undefined
    const result = await window.electronAPI.mcp.setPermissionMode(mode, options)
    if (!result?.success) {
      ElMessage.error(result?.error || t('agentMcp.permission.failed'))
      return false
    }
    await loadStatus()
    ElMessage.success(t('agentMcp.permission.switched', { mode: modeLabel(mode) }))
    return true
  } catch (error) {
    console.error('Failed to update MCP permission mode:', error)
    ElMessage.error(t('agentMcp.permission.failed'))
    return false
  } finally {
    permissionLoading.value = false
  }
}

const handlePermissionChange = (value: string | number | boolean | undefined) => {
  const mode = String(value) as McpPermissionMode
  if (mode === status.value.permissionMode) return
  if (mode === 'execute') {
    executeDuration.value = 60
    executeDialogVisible.value = true
    return
  }
  void applyPermission(mode)
}

const confirmExecute = async () => {
  const ok = await applyPermission('execute', executeDuration.value || undefined)
  if (ok) executeDialogVisible.value = false
}

const switchToQuery = () => applyPermission('query')

const savePort = async () => {
  const port = Number(portInput.value)
  portError.value = ''
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    portError.value = t('agentMcp.port.invalid')
    return
  }
  const setPort = window.electronAPI?.mcp?.setPort
  if (!setPort) return
  portSaving.value = true
  try {
    const result = await setPort(port)
    if (!result?.success) {
      portError.value = result?.error || t('agentMcp.port.failed')
      return
    }
    ElMessage.success(t('agentMcp.port.saved', { port }))
  } catch (error: any) {
    portError.value = error?.message || t('agentMcp.port.failed')
  } finally {
    portSaving.value = false
    await loadStatus()
  }
}

const copyText = async (text: string, message: string) => {
  try {
    await navigator.clipboard.writeText(text)
    ElMessage.success(message)
  } catch (error) {
    console.error('Failed to copy MCP value:', error)
    ElMessage.error(t('agentMcp.client.copyFailed'))
  }
}

const copyToken = () => {
  if (!status.value.token) {
    ElMessage.warning(t('agentMcp.token.none'))
    return
  }
  void copyText(status.value.token, t('agentMcp.client.copiedSensitive'))
}

const scrollToClientConfig = () => {
  void nextTick(() => {
    clientConfigAnchor.value?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  })
}

const regenerateToken = async () => {
  try {
    await ElMessageBox.confirm(t('agentMcp.token.regenerateConfirm'), t('agentMcp.token.regenerateTitle'), {
      type: 'warning',
      confirmButtonText: t('agentMcp.token.regenerateButton'),
      cancelButtonText: t('agentMcp.permission.cancel')
    })
  } catch {
    return
  }

  regenerating.value = true
  try {
    const result = await window.electronAPI.mcp.regenerateToken()
    if (!result?.success) {
      ElMessage.error(result?.error || t('agentMcp.token.regenerateFailed'))
      return
    }
    tokenVisible.value = false
    await loadStatus()
    tokenChanged.value = true
    ElMessage.success(t('agentMcp.token.regenerated'))
  } catch (error) {
    console.error('Failed to regenerate MCP token:', error)
    ElMessage.error(t('agentMcp.token.regenerateFailed'))
    return
  } finally {
    regenerating.value = false
  }

  try {
    await ElMessageBox.confirm(t('agentMcp.token.rewritePrompt'), t('agentMcp.token.rewriteTitle'), {
      type: 'info',
      confirmButtonText: t('agentMcp.token.goRewrite'),
      cancelButtonText: t('agentMcp.token.later')
    })
    scrollToClientConfig()
  } catch {
    // 用户选择稍后处理；客户端配置区域会继续显示提示
  }
}

const handleProtectChange = async (value: string | number | boolean) => {
  const enabled = Boolean(value)
  if (!enabled) {
    try {
      await ElMessageBox.confirm(t('agentMcp.protect.offConfirm'), t('agentMcp.protect.offTitle'), {
        type: 'warning',
        confirmButtonText: t('agentMcp.protect.offButton'),
        cancelButtonText: t('agentMcp.permission.cancel')
      })
    } catch {
      return
    }
  }

  const setProtect = window.electronAPI?.mcp?.setProtectSecrets
  if (!setProtect) return
  protectLoading.value = true
  try {
    const result = await setProtect(enabled)
    if (!result?.success) {
      ElMessage.error(result?.error || t('agentMcp.protect.failed'))
      return
    }
    status.value = { ...status.value, protectSecrets: enabled }
    ElMessage.success(enabled ? t('agentMcp.protect.enabled') : t('agentMcp.protect.disabled'))
  } catch (error) {
    console.error('Failed to update MCP secret protection:', error)
    ElMessage.error(t('agentMcp.protect.failed'))
  } finally {
    protectLoading.value = false
    await loadStatus()
  }
}

const openAuditLog = () => {
  appStore.activeView = 'logs'
}

const updateTicker = () => {
  const needsTicker = status.value.permissionMode === 'execute' && !!status.value.executeUntil
  if (needsTicker && !ticker) {
    now.value = Date.now()
    ticker = setInterval(() => {
      now.value = Date.now()
    }, 1000)
  } else if (!needsTicker && ticker) {
    clearInterval(ticker)
    ticker = undefined
  }
}

watch(() => [status.value.permissionMode, status.value.executeUntil], updateTicker)

watch(expandedPanels, (panels) => {
  // 活动面板首次展开时才加载，避免设置页打开就请求
  if (panels.includes('activity')) activityMounted.value = true
})

onMounted(() => {
  void loadStatus()
  unsubscribeStatus = window.electronAPI?.mcp?.onStatusChange?.((next) => applyStatus(next))
})

onBeforeUnmount(() => {
  unsubscribeStatus?.()
  if (ticker) clearInterval(ticker)
})

defineExpose({ reload: loadStatus })
</script>

<style scoped>
.mcp-notice {
  margin-bottom: var(--spacing-lg);
}

.mcp-section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--spacing-md);
  margin-bottom: var(--spacing-lg);
  padding-bottom: var(--spacing-md);
  border-bottom: 1px solid var(--border-light);
}

.mcp-section-header h3 {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
  font-size: var(--text-lg);
  font-weight: 600;
  color: var(--text-primary);
}

.mcp-section-header .el-button {
  flex-shrink: 0;
}

.form-hint {
  color: var(--text-tertiary);
  font-size: var(--text-sm);
}

.mcp-status-area,
.mcp-permission-field,
.mcp-protect-field {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.mcp-protect-field {
  flex-wrap: nowrap;
  width: min(760px, 100%);
}

.mcp-protect-field .form-hint {
  line-height: 1.5;
}

.mcp-pending {
  color: var(--warning-color);
  font-weight: 600;
}

.mcp-inline-alert {
  width: min(760px, 100%);
  margin: calc(-1 * var(--spacing-sm)) 0 var(--spacing-lg);
}

.mcp-execute-timer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-top: 6px;
}

.mcp-inline-field {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--spacing-sm);
  width: min(760px, 100%);
}

.mcp-inline-field .el-input {
  min-width: 0;
  flex: 1;
}

.mcp-port-input {
  width: 140px;
}

.mcp-field-error {
  width: 100%;
  margin-top: 4px;
  color: var(--danger-color, #f56c6c);
  font-size: var(--text-sm);
  line-height: 1.4;
}

.mcp-client-item {
  align-items: flex-start !important;
}

.mcp-client-item :deep(.el-form-item__content) {
  min-width: 0;
}

.mcp-port-item :deep(.el-form-item__content) {
  flex-wrap: wrap;
}

.mcp-client-anchor {
  width: 100%;
  min-width: 0;
  scroll-margin-top: 16px;
}

.mcp-activity-collapse {
  max-width: 960px;
  margin-bottom: var(--spacing-lg);
}

.mcp-safety-list {
  max-width: 760px;
  padding: var(--spacing-md) var(--spacing-lg);
  background: var(--bg-secondary);
  border: 1px solid var(--border-light);
  color: var(--text-secondary);
  line-height: 1.7;
}

.mcp-safety-list strong {
  color: var(--text-primary);
}

.mcp-safety-list ul {
  margin: var(--spacing-xs) 0 0;
  padding-left: var(--spacing-lg);
}

.mcp-risk-list {
  margin: 4px 0 0;
  padding-left: 18px;
  line-height: 1.6;
}

.mcp-duration-field {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-top: 16px;
}

@media (max-width: 640px) {
  .mcp-section-header {
    align-items: flex-start;
  }

  .mcp-protect-field {
    flex-wrap: wrap;
  }
}
</style>
