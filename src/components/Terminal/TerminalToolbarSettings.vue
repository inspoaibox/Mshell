<template>
  <div class="toolbar-settings">
    <div class="settings-head">
      <span class="settings-title">{{ t('toolbar.settingsTitle') }}</span>
      <span class="settings-hint">{{ t('toolbar.dragHint') }}</span>
    </div>
    <ul class="settings-list" role="list">
      <li
        v-for="(id, index) in toolbarConfig.order"
        :key="id"
        class="settings-row"
        :class="{ 'drag-over': dragOverIndex === index, dragging: draggingId === id }"
        draggable="true"
        @dragstart="onDragStart($event, id)"
        @dragover.prevent="dragOverIndex = index"
        @dragleave="dragOverIndex === index && (dragOverIndex = -1)"
        @drop.prevent="onDrop(index)"
        @dragend="resetDrag"
      >
        <el-icon class="drag-handle" :aria-hidden="true"><Rank /></el-icon>
        <el-checkbox
          size="small"
          :model-value="!toolbarConfig.hidden.includes(id)"
          @update:model-value="toolbarActions.setVisible(id, Boolean($event))"
        >
          {{ t(TOOLBAR_TOOLS[id].labelKey) }}
        </el-checkbox>
        <kbd v-if="toolbarConfig.shortcuts && formatToolShortcut(id)" class="shortcut">{{
          formatToolShortcut(id)
        }}</kbd>
        <span class="move-buttons">
          <button
            type="button"
            :disabled="index === 0"
            :aria-label="t('toolbar.moveUp')"
            @click="toolbarActions.move(id, index - 1)"
          >
            ↑
          </button>
          <button
            type="button"
            :disabled="index === toolbarConfig.order.length - 1"
            :aria-label="t('toolbar.moveDown')"
            @click="toolbarActions.move(id, index + 1)"
          >
            ↓
          </button>
        </span>
      </li>
    </ul>
    <div class="settings-switches">
      <label>
        <span>{{ t('toolbar.badgesSwitch') }}</span>
        <el-switch
          size="small"
          :model-value="toolbarConfig.badges"
          @update:model-value="toolbarActions.setBadges(Boolean($event))"
        />
      </label>
      <p>{{ t('toolbar.badgesHint') }}</p>
      <label>
        <span>{{ t('toolbar.shortcutsSwitch') }}</span>
        <el-switch
          size="small"
          :model-value="toolbarConfig.shortcuts"
          @update:model-value="toolbarActions.setShortcuts(Boolean($event))"
        />
      </label>
    </div>
    <div class="settings-actions">
      <el-button size="small" :disabled="!toolbarConfig.hidden.length" @click="toolbarActions.showAll()">
        {{ t('toolbar.showAll') }}
      </el-button>
      <el-button size="small" @click="toolbarActions.reset()">{{ t('toolbar.reset') }}</el-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { Rank } from '@element-plus/icons-vue'
import { useLocale } from '@/composables/useLocale'
import {
  TOOLBAR_TOOLS,
  formatToolShortcut,
  toolbarActions,
  toolbarConfig,
  type ToolbarToolId
} from '@/utils/terminal-toolbar'

const { t } = useLocale()
const draggingId = ref<ToolbarToolId | ''>('')
const dragOverIndex = ref(-1)

const onDragStart = (event: DragEvent, id: ToolbarToolId) => {
  draggingId.value = id
  event.dataTransfer?.setData('text/plain', id)
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
}

// 放到目标项之前；向下拖动时目标位置会因移除自身而前移一位
const onDrop = (index: number) => {
  const id = draggingId.value
  if (id) {
    const from = toolbarConfig.order.indexOf(id)
    toolbarActions.move(id, from < index ? index - 1 : index)
  }
  resetDrag()
}

const resetDrag = () => {
  draggingId.value = ''
  dragOverIndex.value = -1
}
</script>

<style scoped>
.toolbar-settings {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.settings-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.settings-title {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--text-secondary);
}

.settings-hint,
.settings-switches p {
  margin: 0;
  color: var(--text-tertiary);
  font-size: 11px;
}

.settings-list {
  display: flex;
  flex-direction: column;
  max-height: 320px;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}

.settings-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 26px;
  padding: 0 4px;
  border-top: 2px solid transparent;
  border-radius: 4px;
}

.settings-row:hover {
  background: var(--bg-tertiary);
}

.settings-row.drag-over {
  border-top-color: var(--primary-color);
}

.settings-row.dragging {
  opacity: 0.5;
}

.drag-handle {
  flex: 0 0 auto;
  color: var(--text-tertiary);
  cursor: grab;
}

.settings-row .el-checkbox {
  flex: 1;
  min-width: 0;
  margin-right: 0;
}

.shortcut {
  padding: 0 4px;
  border: 1px solid var(--border-color);
  border-radius: 3px;
  color: var(--text-tertiary);
  font-family: var(--font-mono, monospace);
  font-size: 10px;
  line-height: 16px;
  white-space: nowrap;
}

.move-buttons {
  display: inline-flex;
  visibility: hidden;
}

.settings-row:hover .move-buttons,
.settings-row:focus-within .move-buttons {
  visibility: visible;
}

.move-buttons button {
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 3px;
  color: var(--text-secondary);
  background: transparent;
  cursor: pointer;
}

.move-buttons button:hover:not(:disabled) {
  color: var(--primary-color);
  background: var(--bg-secondary);
}

.move-buttons button:disabled {
  opacity: 0.3;
  cursor: default;
}

.settings-switches {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 8px;
  border-top: 1px solid var(--border-color);
}

.settings-switches label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--text-xs);
  color: var(--text-primary);
}

.settings-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}
</style>
