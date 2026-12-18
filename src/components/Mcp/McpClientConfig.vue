<template>
  <div class="mcp-client-config">
    <el-alert
      v-if="tokenChanged"
      type="warning"
      :closable="false"
      show-icon
      class="mcp-client-alert"
      :title="t('agentMcp.client.tokenChanged')"
    />

    <div class="mcp-client-toolbar">
      <el-button size="small" text class="mcp-token-toggle" @click="tokenVisible = !tokenVisible">
        {{ tokenVisible ? t('agentMcp.client.hideToken') : t('agentMcp.client.showToken') }}
      </el-button>
    </div>

    <el-tabs v-model="activeClient" class="mcp-client-tabs">
      <el-tab-pane
        v-for="client in clientKinds"
        :key="client"
        :label="clientLabels[client]"
        :name="client"
      >
        <div v-if="loading && !snippets" class="mcp-client-empty">
          {{ t('agentMcp.client.loading') }}
        </div>
        <div v-else-if="!snippets" class="mcp-client-empty">
          {{ loadError || t('agentMcp.client.loadFailed') }}
        </div>
        <div v-else-if="snippets[client]" class="mcp-client-body" :data-client="client">
          <div v-if="snippets[client].command" class="mcp-client-block">
            <div class="mcp-client-block-header">
              <span>{{ t('agentMcp.client.command') }}</span>
              <el-button
                size="small"
                class="copy-command"
                @click="copyText(snippets[client].command || '')"
              >
                {{ t('agentMcp.client.copy') }}
              </el-button>
            </div>
            <pre class="mcp-code">{{ mask(snippets[client].command || '') }}</pre>
          </div>

          <div v-if="snippets[client].envCommand" class="mcp-client-block">
            <div class="mcp-client-block-header">
              <span>{{ t('agentMcp.client.envCommand') }}</span>
              <el-button
                size="small"
                class="copy-env"
                @click="copyText(snippets[client].envCommand || '')"
              >
                {{ t('agentMcp.client.copy') }}
              </el-button>
            </div>
            <pre class="mcp-code">{{ mask(snippets[client].envCommand || '') }}</pre>
          </div>

          <div class="mcp-client-block">
            <div class="mcp-client-block-header">
              <span>
                {{ t('agentMcp.client.config') }}
                <code class="mcp-client-path">{{ snippets[client].path }}</code>
                <el-tag size="small" effect="plain">{{ snippets[client].language }}</el-tag>
              </span>
              <el-button
                size="small"
                class="copy-config"
                @click="copyText(snippets[client].config)"
              >
                {{ t('agentMcp.client.copy') }}
              </el-button>
            </div>
            <pre class="mcp-code mcp-code-config">{{ mask(snippets[client].config) }}</pre>
          </div>

          <ul v-if="snippets[client].notes?.length" class="mcp-client-notes">
            <li v-for="(note, index) in snippets[client].notes" :key="index">{{ note }}</li>
          </ul>

          <div class="mcp-client-actions">
            <el-button
              type="primary"
              class="write-config"
              :loading="writing === client"
              @click="previewWrite(client)"
            >
              {{ t('agentMcp.client.write') }}
            </el-button>
            <span class="mcp-client-hint">{{ t('agentMcp.client.restartHint') }}</span>
          </div>

          <el-alert
            v-if="lastWrite && lastWrite.client === client"
            type="success"
            :closable="false"
            show-icon
            class="mcp-client-result"
          >
            <template #title>
              {{
                lastWrite.result.updated
                  ? t('agentMcp.client.updatedExisting')
                  : t('agentMcp.client.addedNew')
              }}
            </template>
            <div>{{ t('agentMcp.client.writtenPath', { path: lastWrite.result.path }) }}</div>
            <div v-if="lastWrite.result.backupPath">
              {{ t('agentMcp.client.backupPath', { path: lastWrite.result.backupPath }) }}
            </div>
          </el-alert>
        </div>
      </el-tab-pane>

      <el-tab-pane :label="t('agentMcp.client.generic')" name="generic">
        <div v-if="snippets" class="mcp-client-body" data-client="generic">
          <div class="mcp-client-block">
            <div class="mcp-client-block-header">
              <span>{{ t('agentMcp.client.url') }}</span>
              <el-button size="small" @click="copyText(snippets.generic.endpoint)">
                {{ t('agentMcp.client.copy') }}
              </el-button>
            </div>
            <pre class="mcp-code">{{ snippets.generic.endpoint }}</pre>
          </div>
          <div class="mcp-client-block">
            <div class="mcp-client-block-header">
              <span>{{ t('agentMcp.client.header') }}</span>
              <el-button
                size="small"
                class="copy-header"
                @click="copyText(snippets.generic.header)"
              >
                {{ t('agentMcp.client.copy') }}
              </el-button>
            </div>
            <pre class="mcp-code">{{ mask(snippets.generic.header) }}</pre>
          </div>
        </div>
        <div v-else class="mcp-client-empty">
          {{ loadError || t('agentMcp.client.loadFailed') }}
        </div>
      </el-tab-pane>
    </el-tabs>

    <el-dialog
      v-model="previewVisible"
      :title="t('agentMcp.client.writeTitle', { client: previewClient ? clientLabels[previewClient] : '' })"
      width="720px"
      append-to-body
      :close-on-click-modal="false"
    >
      <div v-if="previewResult" class="mcp-write-preview">
        <p>{{ t('agentMcp.client.writeHint') }}</p>
        <code class="mcp-client-path">{{ previewResult.path }}</code>
        <pre class="mcp-code mcp-code-preview">{{ mask(previewResult.preview) }}</pre>
      </div>
      <template #footer>
        <el-button @click="previewVisible = false">{{ t('agentMcp.client.cancel') }}</el-button>
        <el-button
          type="primary"
          class="confirm-write"
          :loading="!!writing"
          @click="confirmWrite"
        >
          {{ t('agentMcp.client.writeConfirm') }}
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import type { McpClientKind, McpClientSnippets, McpWriteClientConfigResult } from '@/types/mcp'

const props = withDefaults(
  defineProps<{
    token?: string
    endpoint?: string
    tokenChanged?: boolean
  }>(),
  { token: '', endpoint: '', tokenChanged: false }
)

const emit = defineEmits<{
  (event: 'written', client: McpClientKind, result: McpWriteClientConfigResult): void
}>()

const { t } = useI18n()

const clientKinds: McpClientKind[] = ['claude', 'codex', 'cursor']
const clientLabels: Record<McpClientKind, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor'
}

const activeClient = ref<McpClientKind | 'generic'>('claude')
const snippets = ref<McpClientSnippets | null>(null)
const loading = ref(false)
const loadError = ref('')
const tokenVisible = ref(false)
const writing = ref<McpClientKind | ''>('')
const previewVisible = ref(false)
const previewClient = ref<McpClientKind | null>(null)
const previewResult = ref<McpWriteClientConfigResult | null>(null)
const lastWrite = ref<{ client: McpClientKind; result: McpWriteClientConfigResult } | null>(null)

/** 显示时遮盖令牌；复制时始终使用原文 */
const maskToken = (token: string) => {
  if (token.length <= 8) return '*'.repeat(token.length)
  return `${token.slice(0, 4)}${'*'.repeat(Math.min(24, token.length - 8))}${token.slice(-4)}`
}

const mask = (text: string) => {
  if (tokenVisible.value || !props.token || !text) return text
  return text.split(props.token).join(maskToken(props.token))
}

const load = async () => {
  const getSnippets = window.electronAPI?.mcp?.getClientSnippets
  if (!getSnippets) {
    loadError.value = t('agentMcp.client.loadFailed')
    return
  }
  loading.value = true
  try {
    const result = await getSnippets()
    if (result?.success && result.data) {
      snippets.value = result.data
      loadError.value = ''
    } else {
      loadError.value = result?.error || t('agentMcp.client.loadFailed')
    }
  } catch (error: any) {
    loadError.value = error?.message || t('agentMcp.client.loadFailed')
  } finally {
    loading.value = false
  }
}

const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text)
    const sensitive = !!props.token && text.includes(props.token)
    ElMessage.success(sensitive ? t('agentMcp.client.copiedSensitive') : t('agentMcp.client.copied'))
  } catch (error) {
    console.error('Failed to copy MCP client configuration:', error)
    ElMessage.error(t('agentMcp.client.copyFailed'))
  }
}

const previewWrite = async (client: McpClientKind) => {
  const write = window.electronAPI?.mcp?.writeClientConfig
  if (!write) return
  writing.value = client
  try {
    const result = await write(client, { dryRun: true })
    if (!result?.success || !result.data) {
      ElMessage.error(result?.error || t('agentMcp.client.writeFailed'))
      return
    }
    previewClient.value = client
    previewResult.value = result.data
    previewVisible.value = true
  } catch (error: any) {
    ElMessage.error(error?.message || t('agentMcp.client.writeFailed'))
  } finally {
    writing.value = ''
  }
}

const confirmWrite = async () => {
  const client = previewClient.value
  const write = window.electronAPI?.mcp?.writeClientConfig
  if (!client || !write) return
  writing.value = client
  try {
    const result = await write(client)
    if (!result?.success || !result.data) {
      ElMessage.error(result?.error || t('agentMcp.client.writeFailed'))
      return
    }
    lastWrite.value = { client, result: result.data }
    previewVisible.value = false
    ElMessage.success(t('agentMcp.client.writtenPath', { path: result.data.path }))
    emit('written', client, result.data)
  } catch (error: any) {
    ElMessage.error(error?.message || t('agentMcp.client.writeFailed'))
  } finally {
    writing.value = ''
  }
}

watch(
  () => [props.token, props.endpoint],
  () => {
    void load()
  }
)

onMounted(() => {
  void load()
})

defineExpose({ reload: load, previewWrite })
</script>

<style scoped>
.mcp-client-config {
  width: min(760px, 100%);
  min-width: 0;
}

.mcp-client-alert {
  margin-bottom: var(--spacing-sm, 8px);
}

.mcp-client-toolbar {
  display: flex;
  justify-content: flex-end;
  margin-bottom: -32px;
  position: relative;
  z-index: 1;
}

.mcp-client-tabs :deep(.el-tabs__header) {
  margin-bottom: var(--spacing-sm, 8px);
  padding-right: 96px;
}

.mcp-client-body {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-sm, 8px);
  min-width: 0;
}

.mcp-client-block {
  min-width: 0;
}

.mcp-client-block-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--spacing-sm, 8px);
  margin-bottom: 4px;
  color: var(--text-secondary);
  font-size: var(--text-sm, 12px);
}

.mcp-client-block-header > span {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.mcp-client-path {
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--bg-tertiary, rgba(127, 127, 127, 0.12));
  color: var(--text-primary);
  font-family: var(--font-mono, monospace);
  font-size: 12px;
  word-break: break-all;
}

.mcp-code {
  margin: 0;
  padding: 10px 12px;
  overflow: auto;
  border: 1px solid var(--border-light);
  border-radius: 6px;
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-family: var(--font-mono, monospace);
  font-size: 12px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-all;
}

.mcp-code-config {
  max-height: 260px;
}

.mcp-code-preview {
  max-height: 52vh;
  margin-top: 8px;
}

.mcp-client-notes {
  margin: 0;
  padding-left: 18px;
  color: var(--text-secondary);
  font-size: var(--text-sm, 12px);
  line-height: 1.7;
}

.mcp-client-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--spacing-sm, 8px);
}

.mcp-client-hint {
  color: var(--text-tertiary);
  font-size: var(--text-sm, 12px);
}

.mcp-client-empty {
  padding: 16px 0;
  color: var(--text-tertiary);
  font-size: var(--text-sm, 12px);
}

.mcp-write-preview p {
  margin: 0 0 6px;
  color: var(--text-secondary);
}
</style>
