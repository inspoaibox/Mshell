<template>
  <div class="audit-log-panel">
    <div class="panel-header">
      <h2>{{ t('audit.title') }}</h2>
      <div class="header-actions">
        <el-button :icon="Refresh" @click="loadLogs" :loading="loading">{{ t('common.refresh') }}</el-button>
        <el-button :icon="Delete" type="danger" @click="clearLogs">{{ t('audit.clear') }}</el-button>
      </div>
    </div>

    <div class="filter-bar">
      <el-select
        v-model="filterType"
        :placeholder="t('audit.eventType')"
        clearable
        style="width: 150px"
        @change="handleFilterChange"
      >
        <el-option :label="t('common.all')" value="" />
        <el-option :label="t('audit.types.connection')" value="connection" />
        <el-option :label="t('audit.types.command')" value="command" />
        <el-option :label="t('audit.types.fileTransfer')" value="file_transfer" />
        <el-option :label="t('audit.types.authentication')" value="authentication" />
        <el-option :label="t('agentMcp.auditType')" value="mcp" />
      </el-select>
      <el-select
        v-model="filterLevel"
        :placeholder="t('audit.level')"
        clearable
        style="width: 120px"
        @change="handleFilterChange"
      >
        <el-option :label="t('common.all')" value="" />
        <el-option :label="t('audit.levels.info')" value="info" />
        <el-option :label="t('audit.levels.warning')" value="warning" />
        <el-option :label="t('audit.levels.critical')" value="critical" />
      </el-select>
      <el-date-picker
        v-model="dateRange"
        type="daterange"
        :range-separator="t('audit.to')"
        :start-placeholder="t('audit.startDate')"
        :end-placeholder="t('audit.endDate')"
        value-format="YYYY-MM-DD"
        @change="handleFilterChange"
      />
      <div class="log-count">{{ t('audit.logCount', { count: totalCount }) }}</div>
    </div>

    <div class="panel-content">
      <el-table
        :data="logs"
        style="width: 100%"
        v-loading="loading"
        height="100%"
        @sort-change="handleSortChange"
      >
        <el-table-column prop="timestamp" :label="t('audit.columns.time')" width="180" sortable="custom">
          <template #default="{ row }">
            {{ formatDate(row.timestamp) }}
          </template>
        </el-table-column>
        <el-table-column prop="action" :label="t('audit.columns.action')" width="180">
          <template #default="{ row }">
            <el-tag :type="getActionColor(row.action)" size="small">{{
              getActionLabel(row.action)
            }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="level" :label="t('audit.columns.level')" width="100">
          <template #default="{ row }">
            <el-tag :type="getLevelColor(row.level)" size="small">{{
              getLevelLabel(row.level)
            }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="resource" :label="t('audit.columns.resource')" min-width="200" show-overflow-tooltip />
        <el-table-column prop="success" :label="t('audit.columns.status')" width="80">
          <template #default="{ row }">
            <el-icon :color="row.success ? '#67c23a' : '#f56c6c'">
              <CircleCheck v-if="row.success" />
              <CircleClose v-else />
            </el-icon>
          </template>
        </el-table-column>
        <el-table-column
          prop="errorMessage"
          :label="t('audit.columns.error')"
          min-width="200"
          show-overflow-tooltip
        />
      </el-table>
    </div>

    <div class="panel-footer">
      <el-pagination
        v-model:current-page="currentPage"
        v-model:page-size="pageSize"
        :page-sizes="[50, 100, 200, 500]"
        :total="totalCount"
        layout="total, sizes, prev, pager, next, jumper"
        @size-change="loadLogs"
        @current-change="loadLogs"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Refresh, Delete, CircleCheck, CircleClose } from '@element-plus/icons-vue'
import { useI18n } from 'vue-i18n'
import { useLocale } from '@/composables/useLocale'
import { getAuditActionLabel, isMcpAuditAction, matchesAuditType } from '@/utils/audit-actions'

const { t, locale } = useLocale()
const { te, tm, rt } = useI18n()

const logs = ref<any[]>([])
const loading = ref(false)
const filterType = ref('')
const filterLevel = ref('')
const dateRange = ref<[string, string] | null>(null)
const currentPage = ref(1)
const pageSize = ref(100)
const totalCount = ref(0)
const sortOrder = ref<'ascending' | 'descending'>('descending')

onMounted(() => {
  loadLogs()
})

const handleFilterChange = () => {
  currentPage.value = 1
  loadLogs()
}

const handleSortChange = ({ order }: { order: 'ascending' | 'descending' | null }) => {
  sortOrder.value = order || 'descending'
  loadLogs()
}

const loadLogs = async () => {
  loading.value = true
  try {
    const filters: any = {}
    if (filterLevel.value) filters.level = filterLevel.value
    if (dateRange.value) {
      filters.startDate = dateRange.value[0] + 'T00:00:00.000Z'
      filters.endDate = dateRange.value[1] + 'T23:59:59.999Z'
    }

    const result = await window.electronAPI.auditLog?.query?.(filters)
    if (result?.success) {
      // 主进程不支持按类型过滤，这里按操作前缀在本地过滤
      let allLogs = (result.data || []).filter((log: any) =>
        matchesAuditType(log.action, filterType.value)
      )
      totalCount.value = allLogs.length

      // 排序
      allLogs.sort((a: any, b: any) => {
        const cmp = a.timestamp.localeCompare(b.timestamp)
        return sortOrder.value === 'ascending' ? cmp : -cmp
      })

      // 分页
      const start = (currentPage.value - 1) * pageSize.value
      const end = start + pageSize.value
      logs.value = allLogs.slice(start, end)
    }
  } catch (error) {
    ElMessage.error(t('audit.loadFailed'))
  } finally {
    loading.value = false
  }
}

const clearLogs = async () => {
  try {
    await ElMessageBox.confirm(t('audit.clearConfirm'), t('audit.clearTitle'), {
      type: 'warning'
    })

    const result = await window.electronAPI.auditLog?.clearAll?.()
    if (result?.success) {
      ElMessage.success(t('audit.cleared'))
      loadLogs()
    } else {
      ElMessage.error(result?.error || t('audit.clearFailed'))
    }
  } catch (error: any) {
    if (error !== 'cancel') {
      ElMessage.error(error.message || t('audit.clearFailed'))
    }
  }
}

const formatDate = (date: string) => {
  return new Date(date).toLocaleString(locale.value === 'zh-CN' ? 'zh-CN' : 'en-US')
}

const getActionColor = (action: string) => {
  if (action.startsWith('session.')) return 'primary'
  if (action.startsWith('file.')) return 'warning'
  if (action.startsWith('key.')) return 'danger'
  if (action.startsWith('auth.')) return 'info'
  if (action.startsWith('command.')) return 'success'
  if (isMcpAuditAction(action)) return 'warning'
  return 'info'
}

const getActionLabel = (action: string) => {
  return getAuditActionLabel(action, { t, te, tm, rt })
}

const getLevelColor = (level: string) => {
  const colors: Record<string, string> = {
    info: 'info',
    warning: 'warning',
    critical: 'danger'
  }
  return colors[level] || 'info'
}

const getLevelLabel = (level: string) => {
  return t(`audit.levels.${level}`, level)
}
</script>

<style scoped>
.audit-log-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--bg-primary);
}

.panel-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16px 20px;
  border-bottom: 1px solid var(--border-color);
}

.panel-header h2 {
  margin: 0;
  font-size: var(--text-xl);
}

.header-actions {
  display: flex;
  gap: 10px;
}

.filter-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 20px;
  border-bottom: 1px solid var(--border-color);
  background: var(--bg-secondary);
}

.log-count {
  margin-left: auto;
  font-size: var(--text-md);
  color: var(--text-secondary);
}

.panel-content {
  flex: 1;
  overflow: hidden;
  padding: 0 20px;
}

.panel-footer {
  display: flex;
  justify-content: center;
  padding: 12px 20px;
  border-top: 1px solid var(--border-color);
  background: var(--bg-secondary);
}
</style>
