<template>
  <el-dialog
    :model-value="!!request"
    :title="request?.tool === 'execute_command' ? t('agentMcp.approval.titleExecute') : t('agentMcp.approval.titleWrite')"
    width="760px"
    top="6vh"
    append-to-body
    class="mcp-approval-dialog"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    @update:model-value="(visible: boolean) => !visible && deny()"
    @opened="focusDeny"
  >
    <div v-if="request" class="mcp-approval">
      <div class="mcp-approval-countdown">
        <el-progress
          :percentage="progressPercent"
          :show-text="false"
          :stroke-width="4"
          :status="secondsLeft <= 15 ? 'exception' : undefined"
        />
        <div class="mcp-approval-countdown-text">
          <span class="mcp-countdown">{{ t('agentMcp.approval.countdown', { seconds: secondsLeft }) }}</span>
          <span v-if="othersWaiting > 0" class="mcp-queue">
            {{ t('agentMcp.approval.queue', { count: othersWaiting }) }}
          </span>
        </div>
      </div>

      <dl class="mcp-approval-meta">
        <dt>{{ t('agentMcp.approval.client') }}</dt>
        <dd>{{ request.clientName || t('agentMcp.approval.unknownClient') }}</dd>
        <dt>{{ t('agentMcp.approval.target') }}</dt>
        <dd>
          <template v-if="request.target">
            <strong>{{ request.target.sessionName || t('agentMcp.approval.unnamedSession') }}</strong>
            <code>
              {{ request.target.username }}@{{ request.target.host }}:{{ request.target.port }}
            </code>
          </template>
          <span v-else>{{ t('agentMcp.approval.sessionFallback', { id: request.connectionId }) }}</span>
        </dd>
        <dt>{{ t('agentMcp.approval.tool') }}</dt>
        <dd><code>{{ request.tool }}</code></dd>
      </dl>

      <el-alert
        v-if="request.dangers?.length"
        type="error"
        :closable="false"
        show-icon
        class="mcp-approval-dangers"
        :title="t('agentMcp.approval.dangers')"
      >
        <ul>
          <li v-for="(item, index) in request.dangers" :key="index">{{ item }}</li>
        </ul>
      </el-alert>
      <el-alert
        v-if="allWarnings.length"
        type="warning"
        :closable="false"
        show-icon
        class="mcp-approval-warnings"
        :title="t('agentMcp.approval.warnings')"
      >
        <ul>
          <li v-for="(item, index) in allWarnings" :key="index">{{ item }}</li>
        </ul>
      </el-alert>

      <pre v-if="request.summary && request.summary !== request.content" class="mcp-approval-summary">{{
        request.summary
      }}</pre>

      <template v-if="request.tool === 'write_remote_file'">
        <el-tabs v-model="contentTab" class="mcp-approval-tabs">
          <el-tab-pane :label="t('agentMcp.approval.diff')" name="diff">
            <div class="mcp-diff-notes">
              <span v-if="isNewFile">{{ t('agentMcp.approval.newFile') }}</span>
              <span v-else-if="diff">
                {{ t('agentMcp.approval.diffStats', { added: diff.added, removed: diff.removed }) }}
              </span>
              <span v-if="request.previousContentTruncated" class="mcp-diff-warn">
                {{ t('agentMcp.approval.truncated') }}
              </span>
              <span v-if="diff?.tooLarge" class="mcp-diff-warn">{{ t('agentMcp.approval.tooLarge') }}</span>
            </div>
            <div v-if="diff && diff.added === 0 && diff.removed === 0" class="mcp-diff-empty">
              {{ t('agentMcp.approval.noChanges') }}
            </div>
            <div v-else class="mcp-code-view mcp-diff-view">
              <div
                v-for="(row, index) in diffRows"
                :key="index"
                class="mcp-code-line"
                :class="`is-${row.type}`"
              >
                <template v-if="row.type === 'skip'">
                  <span class="mcp-line-no"></span>
                  <span class="mcp-line-no"></span>
                  <span class="mcp-line-text mcp-line-skip">
                    {{ t('agentMcp.approval.skipped', { count: row.count }) }}
                  </span>
                </template>
                <template v-else>
                  <span class="mcp-line-no">{{ row.oldNo ?? '' }}</span>
                  <span class="mcp-line-no">{{ row.newNo ?? '' }}</span>
                  <span class="mcp-line-sign">{{ row.type === 'add' ? '+' : row.type === 'remove' ? '-' : ' ' }}</span>
                  <span class="mcp-line-text"><template
                      v-for="(segment, segIndex) in splitInvisibleSegments(row.text)"
                      :key="segIndex"
                      ><mark v-if="segment.marker" class="mcp-invisible">{{ segment.text }}</mark
                      ><template v-else>{{ segment.text }}</template></template
                    ></span>
                </template>
              </div>
              <div v-if="diffRowsLimited" class="mcp-code-line mcp-line-skip">
                {{ t('agentMcp.approval.rowsLimited', { count: MAX_RENDER_ROWS }) }}
              </div>
            </div>
          </el-tab-pane>
          <el-tab-pane :label="t('agentMcp.approval.fullContent')" name="full">
            <div class="mcp-code-view">
              <div v-for="line in contentLines" :key="line.no" class="mcp-code-line">
                <span class="mcp-line-no">{{ line.no }}</span>
                <span class="mcp-line-text"><template
                    v-for="(segment, segIndex) in line.segments"
                    :key="segIndex"
                    ><mark v-if="segment.marker" class="mcp-invisible">{{ segment.text }}</mark
                    ><template v-else>{{ segment.text }}</template></template
                  ></span>
              </div>
              <div v-if="contentLinesLimited" class="mcp-code-line mcp-line-skip">
                {{ t('agentMcp.approval.rowsLimited', { count: MAX_RENDER_ROWS }) }}
              </div>
            </div>
          </el-tab-pane>
        </el-tabs>
      </template>
      <template v-else>
        <div class="mcp-approval-label">{{ t('agentMcp.approval.command') }}</div>
        <div class="mcp-code-view mcp-command-view">
          <div v-for="line in contentLines" :key="line.no" class="mcp-code-line">
            <span class="mcp-line-no">{{ line.no }}</span>
            <span class="mcp-line-text"><template
                v-for="(segment, segIndex) in line.segments"
                :key="segIndex"
                ><mark v-if="segment.marker" class="mcp-invisible">{{ segment.text }}</mark
                ><template v-else>{{ segment.text }}</template></template
              ></span>
          </div>
        </div>
      </template>

      <div class="mcp-approval-options">
        <el-checkbox v-model="rememberForSession" class="mcp-remember">
          {{ t('agentMcp.approval.remember') }}
        </el-checkbox>
        <el-input
          v-model="denyReason"
          size="small"
          class="mcp-deny-reason"
          maxlength="500"
          :placeholder="t('agentMcp.approval.reasonPlaceholder')"
          @keydown.enter.prevent.stop
        />
      </div>
    </div>

    <template #footer>
      <el-button ref="denyButtonRef" class="mcp-deny" @click="deny">
        {{ t('agentMcp.approval.deny') }}
      </el-button>
      <el-button
        type="warning"
        class="mcp-allow"
        :disabled="!allowReady"
        @click="allow"
        @keydown.enter.prevent.stop
      >
        {{ allowReady ? t('agentMcp.approval.allow') : t('agentMcp.approval.allowWait', { seconds: allowWaitSeconds }) }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { McpApprovalDecisionOptions, McpApprovalRequest } from '@/types/mcp'
import { collapseDiffContext, diffLines, type DiffDisplayRow } from '@/utils/line-diff'
import { splitInvisibleSegments, visualizeInvisible } from '@/utils/invisible-chars'

/** 允许按钮在弹窗出现后延迟可用，防止误触 */
const ALLOW_DELAY_MS = 1500
const MAX_RENDER_ROWS = 2000
/** 超过这个大小不做逐行 LCS（仍显示整体替换） */
const MAX_DIFF_CHARS = 400_000

const props = withDefaults(
  defineProps<{
    request: McpApprovalRequest | null
    /** 本地队列长度（含当前） */
    localQueueLength?: number
    /** 主进程报告的待确认总数 */
    pendingApprovals?: number
  }>(),
  { localQueueLength: 0, pendingApprovals: 0 }
)

const emit = defineEmits<{
  (event: 'decide', approved: boolean, options: McpApprovalDecisionOptions): void
}>()

const { t } = useI18n()

const now = ref(Date.now())
const shownAt = ref(Date.now())
const rememberForSession = ref(false)
const denyReason = ref('')
const contentTab = ref<'diff' | 'full'>('diff')
const denyButtonRef = ref<{ $el?: HTMLElement } | null>(null)
let ticker: ReturnType<typeof setInterval> | undefined

const parseTime = (value: string | undefined, fallback: number) => {
  const time = value ? new Date(value).getTime() : NaN
  return Number.isFinite(time) ? time : fallback
}

const expiresAt = computed(() => parseTime(props.request?.expiresAt, shownAt.value + 120_000))
const requestedAt = computed(() => parseTime(props.request?.requestedAt, shownAt.value))
const secondsLeft = computed(() => Math.max(0, Math.ceil((expiresAt.value - now.value) / 1000)))
const progressPercent = computed(() => {
  const total = Math.max(1, expiresAt.value - requestedAt.value)
  return Math.min(100, Math.max(0, ((expiresAt.value - now.value) / total) * 100))
})

const allowRemainingMs = computed(() => Math.max(0, shownAt.value + ALLOW_DELAY_MS - now.value))
const allowReady = computed(() => allowRemainingMs.value <= 0)
const allowWaitSeconds = computed(() => (allowRemainingMs.value / 1000).toFixed(1))

const othersWaiting = computed(() => {
  const total = Math.max(
    props.localQueueLength || 0,
    props.request?.queueLength || 0,
    props.pendingApprovals || 0
  )
  return Math.max(0, total - 1)
})

const invisibleCount = computed(() =>
  props.request ? visualizeInvisible(props.request.content || '').count : 0
)

const allWarnings = computed(() => {
  const list = [...(props.request?.warnings || [])]
  if (invisibleCount.value > 0) {
    list.push(t('agentMcp.approval.invisible', { count: invisibleCount.value }))
  }
  return list
})

const splitContentLines = (text: string) => text.split(/\r?\n/)

const allContentLines = computed(() => splitContentLines(props.request?.content || ''))
const contentLinesLimited = computed(() => allContentLines.value.length > MAX_RENDER_ROWS)
const contentLines = computed(() =>
  allContentLines.value.slice(0, MAX_RENDER_ROWS).map((text, index) => ({
    no: index + 1,
    segments: splitInvisibleSegments(text)
  }))
)

const isNewFile = computed(
  () => props.request?.tool === 'write_remote_file' && props.request.previousContent === undefined
)

const diff = computed(() => {
  const request = props.request
  if (!request || request.tool !== 'write_remote_file') return null
  const previous = request.previousContent ?? ''
  const content = request.content || ''
  const huge = previous.length + content.length > MAX_DIFF_CHARS
  return diffLines(previous, content, huge ? { maxCells: 0 } : {})
})

const allDiffRows = computed<DiffDisplayRow[]>(() => {
  if (!diff.value) return []
  return isNewFile.value ? diff.value.lines : collapseDiffContext(diff.value.lines, 3)
})
const diffRowsLimited = computed(() => allDiffRows.value.length > MAX_RENDER_ROWS)
const diffRows = computed(() => allDiffRows.value.slice(0, MAX_RENDER_ROWS))

const focusDeny = () => {
  void nextTick(() => {
    const el = denyButtonRef.value?.$el
    if (el && typeof el.focus === 'function') el.focus()
  })
}

const startTicker = () => {
  if (ticker) return
  ticker = setInterval(() => {
    now.value = Date.now()
  }, 100)
}

const stopTicker = () => {
  if (ticker) clearInterval(ticker)
  ticker = undefined
}

const decide = (approved: boolean) => {
  if (!props.request) return
  const options: McpApprovalDecisionOptions = {}
  if (rememberForSession.value) options.rememberForSession = true
  const reason = denyReason.value.trim()
  if (!approved && reason) options.reason = reason
  emit('decide', approved, options)
}

const deny = () => decide(false)

const allow = () => {
  // 双保险：按钮禁用期间即使收到点击也不允许
  now.value = Date.now()
  if (!allowReady.value) return
  decide(true)
}

const handleKeydown = (event: KeyboardEvent) => {
  if (!props.request) return
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    deny()
  }
}

watch(
  () => props.request?.approvalId,
  (id) => {
    shownAt.value = Date.now()
    now.value = shownAt.value
    rememberForSession.value = false
    denyReason.value = ''
    contentTab.value = 'diff'
    if (id) {
      startTicker()
      focusDeny()
    } else {
      stopTicker()
    }
  },
  { immediate: true }
)

onMounted(() => {
  document.addEventListener('keydown', handleKeydown, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', handleKeydown, true)
  stopTicker()
})
</script>

<style scoped>
.mcp-approval {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.mcp-approval-countdown-text {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-top: 4px;
  color: var(--text-secondary);
  font-size: 12px;
}

.mcp-queue {
  color: var(--warning-color, #e6a23c);
  font-weight: 600;
}

.mcp-approval-meta {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 4px 12px;
  margin: 0;
  font-size: 13px;
}

.mcp-approval-meta dt {
  color: var(--text-secondary);
}

.mcp-approval-meta dd {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  margin: 0;
  color: var(--text-primary);
}

.mcp-approval-meta code {
  font-family: var(--font-mono, monospace);
  color: var(--text-secondary);
}

.mcp-approval-dangers ul,
.mcp-approval-warnings ul {
  margin: 4px 0 0;
  padding-left: 18px;
}

.mcp-approval-dangers :deep(.el-alert__title) {
  font-weight: 700;
}

.mcp-approval-summary {
  margin: 0;
  max-height: 120px;
  padding: 8px 10px;
  overflow: auto;
  border-radius: 6px;
  background: var(--bg-secondary, rgba(127, 127, 127, 0.12));
  font-family: var(--font-mono, monospace);
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-all;
}

.mcp-approval-label,
.mcp-diff-notes {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  color: var(--text-secondary);
  font-size: 12px;
}

.mcp-diff-notes {
  margin-bottom: 6px;
}

.mcp-diff-warn {
  color: var(--warning-color, #e6a23c);
}

.mcp-diff-empty {
  padding: 8px 0;
  color: var(--text-tertiary);
  font-size: 12px;
}

.mcp-approval-tabs :deep(.el-tabs__header) {
  margin-bottom: 6px;
}

.mcp-code-view {
  max-height: 340px;
  overflow: auto;
  border: 1px solid var(--border-light, rgba(127, 127, 127, 0.25));
  border-radius: 6px;
  background: var(--bg-secondary, rgba(127, 127, 127, 0.12));
  font-family: var(--font-mono, monospace);
  font-size: 12px;
  line-height: 1.55;
}

.mcp-command-view {
  max-height: 260px;
}

.mcp-code-line {
  display: flex;
  min-width: max-content;
}

.mcp-code-line.is-add {
  background: rgba(103, 194, 58, 0.16);
}

.mcp-code-line.is-remove {
  background: rgba(245, 108, 108, 0.16);
}

.mcp-line-no {
  flex: 0 0 auto;
  min-width: 3.2em;
  padding: 0 8px 0 4px;
  color: var(--text-tertiary);
  text-align: right;
  user-select: none;
  border-right: 1px solid var(--border-light, rgba(127, 127, 127, 0.25));
}

.mcp-line-sign {
  flex: 0 0 auto;
  width: 1.4em;
  text-align: center;
  user-select: none;
}

.mcp-line-text {
  padding: 0 8px;
  white-space: pre;
}

.mcp-line-skip {
  padding: 2px 8px;
  color: var(--text-tertiary);
  font-style: italic;
}

.mcp-invisible {
  margin: 0 1px;
  padding: 0 2px;
  border-radius: 3px;
  background: rgba(245, 108, 108, 0.85);
  color: #fff;
  font-size: 11px;
}

.mcp-approval-options {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
}

.mcp-deny-reason {
  flex: 1;
  min-width: 220px;
}
</style>
