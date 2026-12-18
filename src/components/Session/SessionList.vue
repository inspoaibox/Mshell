<template>
  <div class="session-list">
    <!-- 头部区域 -->
    <div class="session-list-header">
      <div class="header-top">
        <h2 class="header-title">{{ t('navigation.sessions') }}</h2>
        <el-tooltip content="新建分组" placement="bottom">
          <el-button 
            :icon="FolderAdd" 
            circle 
            size="small"
            @click="showGroupDialog = true"
          />
        </el-tooltip>
      </div>
      
      <div class="search-wrapper">
        <el-input
          v-model="searchQuery"
          placeholder="搜索会话..."
          :prefix-icon="Search"
          clearable
          size="large"
        />
      </div>
    </div>
    
    <!-- 会话列表 -->
    <div class="session-groups-container">
      <el-collapse v-model="activeGroups" class="session-collapse">
        <!-- 分组会话 -->
        <el-collapse-item
          v-for="group in filteredGroups"
          :key="group.id"
          :name="group.id"
          class="group-item"
        >
          <template #title>
            <div 
              class="group-header" 
              @contextmenu.prevent.stop="handleGroupContextMenu(group, $event)"
            >
              <div class="group-info">
                <el-icon class="group-icon"><Folder /></el-icon>
                <span class="group-name">{{ group.name }}</span>
                <el-icon v-if="group.isPinned" class="group-pin" title="已置顶" aria-label="已置顶"><Top /></el-icon>
              </div>
              <el-tag size="small" round>{{ getGroupSessions(group.id).length }}</el-tag>
            </div>
          </template>
          
          <DroppableGroup
            :group-id="group.id"
            :group-name="group.name"
            @drop="handleSessionDropToGroup"
          >
            <div
              class="session-items"
              :style="getSessionItemsStyle(getGroupSessions(group.id).length)"
            >
              <VirtualList
                v-if="getGroupSessions(group.id).length > 0"
                :items="getGroupSessions(group.id)"
                :item-height="sessionItemHeight"
                :buffer="3"
                key-field="id"
                disable-inner-scroll
              >
                <template #default="{ item: session, index }">
                  <DraggableSessionItem
                    :session-id="session.id"
                    :session-data="session"
                    :index="index"
                    @reorder="handleSessionReorder"
                    @move-to-group="handleSessionDropToGroup"
                  >
                    <div
                      class="session-card"
                      @click="handleSessionClick(session)"
                      @contextmenu.prevent="handleContextMenu(session, $event)"
                    >
                      <div class="session-status">
                        <div class="status-dot"></div>
                      </div>
                      
                      <div class="session-icon" :class="{ 'has-flag': !!getRegionFlag(session.region) }">
                        <span 
                          v-if="getRegionFlag(session.region)" 
                          class="session-flag-icon"
                          v-html="getRegionFlag(session.region)"
                          :title="session.region"
                        ></span>
                        <el-icon v-else :size="20"><Connection /></el-icon>
                      </div>
                      
                      <div class="session-content">
                        <div class="session-name-row">
                          <el-tag 
                            v-if="session.type === 'rdp'" 
                            size="small" 
                            type="warning"
                            effect="plain"
                            class="session-type-tag"
                          >RDP</el-tag>
                          <el-tag 
                            v-else-if="session.type === 'vnc'" 
                            size="small" 
                            type="success"
                            effect="plain"
                            class="session-type-tag"
                          >VNC</el-tag>
                          <el-tag
                            v-else-if="session.type === 'ipmi'"
                            size="small"
                            type="danger"
                            effect="plain"
                            class="session-type-tag"
                          >IPMI</el-tag>
                          <span class="session-name">{{ session.name }}</span>
                          <el-icon v-if="session.isPinned" class="session-pin" title="已置顶" aria-label="会话已置顶"><Top /></el-icon>
                        </div>
                        <div class="session-details">
                          <span class="detail-item">
                            <el-icon :size="12"><User /></el-icon>
                            <span class="detail-text">{{ session.username || '-' }}</span>
                          </span>
                          <span class="detail-separator">|</span>
                          <span class="detail-item">
                            <el-icon :size="12"><Monitor /></el-icon>
                            <span class="detail-text">{{ session.host }}:{{ session.port }}</span>
                          </span>
                        </div>
                      </div>
                      
                      <div class="session-actions-wrapper">
                        <div v-if="session.expiryDate" class="expiry-info">
                          <el-tag 
                            :type="getExpiryTagType(session.expiryDate)" 
                            size="small"
                            effect="plain"
                            class="expiry-tag"
                          >
                            {{ getExpiryText(session.expiryDate) }}
                          </el-tag>
                        </div>
                      </div>
                    </div>
                  </DraggableSessionItem>
                </template>
              </VirtualList>
            </div>
          </DroppableGroup>
        </el-collapse-item>
        
        <!-- 未分组会话 -->
        <el-collapse-item 
          name="ungrouped" 
          v-if="ungroupedSessions.length > 0"
          class="group-item"
        >
          <template #title>
            <div class="group-header">
              <div class="group-info">
                <el-icon class="group-icon"><Files /></el-icon>
                <span class="group-name">未分组</span>
              </div>
              <el-tag size="small" round>{{ ungroupedSessions.length }}</el-tag>
            </div>
          </template>
          
          <div
            class="session-items"
            :style="getSessionItemsStyle(ungroupedSessions.length)"
          >
            <VirtualList
              v-if="ungroupedSessions.length > 0"
              :items="ungroupedSessions"
              :item-height="sessionItemHeight"
              :buffer="3"
              key-field="id"
              disable-inner-scroll
            >
              <template #default="{ item: session, index }">
                <DraggableSessionItem
                  :session-id="session.id"
                  :session-data="session"
                  :index="index"
                  @reorder="handleSessionReorder"
                  @move-to-group="handleSessionDropToGroup"
                >
                  <div
                    class="session-card"
                    @click="handleSessionClick(session)"
                    @contextmenu.prevent="handleContextMenu(session, $event)"
                  >
                    <div class="session-status">
                      <div class="status-dot"></div>
                    </div>
                    
                    <div class="session-icon" :class="{ 'has-flag': !!getRegionFlag(session.region) }">
                      <span 
                        v-if="getRegionFlag(session.region)" 
                        class="session-flag-icon"
                        v-html="getRegionFlag(session.region)"
                        :title="session.region"
                      ></span>
                      <el-icon v-else :size="20"><Connection /></el-icon>
                    </div>
                    
                    <div class="session-content">
                      <div class="session-name-row">
                        <el-tag 
                          v-if="session.type === 'rdp'" 
                          size="small" 
                          type="warning"
                          effect="plain"
                          class="session-type-tag"
                        >RDP</el-tag>
                        <el-tag 
                          v-else-if="session.type === 'vnc'" 
                          size="small" 
                          type="success"
                          effect="plain"
                          class="session-type-tag"
                        >VNC</el-tag>
                        <el-tag
                          v-else-if="session.type === 'ipmi'"
                          size="small"
                          type="danger"
                          effect="plain"
                          class="session-type-tag"
                        >IPMI</el-tag>
                        <span class="session-name">{{ session.name }}</span>
                        <el-icon v-if="session.isPinned" class="session-pin" title="已置顶" aria-label="会话已置顶"><Top /></el-icon>
                      </div>
                      <div class="session-details">
                        <span class="detail-item">
                          <el-icon :size="12"><User /></el-icon>
                          <span class="detail-text">{{ session.username || '-' }}</span>
                        </span>
                        <span class="detail-separator">|</span>
                        <span class="detail-item">
                          <el-icon :size="12"><Monitor /></el-icon>
                          <span class="detail-text">{{ session.host }}:{{ session.port }}</span>
                        </span>
                      </div>
                    </div>
                    
                    <div class="session-actions-wrapper">
                      <div v-if="session.expiryDate" class="expiry-info">
                        <el-tag 
                          :type="getExpiryTagType(session.expiryDate)" 
                          size="small"
                          effect="plain"
                          class="expiry-tag"
                        >
                          {{ getExpiryText(session.expiryDate) }}
                        </el-tag>
                      </div>
                    </div>
                  </div>
                </DraggableSessionItem>
              </template>
            </VirtualList>
          </div>
        </el-collapse-item>
      </el-collapse>
      
      <!-- 空状态 -->
      <div v-if="filteredSessions.length === 0" class="empty-state">
        <el-icon :size="64" class="empty-icon"><Connection /></el-icon>
        <p class="empty-text">暂无会话</p>
        <p class="empty-hint">点击右上角按钮创建新会话</p>
      </div>
    </div>
    
    <!-- 新建分组对话框 -->
    <el-dialog 
      v-model="showGroupDialog" 
      title="新建分组" 
      width="420px"
      :close-on-click-modal="false"
    >
      <el-form :model="groupForm" label-width="80px" label-position="top">
        <el-form-item label="分组名称">
          <el-input 
            v-model="groupForm.name" 
            placeholder="例如：生产环境" 
            maxlength="50"
            show-word-limit
          />
        </el-form-item>
        <el-form-item label="描述">
          <el-input 
            v-model="groupForm.description" 
            type="textarea" 
            :rows="3" 
            placeholder="可选，简要描述该分组用途"
            maxlength="200"
            show-word-limit
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showGroupDialog = false">取消</el-button>
        <el-button type="primary" @click="handleCreateGroup">创建</el-button>
      </template>
    </el-dialog>
    
    <!-- 重命名分组对话框 -->
    <el-dialog 
      v-model="showRenameDialog" 
      title="重命名分组" 
      width="420px"
      :close-on-click-modal="false"
    >
      <el-input 
        v-model="renameGroupName" 
        placeholder="输入新名称"
        maxlength="50"
        show-word-limit
      />
      <template #footer>
        <el-button @click="showRenameDialog = false">取消</el-button>
        <el-button type="primary" @click="handleRenameGroup">确定</el-button>
      </template>
    </el-dialog>

    <!-- 移动分组对话框 -->
    <el-dialog
      v-model="showMoveDialog"
      title="移动到分组"
      width="400px"
      :close-on-click-modal="false"
    >
      <el-select v-model="moveGroupId" placeholder="选择分组" style="width: 100%">
        <el-option label="未分组" value="" />
        <el-option
          v-for="group in appStore.groups"
          :key="group.id"
          :label="group.name"
          :value="group.id"
        />
      </el-select>
      <template #footer>
        <el-button @click="showMoveDialog = false">取消</el-button>
        <el-button type="primary" @click="confirmMove">确定</el-button>
      </template>
    </el-dialog>
  </div>
</template>


<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, toRaw } from 'vue'
import { 
  Search, Connection, FolderAdd, Folder, Files, User, Monitor, Top
} from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useAppStore } from '@/stores/app'
import i18n from '@/i18n'
import type { SessionConfig, SessionGroup } from '@/types/session'
import * as FlagIcons from 'country-flag-icons/string/3x2'
import VirtualList from '../Common/VirtualList.vue'
import DraggableSessionItem from './DraggableSessionItem.vue'
import DroppableGroup from './DroppableGroup.vue'
import { sortSessionGroups } from '@/utils/session-groups'
import { sortSessions } from '@/utils/session-order'

// 使用 store - 不需要 props!
const appStore = useAppStore()
const t = (key: string) => i18n.global.t(key as never)

const emit = defineEmits<{
  connect: [session: SessionConfig]
  edit: [session: SessionConfig]
}>()

const searchQuery = ref('')
const activeGroups = ref<string[]>(['ungrouped'])
// 每行高度必须与对应外观的 CSS 一致（卡片高度 + 上下外边距）：
// - 现代：卡片约 44px + 外边距 5px × 2，行高留 58px
// - 简洁：卡片最小 34px（实际约 37px）+ 外边距 2px × 2，行高 44px
// - 复古：卡片固定 46px（main.css / 本文件 :root.app-appearance-minimal .session-card），无外边距
// - 极光：卡片固定 62px（main.css :root.app-appearance-aurora .session-card）+ 外边距 7px × 2
const MODERN_SESSION_ITEM_HEIGHT = 58
const TERMINAL_SESSION_ITEM_HEIGHT = 44
const MINIMAL_SESSION_ITEM_HEIGHT = 46
const AURORA_SESSION_ITEM_HEIGHT = 76
const isTerminalAppearance = ref(false)
const isMinimalAppearance = ref(false)
const isAuroraAppearance = ref(false)
const showGroupDialog = ref(false)
const showRenameDialog = ref(false)
const showMoveDialog = ref(false)
const moveGroupId = ref('')
const movingSession = ref<SessionConfig | null>(null)
const renameGroupName = ref('')
const currentGroup = ref<SessionGroup | null>(null)
const isUpdatingGroupOrder = ref(false)
const isUpdatingSessionOrder = ref(false)
const groupForm = ref({
  name: '',
  description: ''
})

// 计算属性 - 直接从 store 获取数据
const filteredSessions = computed(() => {
  if (!searchQuery.value) return appStore.sessions
  
  const query = searchQuery.value.toLowerCase()
  return appStore.sessions.filter(
    (session) =>
      session.name.toLowerCase().includes(query) ||
      session.host.toLowerCase().includes(query) ||
      session.username.toLowerCase().includes(query) ||
      (session.provider && session.provider.toLowerCase().includes(query)) ||
      (session.region && session.region.toLowerCase().includes(query)) ||
      (session.notes && session.notes.toLowerCase().includes(query))
  )
})

const filteredGroups = computed(() => {
  return sortSessionGroups(appStore.groups)
})

const visibleSessionIds = computed(() => new Set(filteredSessions.value.map(session => session.id)))

const ungroupedSessions = computed(() => {
  const groupedSessionIds = new Set<string>()
  appStore.groups.forEach(group => {
    group.sessions.forEach(sid => groupedSessionIds.add(sid))
  })
  return sortSessions(appStore.sessions.filter(session => !groupedSessionIds.has(session.id)))
    .filter(session => visibleSessionIds.value.has(session.id))
})

const getGroupSessions = (groupId: string) => {
  const group = appStore.groups.find(g => g.id === groupId)
  if (!group) return []
  
  const sessionIds = new Set(group.sessions)
  return sortSessions(appStore.sessions.filter(session => sessionIds.has(session.id)))
    .filter(session => visibleSessionIds.value.has(session.id))
}

const sessionItemHeight = computed(() =>
  isAuroraAppearance.value
    ? AURORA_SESSION_ITEM_HEIGHT
    : isMinimalAppearance.value
      ? MINIMAL_SESSION_ITEM_HEIGHT
      : isTerminalAppearance.value
        ? TERMINAL_SESSION_ITEM_HEIGHT
        : MODERN_SESSION_ITEM_HEIGHT
)

const getSessionItemsStyle = (count: number) => ({
  height: `${count * sessionItemHeight.value}px`
})

const updateAppearanceMode = () => {
  const root = document.documentElement
  isTerminalAppearance.value = root.classList.contains('app-appearance-terminal')
  isMinimalAppearance.value = root.classList.contains('app-appearance-minimal')
  isAuroraAppearance.value = root.classList.contains('app-appearance-aurora')
}

let appearanceObserver: MutationObserver | null = null

onMounted(() => {
  updateAppearanceMode()
  appearanceObserver = new MutationObserver(updateAppearanceMode)
  appearanceObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class']
  })
})

onUnmounted(() => {
  appearanceObserver?.disconnect()
  appearanceObserver = null
})

const handleSessionClick = (session: SessionConfig) => {
  // 根据会话类型选择不同的连接方式
  if (session.type === 'rdp') {
    // RDP 连接 - 调用外部 mstsc
    connectRDP(session)
  } else if (session.type === 'vnc' || session.type === 'ipmi') {
    // VNC / IPMI 连接 - 由 App 创建对应标签页
    emit('connect', session)
  } else {
    // SSH 连接（默认）
    emit('connect', session)
  }
}

// RDP 连接
const connectRDP = async (session: SessionConfig) => {
  try {
    ElMessage.info(`正在启动 RDP 连接到 ${session.host}...`)
    
    const rdpConfig = {
      id: session.id,
      host: session.host,
      port: session.port || 3389,
      username: session.username,
      password: session.password,
      ...(session.rdpOptions || {})
    }
    
    const result = await window.electronAPI.rdp.connect(rdpConfig)
    
    if (result.success) {
      ElMessage.success('RDP 连接已启动')
      // 更新使用次数和最后连接时间
      await appStore.updateSession(session.id, {
        usageCount: (session.usageCount || 0) + 1,
        lastConnected: new Date()
      })
    } else {
      ElMessage.error(`RDP 连接失败: ${result.error}`)
    }
  } catch (error: any) {
    ElMessage.error(`RDP 连接失败: ${error.message}`)
  }
}

const handleDelete = async (session: SessionConfig) => {
  try {
    await ElMessageBox.confirm(
      `确定要删除会话 "${session.name}" 吗？此操作不可恢复。`,
      '确认删除',
      {
        type: 'warning',
        confirmButtonText: '删除',
        cancelButtonText: '取消'
      }
    )

    await appStore.deleteSession(session.id)
    ElMessage.success('会话已删除')
  } catch (error: any) {
    if (error !== 'cancel') {
      ElMessage.error(`删除失败: ${error.message}`)
    }
  }
}

const handleContextMenu = async (session: SessionConfig, event: MouseEvent) => {
  event.preventDefault()
  event.stopPropagation()
  if (isUpdatingSessionOrder.value) return
  
  const items = [
    { label: t('session.contextMenu.connect'), action: 'connect' },
    {
      label: session.isPinned ? t('session.contextMenu.unpin') : t('session.contextMenu.pin'),
      action: session.isPinned ? 'unpin' : 'pin'
    },
    { type: 'separator' },
    { label: t('session.contextMenu.edit'), action: 'edit' },
    { label: t('session.contextMenu.duplicate'), action: 'copy' },
    { label: t('session.contextMenu.moveToGroup'), action: 'move' },
    { type: 'separator' },
    { label: t('session.contextMenu.delete'), action: 'delete' }
  ]
  
  try {
    const action = await window.electronAPI.dialog.showContextMenu(items)
    if (action === 'pin' || action === 'unpin') {
      isUpdatingSessionOrder.value = true
      try {
        await appStore.updateSessionOrder(session.id, { type: action })
      } finally {
        isUpdatingSessionOrder.value = false
      }
    }
    if (action === 'connect') emit('connect', session)
    if (action === 'edit') emit('edit', session)
    if (action === 'copy') await handleCopy(session)
    if (action === 'move') handleMove(session)
    if (action === 'delete') handleDelete(session)
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') {
      ElMessage.error(error instanceof Error ? error.message : '会话操作失败，请重试')
    }
  }
}

const cloneForIpc = (value: unknown, seen = new WeakMap<object, unknown>()): unknown => {
  const rawValue = toRaw(value)

  if (rawValue === null || typeof rawValue !== 'object') return rawValue
  if (rawValue instanceof Date) return new Date(rawValue.getTime())

  const cached = seen.get(rawValue)
  if (cached) return cached

  if (Array.isArray(rawValue)) {
    const result: unknown[] = []
    seen.set(rawValue, result)
    rawValue.forEach(item => result.push(cloneForIpc(item, seen)))
    return result
  }

  const result: Record<string, unknown> = {}
  seen.set(rawValue, result)
  Object.entries(rawValue).forEach(([key, nestedValue]) => {
    result[key] = cloneForIpc(nestedValue, seen)
  })
  return result
}

const handleCopy = async (session: SessionConfig) => {
  try {
    // 会话来自 Pinia 的响应式数组，直接浅拷贝会把嵌套配置（跳板机、代理、终端背景等）
    // 的 Vue Proxy 一起传给 Electron。IPC 在进入主进程前会执行结构化克隆，因此会抛出
    // "An object could not be cloned"。先解除响应式代理并深拷贝，确保传输的是普通对象。
    const clonedSession = structuredClone(cloneForIpc(session)) as SessionConfig
    const { id, createdAt, updatedAt, ...rest } = clonedSession
    // 检查名称唯一性，避免重名
    const baseName = `${session.name} (副本)`
    let finalName = baseName
    let counter = 1
    while (appStore.sessions.some(s => s.name === finalName)) {
      finalName = `${baseName} ${counter++}`
    }
    const newSession = { ...rest, name: finalName }
    await appStore.createSession(newSession)
    ElMessage.success('会话已复制')
  } catch (err: any) {
    ElMessage.error(err.message)
  }
}

const handleMove = (session: SessionConfig) => {
  movingSession.value = session
  moveGroupId.value = session.group || ''
  showMoveDialog.value = true
}

const confirmMove = async () => {
  if (!movingSession.value) return
  try {
    await appStore.updateSession(movingSession.value.id, { 
      group: moveGroupId.value || undefined 
    }) 
    ElMessage.success('移动成功')
    showMoveDialog.value = false
  } catch (err: any) {
    ElMessage.error(err.message)
  }
}

const getExpiryText = (expiryDate: Date | string): string => {
  const expiry = new Date(expiryDate)
  const now = new Date()
  const diffMs = expiry.getTime() - now.getTime()
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))
  const diffHours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60))
  
  if (diffMs < 0) {
    return '已过期'
  } else if (diffDays === 0) {
    return `今天到期 (${diffHours}小时)`
  } else if (diffDays < 7) {
    return `${diffDays}天${diffHours}小时后到期`
  } else if (diffDays < 30) {
    return `${diffDays}天后到期`
  } else {
    const months = Math.floor(diffDays / 30)
    return `${months}个月后到期`
  }
}

const getExpiryTagType = (expiryDate: Date | string): 'success' | 'warning' | 'danger' | 'info' => {
  const expiry = new Date(expiryDate)
  const now = new Date()
  const diffMs = expiry.getTime() - now.getTime()
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))
  
  if (diffMs < 0) {
    return 'danger'
  } else if (diffDays <= 7) {
    return 'danger'
  } else if (diffDays <= 30) {
    return 'warning'
  } else {
    return 'success'
  }
}

const getRegionFlag = (region?: string) => {
  if (!region) return ''
  
  const map: Record<string, string> = {
    '香港': 'HK', 'Hong Kong': 'HK', 'HK': 'HK',
    '美国': 'US', 'USA': 'US', 'US': 'US', 'Los Angeles': 'US', '洛杉矶': 'US',
    '日本': 'JP', 'Japan': 'JP', 'JP': 'JP', 'Tokyo': 'JP', '东京': 'JP',
    '新加坡': 'SG', 'Singapore': 'SG', 'SG': 'SG',
    '韩国': 'KR', 'Korea': 'KR', 'KR': 'KR', 'Seoul': 'KR',
    '中国': 'CN', 'China': 'CN', 'CN': 'CN', '上海': 'CN', '北京': 'CN',
    '德国': 'DE', 'Germany': 'DE', 'DE': 'DE', 'Frankfurt': 'DE',
    '英国': 'GB', 'UK': 'GB', 'GB': 'GB', 'London': 'GB',
    '法国': 'FR', 'France': 'FR', 'FR': 'FR',
    '俄罗斯': 'RU', 'Russia': 'RU', 'RU': 'RU',
    '加拿大': 'CA', 'Canada': 'CA', 'CA': 'CA'
  }
  
  let code = map[region] || (region.length === 2 ? region.toUpperCase() : undefined)
  
  if (!code) {
    const key = Object.keys(map).find(k => region.includes(k))
    if (key) code = map[key]
  }
  
  if (code && (FlagIcons as any)[code]) {
    return (FlagIcons as any)[code]
  }
  
  return ''
}

const handleCreateGroup = async () => {
  if (!groupForm.value.name.trim()) {
    ElMessage.warning('请输入分组名称')
    return
  }
  
  try {
    await appStore.createGroup(groupForm.value.name, groupForm.value.description || undefined)
    ElMessage.success('分组已创建')
    groupForm.value = { name: '', description: '' }
    showGroupDialog.value = false
  } catch (error: any) {
    ElMessage.error(`创建分组失败: ${error.message}`)
  }
}

const handleGroupContextMenu = async (group: SessionGroup, event: MouseEvent) => {
  event.stopPropagation()
  if (isUpdatingGroupOrder.value) return
  const peers = filteredGroups.value.filter(item => Boolean(item.isPinned) === Boolean(group.isPinned))
  const index = peers.findIndex(item => item.id === group.id)
  
  const menuItems = [
    {
      label: group.isPinned ? t('session.contextMenu.unpin') : t('session.contextMenu.pin'),
      action: group.isPinned ? 'unpin' : 'pin'
    },
    { label: t('session.contextMenu.moveUp'), action: 'up', enabled: index > 0 },
    {
      label: t('session.contextMenu.moveDown'),
      action: 'down',
      enabled: index >= 0 && index < peers.length - 1
    },
    { type: 'separator' },
    { label: t('session.contextMenu.rename'), action: 'rename' },
    { label: t('session.contextMenu.delete'), action: 'delete' }
  ]
  
  try {
    const result = await window.electronAPI.dialog.showContextMenu(menuItems)
    
    if (result === 'pin' || result === 'unpin' || result === 'up' || result === 'down') {
      isUpdatingGroupOrder.value = true
      try {
        await appStore.updateGroupOrder(group.id, result)
      } finally {
        isUpdatingGroupOrder.value = false
      }
    } else if (result === 'rename') {
      currentGroup.value = group
      renameGroupName.value = group.name
      showRenameDialog.value = true
    } else if (result === 'delete') {
      const sessions = getGroupSessions(group.id)
      const message = sessions.length > 0 
        ? `分组 "${group.name}" 中有 ${sessions.length} 个会话，删除后会话将移至未分组。确定删除吗？`
        : `确定删除分组 "${group.name}" 吗？`
      
      await ElMessageBox.confirm(message, '确认删除', { type: 'warning' })
      await appStore.deleteGroup(group.id)
      ElMessage.success('分组已删除')
    }
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') {
      ElMessage.error(error instanceof Error ? error.message : '分组操作失败，请重试')
    }
  }
}

const handleRenameGroup = async () => {
  if (!renameGroupName.value.trim() || !currentGroup.value) {
    ElMessage.warning('请输入分组名称')
    return
  }
  
  try {
    await appStore.renameGroup(currentGroup.value.id, renameGroupName.value)
    ElMessage.success('分组已重命名')
    showRenameDialog.value = false
    currentGroup.value = null
    renameGroupName.value = ''
  } catch (error: any) {
    ElMessage.error(`重命名失败: ${error.message}`)
  }
}

// 处理会话拖拽排序
const handleSessionReorder = async (sessionId: string, targetId: string) => {
  if (isUpdatingSessionOrder.value) return
  isUpdatingSessionOrder.value = true
  try {
    // Resolve by ID against the complete group, including search-hidden sessions.
    await appStore.updateSessionOrder(sessionId, { type: 'move', targetId })
    ElMessage.success('会话已重新排序')
  } catch (error: any) {
    console.error('Failed to reorder sessions:', error)
    ElMessage.error(`排序失败: ${error.message}`)
  } finally {
    isUpdatingSessionOrder.value = false
  }
}

// 处理会话拖拽到分组
const handleSessionDropToGroup = async (sessionId: string, groupId: string) => {
  console.log('[SessionList] Moving session to group:', sessionId, '->', groupId)
  try {
    await appStore.updateSession(sessionId, { group: groupId || undefined })
    ElMessage.success('会话已移动到新分组')
  } catch (error: any) {
    ElMessage.error(`移动失败: ${error.message}`)
  }
}
</script>


<style scoped>
.session-list {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: transparent;
  transition: background-color var(--transition-normal);
}

.session-list-header {
  padding: 12px 8px;
  border-bottom: 1px solid var(--border-light);
  background: var(--bg-secondary);
}

.header-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.header-title {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: 600;
  color: var(--text-primary);
  letter-spacing: -0.5px;
}

.search-wrapper {
  position: relative;
}

.session-groups-container {
  flex: 1;
  overflow-y: auto;
  padding: 5px; /* 统一为 5px */
}

.session-collapse {
  border: none;
  --el-collapse-header-bg-color: transparent;
  --el-collapse-content-bg-color: transparent;
  --el-collapse-border-color: transparent;
}

.group-item {
  margin: 5px; /* 统一为 5px */
  border-radius: var(--radius-lg);
  overflow: hidden;
  background: var(--bg-secondary);
  border: 1px solid var(--border-light);
  transition: all var(--transition-fast);
  width: calc(100% - 10px); /* 减去左右margin */
  box-sizing: border-box;
}

.group-item:hover {
  border-color: var(--border-medium);
  box-shadow: var(--shadow-sm);
}

.session-groups-container :deep(.el-collapse-item__header) {
  height: 40px;
  line-height: 40px;
  padding: 0 8px;
  font-size: var(--text-md);
  font-weight: 600;
  border: none;
  background: transparent;
  transition: all var(--transition-fast);
}

.session-groups-container :deep(.el-collapse-item__header:hover) {
  background: var(--bg-hover);
}

.session-groups-container :deep(.el-collapse-item__wrap) {
  border: none;
  background: transparent;
}

.session-groups-container :deep(.el-collapse-item__content) {
  padding: 5px; /* 统一为 5px */
}

.session-groups-container :deep(.el-collapse-item__arrow) {
  color: var(--text-tertiary);
  transition: transform var(--transition-normal);
}

.group-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding-right: 8px;
}

.group-info {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--text-primary);
  min-width: 0;
  margin-right: 6px;
}

.group-pin,
.session-pin {
  flex-shrink: 0;
  color: var(--primary-color);
  font-size: 13px;
}

.group-icon {
  color: var(--primary-color);
  font-size: var(--text-base);
}

.group-name {
  font-weight: 600;
  font-size: var(--text-md);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.session-items {
  display: flex;
  flex-direction: column;
  padding: 5px; /* 统一为 5px */
  min-height: 0;
  width: 100%;
  /* 内联 height = 行数 × 行高，内边距另算，避免内容区比列表矮而出现内层滚动条 */
  box-sizing: content-box;
}

.session-items :deep(.virtual-scroll) {
  padding: 0;
  width: 100%;
}

.session-items :deep(.virtual-scroll-item) {
  padding: 0;
  width: 100%;
}

.session-card {
  display: flex;
  align-items: center;
  padding: 6px 8px;
  margin: 5px; /* 统一为 5px */
  width: calc(100% - 10px); /* 减去左右margin */
  background: var(--bg-tertiary);
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  cursor: pointer;
  transition: all var(--transition-fast);
  position: relative;
  overflow: hidden;
  box-sizing: border-box;
  /* 拖拽外层是 flex 容器：允许卡片收缩到列表宽度，长 IP 在下面省略 */
  min-width: 0;
}

.session-card::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 2px; /* 减小宽度 */
  background: var(--primary-color);
  transform: scaleY(0);
  transition: transform var(--transition-fast);
}

.session-card:hover {
  background: var(--bg-elevated);
  border-color: var(--border-medium);
  transform: translateX(2px); /* 减少移动距离 */
  box-shadow: var(--shadow-md);
}

.session-card:hover::before {
  transform: scaleY(1);
}

.session-card:active {
  transform: translateX(1px); /* 减少移动距离 */
}

.session-status {
  margin-right: 4px; /* 减少间距 */
}

.status-dot {
  width: 4px; /* 减小尺寸 */
  height: 4px; /* 减小尺寸 */
  border-radius: 50%;
  background: var(--text-tertiary);
  transition: all var(--transition-fast);
}

.session-card:hover .status-dot {
  background: var(--success-color);
  box-shadow: 0 0 8px var(--success-color);
}

.session-icon {
  width: 24px;
  height: 24px;
  background: var(--bg-main);
  border-radius: var(--radius-sm);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-right: 6px;
  color: var(--text-secondary);
  transition: all var(--transition-fast);
  flex-shrink: 0;
}

.session-card:hover .session-icon {
  background: linear-gradient(135deg, var(--primary-color), var(--accent-color));
  color: white;
  transform: scale(1.05);
}

.session-icon.has-flag {
  background: transparent;
}

.session-flag-icon {
  width: 18px; /* 减小尺寸 */
  height: 13px; /* 减小尺寸 */
  display: flex !important;
  align-items: center;
  justify-content: center;
  border-radius: 2px;
  overflow: hidden;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
}

.session-flag-icon :deep(svg) {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.session-content {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px; /* 减少间距 */
}

.session-name-row {
  display: flex;
  align-items: center;
  margin-bottom: 1px; /* 减少间距 */
  gap: 4px;
}

.session-type-tag {
  flex-shrink: 0;
  font-size: var(--text-2xs) !important;
  height: 14px;
  line-height: 14px;
  padding: 0 4px;
}

.session-name {
  font-size: var(--text-sm);
  color: var(--text-primary);
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  letter-spacing: -0.2px;
  line-height: 1.3;
}

.session-actions-wrapper {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  align-self: flex-start;
  gap: 2px; /* 减少间距 */
  margin-left: 4px; /* 减少间距 */
  padding-top: 0; /* 移除顶部padding */
}

.expiry-info {
  display: flex;
  justify-content: flex-end;
}

.expiry-tag {
  flex-shrink: 0;
  font-size: var(--text-2xs) !important;
  height: 15px; /* 减小高度 */
  line-height: 15px; /* 减小高度 */
  padding: 0 4px; /* 减少内边距 */
}

.session-details {
  display: flex;
  align-items: center;
  gap: 3px; /* 减少间距 */
  min-width: 0;
  overflow: hidden;
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  line-height: 1.2;
}

.detail-item {
  display: flex;
  align-items: center;
  gap: 3px; /* 减少间距 */
  min-width: 0;
}

.detail-item .el-icon {
  flex-shrink: 0;
}

/* 用户名保持自然宽度（最多占 40%），剩余空间留给主机地址，避免 root 被截成 r… */
.detail-item:first-child {
  flex: 0 1 auto;
  max-width: 40%;
}

.detail-item:last-child {
  flex: 1 1 0;
}

.detail-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.detail-separator {
  flex-shrink: 0;
  color: var(--text-disabled);
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: var(--spacing-2xl);
  text-align: center;
  min-height: 300px;
}

.empty-icon {
  color: var(--text-disabled);
  margin-bottom: var(--spacing-lg);
  opacity: 0.5;
}

.empty-text {
  font-size: var(--text-lg);
  color: var(--text-secondary);
  font-weight: 600;
  margin: 0 0 var(--spacing-sm) 0;
}

.empty-hint {
  font-size: var(--text-sm);
  color: var(--text-tertiary);
  margin: 0;
}

@media (max-width: 768px) {
  .session-list-header {
    padding: 8px 6px; /* 减少padding */
  }
  
  .session-card {
    padding: 5px 6px; /* 移动端更紧凑 */
  }
  
  .session-icon {
    width: 22px;
    height: 22px;
  }
}

:global(:root.app-appearance-terminal .session-list-header) {
  padding: 8px;
  background: var(--bg-secondary);
}

:global(:root.app-appearance-terminal .session-list-header .header-title) {
  font-size: var(--text-base);
  letter-spacing: 0;
  font-family: var(--font-mono);
}

:global(:root.app-appearance-terminal .session-groups-container) {
  padding: 3px;
}

:global(:root.app-appearance-terminal .group-item) {
  margin: 3px 4px;
  border-radius: var(--radius-sm);
  box-shadow: none;
}

:global(:root.app-appearance-terminal .group-item:hover) {
  box-shadow: none;
}

:global(:root.app-appearance-terminal .session-groups-container .el-collapse-item__header) {
  height: 32px;
  line-height: 32px;
  padding: 0 6px;
  font-size: var(--text-sm);
}

:global(:root.app-appearance-terminal .group-header .el-tag) {
  min-width: 26px;
  height: 20px;
  padding: 0 7px;
  border-radius: var(--radius-xs);
  background: rgba(var(--primary-color-rgb), 0.11);
  border-color: rgba(var(--primary-color-rgb), 0.28);
  color: var(--text-secondary);
  font-family: var(--font-mono);
  font-weight: 600;
}

:global(:root.light-theme.app-appearance-terminal .group-header .el-tag) {
  background: rgba(var(--primary-color-rgb), 0.1);
  border-color: rgba(var(--primary-color-rgb), 0.22);
  color: var(--primary-color);
}

:global(:root.app-appearance-terminal .session-groups-container .el-collapse-item__content),
:global(:root.app-appearance-terminal .session-items) {
  padding: 2px 3px;
}

:global(:root.app-appearance-terminal .session-card) {
  min-height: 34px;
  padding: 4px 6px;
  margin: 2px 3px;
  width: calc(100% - 6px);
  border-radius: var(--radius-sm);
  background: transparent;
  border-color: transparent;
}

:global(:root.app-appearance-terminal .session-card:hover) {
  transform: none;
  box-shadow: none;
  background: var(--bg-tertiary);
  border-color: var(--border-medium);
}

:global(:root.app-appearance-terminal .session-card:active) {
  transform: none;
}

:global(:root.app-appearance-terminal .session-icon) {
  width: 20px;
  height: 20px;
  background: var(--bg-main);
}

:global(:root.app-appearance-terminal .session-card:hover .session-icon) {
  background: var(--bg-elevated);
  color: var(--primary-color);
  transform: none;
}

:global(:root.app-appearance-terminal .session-name) {
  font-family: var(--font-mono);
  font-size: var(--text-xs);
}

:global(:root.app-appearance-terminal .session-details) {
  font-family: var(--font-mono);
}

:global(:root.app-appearance-minimal .session-list-header) {
  padding: 12px 12px 10px;
  background:
    linear-gradient(180deg, rgba(var(--primary-color-rgb), 0.07), transparent),
    var(--minimal-shell-panel);
  border-bottom: 1px solid var(--border-strong);
}

:global(:root.app-appearance-minimal .session-list-header .header-title) {
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0;
}

:global(:root.app-appearance-minimal .search-wrapper .el-input__wrapper) {
  height: 32px;
  background:
    repeating-linear-gradient(
      0deg,
      rgba(var(--primary-color-rgb), 0.018) 0,
      rgba(var(--primary-color-rgb), 0.018) 1px,
      transparent 1px,
      transparent 5px
    ),
    var(--minimal-terminal-bg) !important;
  border-radius: 0 !important;
  box-shadow:
    0 0 0 1px var(--border-color) inset,
    inset 2px 2px 0 rgba(var(--minimal-bevel-shade-rgb), 0.16) !important;
  font-family: var(--font-mono);
}

:global(:root.app-appearance-minimal .session-groups-container) {
  padding: 0;
  background: var(--minimal-shell-panel);
}

:global(:root.app-appearance-minimal .group-item) {
  width: 100%;
  margin: 0;
  border-width: 0 0 1px;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}

:global(:root.app-appearance-minimal .group-item:hover) {
  box-shadow: none;
}

:global(:root.app-appearance-minimal .session-groups-container .el-collapse-item__header) {
  height: 32px;
  line-height: 32px;
  padding: 0 12px;
  background:
    linear-gradient(90deg, rgba(var(--primary-color-rgb), 0.06), transparent),
    var(--minimal-shell-panel-alt);
  font-family: var(--font-mono);
  font-size: 11px;
}

:global(:root.app-appearance-minimal .session-groups-container .el-collapse-item__header:hover) {
  background: var(--minimal-shell-panel-hover);
}

:global(:root.app-appearance-minimal .session-groups-container .el-collapse-item__content),
:global(:root.app-appearance-minimal .session-items) {
  padding: 0;
}

:global(:root.app-appearance-minimal .group-name) {
  font-size: 11px;
}

:global(:root.app-appearance-minimal .group-header .el-tag) {
  height: 18px;
  min-width: 26px;
  border-radius: 0;
  background: var(--minimal-shell-bg);
  border-color: var(--border-medium);
  color: var(--text-secondary);
  font-family: var(--font-mono);
}

:global(:root.app-appearance-minimal .session-card) {
  display: grid;
  grid-template-columns: 10px 26px minmax(0, 1fr) auto;
  column-gap: 8px;
  /* 与 MINIMAL_SESSION_ITEM_HEIGHT 保持一致 */
  height: 46px;
  min-height: 46px;
  width: 100%;
  margin: 0;
  padding: 7px 12px;
  border-width: 0 0 1px;
  border-color: var(--border-color);
  border-radius: 0;
  background: transparent;
}

:global(:root.app-appearance-minimal .session-card:hover) {
  transform: none;
  box-shadow: none;
  background:
    linear-gradient(90deg, rgba(var(--primary-color-rgb), 0.08), transparent),
    var(--minimal-shell-panel-hover);
  border-color: var(--border-medium);
}

:global(:root.app-appearance-minimal .session-card:active) {
  transform: none;
}

:global(:root.app-appearance-minimal .session-card::before) {
  width: 3px;
  inset: 7px auto 7px 0;
  background: transparent;
  transform: none;
}

:global(:root.app-appearance-minimal .session-card:hover::before) {
  background: var(--primary-color);
}

:global(:root.app-appearance-minimal .session-card::after) {
  content: '';
  position: absolute;
  right: 10px;
  bottom: 6px;
  left: 44px;
  height: 1px;
  background: linear-gradient(90deg, transparent, rgba(var(--primary-color-rgb), 0.1), transparent);
  opacity: 0;
  pointer-events: none;
}

:global(:root.app-appearance-minimal .session-card:hover::after) {
  opacity: 1;
}

:global(:root.app-appearance-minimal .session-status) {
  margin-right: 0;
  align-self: center;
}

:global(:root.app-appearance-minimal .status-dot) {
  width: 6px;
  height: 6px;
  box-shadow: none;
}

:global(:root.app-appearance-minimal .session-icon) {
  width: 24px;
  height: 24px;
  margin-right: 0;
  align-self: center;
  border: 1px solid var(--border-color);
  border-radius: 0;
  background:
    linear-gradient(180deg, rgba(var(--primary-color-rgb), 0.08), transparent),
    var(--minimal-shell-active);
  color: var(--text-secondary);
}

:global(:root.app-appearance-minimal .session-card:hover .session-icon) {
  background: var(--minimal-shell-active);
  border-color: var(--primary-color);
  color: var(--primary-color);
  transform: none;
}

:global(:root.app-appearance-minimal .session-name) {
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0;
}

:global(:root.app-appearance-minimal .session-details) {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-tertiary);
}

.session-card {
  animation: none;
}

@keyframes slideInRight {
  from {
    opacity: 0;
    transform: translateX(-20px);
  }
  to {
    opacity: 1;
    transform: translateX(0);
  }
}
</style>
