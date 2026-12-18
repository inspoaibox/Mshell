<template>
  <div class="fail2ban-panel">
    <div class="fail2ban-header">
      <div class="header-title-group">
        <div class="title-line">
          <span class="title-mark"><el-icon><Aim /></el-icon></span>
          <div>
            <h3>{{ t('fail2ban.title') }}</h3>
            <p>{{ subtitle }}</p>
          </div>
        </div>
      </div>
      <div class="header-actions">
        <el-button
          size="small"
          :icon="Refresh"
          :loading="loading"
          :disabled="!connected || installing || actionLoading"
          @click="loadOverview"
        >
          {{ t('common.refresh') }}
        </el-button>
        <el-button size="small" link :icon="Close" :aria-label="t('fail2ban.close')" @click="emit('close')" />
      </div>
    </div>

    <div class="fail2ban-toolbar">
      <span class="connection-state" :class="{ ready: connected }">
        <span class="state-dot" />{{ connected ? t('fail2ban.connected') : t('fail2ban.disconnected') }}
      </span>
      <span class="capture-time" role="status">{{ captureLabel }}</span>
    </div>

    <div v-loading="loading || installing || actionLoading" class="fail2ban-content">
      <el-alert
        v-if="errorMessage"
        type="error"
        :title="errorMessage"
        :closable="false"
        show-icon
      />

      <template v-if="overview">
        <div class="summary-grid">
          <button
            type="button"
            class="summary-card"
            :class="overview.running ? 'is-success' : 'is-warning'"
            @click="loadOverview"
          >
            <span class="summary-icon"><el-icon><Connection /></el-icon></span>
            <span class="summary-copy"><small>{{ t('fail2ban.serviceStatus') }}</small><strong>{{ serviceLabel }}</strong></span>
            <span class="summary-hint">{{ overview.enabled ? t('fail2ban.autostart') : t('fail2ban.autostartOff') }}</span>
          </button>
          <button type="button" class="summary-card is-accent" @click="selectFirstJail">
            <span class="summary-icon"><el-icon><Monitor /></el-icon></span>
            <span class="summary-copy"><small>{{ t('fail2ban.protectedJails') }}</small><strong>{{ overview.jails.length }}</strong></span>
            <span class="summary-hint">{{ t('fail2ban.viewRules') }}</span>
          </button>
          <button type="button" class="summary-card is-danger" @click="focusBannedIps">
            <span class="summary-icon"><el-icon><WarningFilled /></el-icon></span>
            <span class="summary-copy"><small>{{ t('fail2ban.currentBans') }}</small><strong>{{ overview.totalCurrentlyBanned }}</strong></span>
            <span class="summary-hint">{{ t('fail2ban.totalBans', { count: overview.totalBanned }) }}</span>
          </button>
          <div class="summary-card is-neutral">
            <span class="summary-icon"><el-icon><Clock /></el-icon></span>
            <span class="summary-copy"><small>{{ t('fail2ban.totalFailures') }}</small><strong>{{ overview.totalFailed }}</strong></span>
            <span class="summary-hint">{{ t('fail2ban.fromAllJails') }}</span>
          </div>
        </div>

        <div class="environment-card">
          <div class="section-heading">
            <div>
              <span class="eyebrow">{{ t('fail2ban.serverEnvironment') }}</span>
              <h4>{{ osLabel }}</h4>
            </div>
            <el-tag :type="overview.installed ? 'success' : 'warning'" effect="plain">
              {{ overview.installed ? t('fail2ban.installed', { version: overview.version || '' }) : t('fail2ban.notInstalled') }}
            </el-tag>
          </div>
          <div class="environment-grid">
            <div><span>{{ t('fail2ban.system') }}</span><strong>{{ osLabel }}</strong></div>
            <div><span>{{ t('fail2ban.packageManager') }}</span><strong>{{ overview.environment.packageManager }}</strong></div>
            <div><span>{{ t('fail2ban.privilege') }}</span><strong>{{ privilegeLabel }}</strong></div>
            <div><span>{{ t('fail2ban.service') }}</span><strong>{{ overview.serviceStatus }}</strong></div>
          </div>
          <div v-if="overview.serviceError" class="service-error">
            <span>{{ t('fail2ban.lastStartError') }}</span>
            <code>{{ overview.serviceError }}</code>
          </div>
        </div>

        <el-alert
          v-for="warning in overview.warnings"
          :key="warning"
          type="warning"
          :title="warning"
          :closable="false"
          show-icon
        />

        <div v-if="!overview.installed || !overview.running" class="install-card">
          <div class="install-illustration"><el-icon><Download /></el-icon></div>
          <div class="install-copy">
            <strong>{{ overview.installed ? t('fail2ban.serviceNotRunning') : t('fail2ban.serverNotInstalled') }}</strong>
            <p>
              {{ overview.installed
                ? t('fail2ban.startHint')
                : t('fail2ban.installHint') }}
            </p>
          </div>
          <el-button
            type="primary"
            :icon="Download"
            :loading="installing"
            :disabled="!connected || (!overview.environment.canSudo && overview.environment.needsPrivilege)"
            @click="installFail2Ban"
          >
            {{ overview.installed ? t('fail2ban.startAndFix') : t('fail2ban.install') }}
          </el-button>
        </div>

        <div
          v-if="overview.installed && overview.running"
          class="protect-card"
          :class="{ active: overview.sshd.active }"
        >
          <span class="protect-icon"><el-icon><Lock /></el-icon></span>
          <div class="protect-copy">
            <strong>{{ overview.sshd.active ? t('fail2ban.sshProtectOn') : t('fail2ban.sshProtectOff') }}</strong>
            <p>{{ overview.sshd.active ? sshdSummary : t('fail2ban.sshProtectOffHint') }}</p>
          </div>
          <el-button
            size="small"
            :type="overview.sshd.active ? 'default' : 'primary'"
            :icon="overview.sshd.active ? Setting : Lock"
            :disabled="!canOperate"
            @click="openSshdDialog"
          >
            {{ overview.sshd.active ? t('fail2ban.sshProtectSettings') : t('fail2ban.enableSshProtect') }}
          </el-button>
        </div>

        <div class="jail-toolbar">
          <div>
            <span class="eyebrow">{{ t('fail2ban.protectionRules') }}</span>
            <h4>{{ t('fail2ban.jailList') }}</h4>
          </div>
          <el-input
            ref="searchInput"
            v-model="query"
            class="jail-search"
            size="small"
            clearable
            :prefix-icon="Search"
            :placeholder="t('fail2ban.searchPlaceholder')"
            :aria-label="t('fail2ban.searchPlaceholder')"
          />
        </div>

        <div v-if="filteredJails.length" class="jail-layout">
          <div class="jail-list" role="listbox" :aria-label="t('fail2ban.jailList')">
            <button
              v-for="jail in filteredJails"
              :key="jail.name"
              type="button"
              class="jail-item"
              :class="{ selected: selectedJail?.name === jail.name }"
              @click="selectedJailName = jail.name"
            >
              <span class="jail-item-main"><strong>{{ jail.name }}</strong><small>{{ t('fail2ban.bannedIpCount', { count: jail.bannedIps.length }) }}</small></span>
              <span class="jail-item-count" :class="{ danger: jail.currentlyBanned > 0 }">{{ jail.currentlyBanned }}</span>
            </button>
          </div>

          <div v-if="selectedJail" class="jail-detail">
            <div class="detail-header">
              <div><span class="eyebrow">{{ t('fail2ban.currentJail') }}</span><h4>{{ selectedJail.name }}</h4></div>
              <el-tag :type="selectedJail.currentlyBanned ? 'danger' : 'success'" effect="plain">
                {{ selectedJail.currentlyBanned ? t('fail2ban.banCount', { count: selectedJail.currentlyBanned }) : t('fail2ban.noCurrentBans') }}
              </el-tag>
            </div>
            <div class="detail-stats">
              <div><span>{{ t('fail2ban.currentFailures') }}</span><strong>{{ selectedJail.currentlyFailed }}</strong></div>
              <div><span>{{ t('fail2ban.totalFailures') }}</span><strong>{{ selectedJail.totalFailed }}</strong></div>
              <div><span>{{ t('fail2ban.totalBansLabel') }}</span><strong>{{ selectedJail.totalBanned }}</strong></div>
            </div>
            <div class="banned-heading"><strong>{{ t('fail2ban.bannedIps') }}</strong><span>{{ t('fail2ban.count', { count: selectedJail.bannedIps.length }) }}</span></div>
            <div v-if="selectedJail.bannedIps.length" class="banned-list">
              <div v-for="ip in selectedJail.bannedIps" :key="ip" class="banned-row">
                <code>{{ ip }}</code>
                <el-button
                  size="small"
                  type="warning"
                  plain
                  :loading="unbanning === `${selectedJail.name}:${ip}`"
                  :disabled="!overview?.running || actionLoading"
                  @click="unbanIp(selectedJail.name, ip)"
                >
                  {{ t('fail2ban.unban') }}
                </el-button>
              </div>
            </div>
            <el-empty v-else :image-size="48" :description="t('fail2ban.noBannedIps')" />
          </div>
        </div>
        <el-empty v-else :image-size="64" :description="overview.installed ? t('fail2ban.noMatches') : t('fail2ban.installToView')" />

        <div class="beginner-note">
          <el-icon><CircleCheckFilled /></el-icon>
          <span>{{ t('fail2ban.note') }}</span>
        </div>
      </template>

      <el-empty v-else-if="!loading" :image-size="72" :description="t('fail2ban.waiting')" />
    </div>
    <el-dialog
      v-model="sshdDialogVisible"
      :title="overview?.sshd.active ? t('fail2ban.sshProtectSettings') : t('fail2ban.enableSshProtect')"
      width="460px"
      append-to-body
      :close-on-click-modal="!savingSshd"
    >
      <el-form label-position="top" size="small" class="sshd-form" @submit.prevent>
        <div class="sshd-form-row">
          <el-form-item :label="t('fail2ban.maxRetry')">
            <el-input-number v-model="sshdForm.maxRetry" :min="1" :max="100" controls-position="right" />
          </el-form-item>
          <el-form-item :label="t('fail2ban.findTime')">
            <el-input-number v-model="sshdForm.findTimeMinutes" :min="1" :max="10080" controls-position="right" />
          </el-form-item>
        </div>
        <el-form-item :label="t('fail2ban.banTime')">
          <el-select v-model="sshdForm.banTimeMinutes">
            <el-option v-for="option in banTimeOptions" :key="option.value" :label="option.label" :value="option.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('fail2ban.whitelist')">
          <el-input
            v-model="sshdForm.ignoreText"
            type="textarea"
            :rows="4"
            :placeholder="t('fail2ban.whitelistPlaceholder')"
          />
          <div class="form-hint">{{ t('fail2ban.whitelistHint') }}</div>
          <el-button
            v-if="overview?.clientIp && !selfWhitelisted"
            link
            type="primary"
            size="small"
            @click="addClientIp"
          >
            {{ t('fail2ban.addMyIp', { ip: overview.clientIp }) }}
          </el-button>
        </el-form-item>
        <p class="sshd-preview">{{ formSummary }}</p>
        <p class="form-hint">{{ t('fail2ban.sshPortsHint', { ports: overview?.sshd.sshPorts || '22' }) }}</p>
      </el-form>
      <template #footer>
        <el-button
          v-if="overview?.sshd.active"
          type="danger"
          plain
          :disabled="savingSshd"
          @click="disableSshd"
        >
          {{ t('fail2ban.disableSshProtect') }}
        </el-button>
        <el-button :disabled="savingSshd" @click="sshdDialogVisible = false">{{ t('common.cancel') }}</el-button>
        <el-button type="primary" :loading="savingSshd" @click="saveSshd">
          {{ overview?.sshd.active ? t('fail2ban.saveAndReload') : t('fail2ban.enableSshProtect') }}
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  Aim,
  CircleCheckFilled,
  Clock,
  Close,
  Connection,
  Download,
  Lock,
  Monitor,
  Refresh,
  Search,
  Setting,
  WarningFilled
} from '@element-plus/icons-vue'
import type { Fail2BanJail, Fail2BanOverview } from '@/types/fail2ban'
import { useLocale } from '@/composables/useLocale'
import { ipMatchesRule } from '@/utils/security-trust'

const { t } = useLocale()

const props = withDefaults(defineProps<{ connectionId: string; active?: boolean }>(), { active: true })
const emit = defineEmits<{ close: [] }>()

const overview = ref<Fail2BanOverview | null>(null)
const loading = ref(false)
const installing = ref(false)
const actionLoading = ref(false)
const errorMessage = ref('')
const query = ref('')
const selectedJailName = ref('')
const unbanning = ref('')
const now = ref(Date.now())
const searchInput = ref()
let disposed = false
let timer: ReturnType<typeof setInterval> | undefined

const connected = computed(() => Boolean(props.connectionId))
const filteredJails = computed(() => {
  const value = query.value.trim().toLowerCase()
  if (!overview.value) return []
  if (!value) return overview.value.jails
  return overview.value.jails.filter(
    (jail) => jail.name.toLowerCase().includes(value) || jail.bannedIps.some((ip) => ip.includes(value))
  )
})
const selectedJail = computed<Fail2BanJail | undefined>(() =>
  filteredJails.value.find((jail) => jail.name === selectedJailName.value) || filteredJails.value[0]
)
const osLabel = computed(() => {
  const env = overview.value?.environment
  return env ? [env.osName, env.versionId && `(${env.versionId})`].filter(Boolean).join(' ') : t('fail2ban.detecting')
})
const serviceLabel = computed(() => (overview.value?.running ? t('fail2ban.running') : overview.value?.installed ? t('fail2ban.notRunning') : t('fail2ban.notInstalled')))
const privilegeLabel = computed(() => {
  if (!overview.value?.environment.needsPrivilege) return 'root'
  return overview.value.environment.canSudo ? t('fail2ban.sudoAvailable') : t('fail2ban.insufficientPrivilege')
})
const subtitle = computed(() => (overview.value ? `${osLabel.value} · ${serviceLabel.value}` : t('fail2ban.subtitle')))
const captureLabel = computed(() => {
  if (!overview.value) return t('fail2ban.notChecked')
  const seconds = Math.max(0, Math.floor((now.value - overview.value.capturedAt) / 1000))
  return seconds < 2 ? t('fail2ban.justUpdated') : t('fail2ban.secondsAgo', { count: seconds })
})

function acceptOverview(data: Fail2BanOverview) {
  overview.value = data
  if (!data.jails.some((jail) => jail.name === selectedJailName.value)) selectedJailName.value = data.jails[0]?.name || ''
}

async function loadOverview() {
  if (!connected.value || loading.value || installing.value || actionLoading.value || disposed) return
  loading.value = true
  errorMessage.value = ''
  try {
    const result = await window.electronAPI.fail2ban.getOverview(props.connectionId)
    if (!result.success || !result.data) throw new Error(result.error || t('fail2ban.detectFailed'))
    acceptOverview(result.data)
  } catch (error) {
    if (!disposed) errorMessage.value = error instanceof Error ? error.message : t('fail2ban.detectFailed')
  } finally {
    loading.value = false
  }
}

async function installFail2Ban() {
  if (!overview.value || installing.value) return
  try {
    await ElMessageBox.confirm(
      overview.value.installed
        ? t('fail2ban.startConfirm')
        : t('fail2ban.installConfirm', { os: osLabel.value, manager: overview.value.environment.packageManager }),
      overview.value.installed ? t('fail2ban.startTitle') : t('fail2ban.installTitle'),
      { type: 'warning', confirmButtonText: t('fail2ban.continue'), cancelButtonText: t('common.cancel') }
    )
  } catch {
    return
  }
  installing.value = true
  errorMessage.value = ''
  try {
    const result = await window.electronAPI.fail2ban.install(props.connectionId)
    if (!result.success || !result.data) throw new Error(result.error || t('fail2ban.installFailed'))
    if (result.data.overview) acceptOverview(result.data.overview)
    if (overview.value?.running) {
      ElMessage.success(t('fail2ban.ready'))
    } else {
      ElMessage.warning(overview.value?.serviceError || t('fail2ban.stillNotRunning'))
    }
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : t('fail2ban.installFailed')
    ElMessage.error(errorMessage.value)
  } finally {
    installing.value = false
  }
}

async function unbanIp(jail: string, ip: string) {
  try {
    await ElMessageBox.confirm(t('fail2ban.unbanConfirm', { jail, ip }), t('fail2ban.unbanTitle'), {
      type: 'warning',
      confirmButtonText: t('fail2ban.unban'),
      cancelButtonText: t('common.cancel')
    })
  } catch {
    return
  }
  unbanning.value = `${jail}:${ip}`
  actionLoading.value = true
  errorMessage.value = ''
  try {
    const result = await window.electronAPI.fail2ban.unban(props.connectionId, jail, ip)
    if (!result.success || !result.data) throw new Error(result.error || t('fail2ban.unbanFailed'))
    if (result.data.overview) acceptOverview(result.data.overview)
    ElMessage.success(t('fail2ban.unbanned', { ip }))
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : t('fail2ban.unbanFailed')
    ElMessage.error(errorMessage.value)
  } finally {
    unbanning.value = ''
    actionLoading.value = false
  }
}

// SSH 防护（sshd Jail）
const sshdDialogVisible = ref(false)
const savingSshd = ref(false)
const sshdForm = ref({ maxRetry: 5, findTimeMinutes: 10, banTimeMinutes: 60, ignoreText: '' })
const DEFAULT_IGNORE = new Set(['127.0.0.1/8', '127.0.0.1', '::1'])
const canOperate = computed(
  () =>
    connected.value &&
    !installing.value &&
    !actionLoading.value &&
    !!overview.value &&
    (overview.value.environment.canSudo || !overview.value.environment.needsPrivilege)
)

function formatDuration(seconds: number | undefined) {
  if (seconds === undefined) return '-'
  if (seconds < 0) return t('fail2ban.permanent')
  if (seconds % 86400 === 0) return t('fail2ban.days', { count: seconds / 86400 })
  if (seconds % 3600 === 0) return t('fail2ban.hours', { count: seconds / 3600 })
  return t('fail2ban.minutes', { count: Math.round(seconds / 60) })
}

const sshdSummary = computed(() => {
  const sshd = overview.value?.sshd
  if (!sshd) return ''
  return t('fail2ban.sshdRule', {
    retry: sshd.maxRetry ?? '-',
    window: formatDuration(sshd.findTime),
    ban: formatDuration(sshd.banTime),
    ports: sshd.sshPorts || '22'
  })
})

const banTimeOptions = computed(() => {
  const options = [10, 60, 360, 1440, 10080, 43200, -1].map((value) => ({
    value,
    label: formatDuration(value < 0 ? -1 : value * 60)
  }))
  const current = sshdForm.value.banTimeMinutes
  if (!options.some((option) => option.value === current)) {
    options.unshift({ value: current, label: formatDuration(current < 0 ? -1 : current * 60) })
  }
  return options
})

const parseIgnoreIps = (text: string) =>
  [...new Set(text.split(/[\s,，;；]+/).map((item) => item.trim()).filter(Boolean))]

const selfWhitelisted = computed(() => {
  const ip = overview.value?.clientIp
  if (!ip) return true
  return parseIgnoreIps(sshdForm.value.ignoreText).some((rule) => ipMatchesRule(ip, rule))
})

const formSummary = computed(() =>
  t('fail2ban.sshdRulePreview', {
    retry: sshdForm.value.maxRetry,
    window: formatDuration(sshdForm.value.findTimeMinutes * 60),
    ban: formatDuration(sshdForm.value.banTimeMinutes < 0 ? -1 : sshdForm.value.banTimeMinutes * 60)
  })
)

function openSshdDialog() {
  const sshd = overview.value?.sshd
  const existing = (sshd?.ignoreIps || []).filter((ip) => !DEFAULT_IGNORE.has(ip))
  const clientIp = overview.value?.clientIp
  if (sshd?.active) {
    sshdForm.value = {
      maxRetry: sshd.maxRetry && sshd.maxRetry > 0 ? sshd.maxRetry : 5,
      findTimeMinutes: sshd.findTime && sshd.findTime > 0 ? Math.max(1, Math.round(sshd.findTime / 60)) : 10,
      banTimeMinutes:
        sshd.banTime === undefined ? 60 : sshd.banTime < 0 ? -1 : Math.max(1, Math.round(sshd.banTime / 60)),
      ignoreText: existing.join('\n')
    }
  } else {
    sshdForm.value = {
      maxRetry: 5,
      findTimeMinutes: 10,
      banTimeMinutes: 60,
      ignoreText: [...new Set([...existing, ...(clientIp ? [clientIp] : [])])].join('\n')
    }
  }
  sshdDialogVisible.value = true
}

function addClientIp() {
  const ip = overview.value?.clientIp
  if (!ip) return
  const current = sshdForm.value.ignoreText.trim()
  sshdForm.value.ignoreText = current ? `${current}\n${ip}` : ip
}

async function saveSshd() {
  if (!overview.value || savingSshd.value) return
  const ignoreIps = parseIgnoreIps(sshdForm.value.ignoreText)
  const clientIp = overview.value.clientIp
  if (clientIp && !ignoreIps.some((rule) => ipMatchesRule(clientIp, rule))) {
    try {
      await ElMessageBox.confirm(t('fail2ban.selfNotWhitelisted', { ip: clientIp }), t('fail2ban.enableSshProtect'), {
        type: 'warning',
        confirmButtonText: t('fail2ban.continue'),
        cancelButtonText: t('common.cancel')
      })
    } catch {
      return
    }
  }
  savingSshd.value = true
  actionLoading.value = true
  errorMessage.value = ''
  try {
    const result = await window.electronAPI.fail2ban.enableSshd(props.connectionId, {
      maxRetry: sshdForm.value.maxRetry,
      findTimeMinutes: sshdForm.value.findTimeMinutes,
      banTimeMinutes: sshdForm.value.banTimeMinutes,
      ignoreIps,
      sshPorts: overview.value.sshd.sshPorts
    })
    if (!result.success || !result.data) throw new Error(result.error || t('fail2ban.sshProtectFailed'))
    if (result.data.overview) acceptOverview(result.data.overview)
    selectedJailName.value = 'sshd'
    sshdDialogVisible.value = false
    ElMessage.success(t('fail2ban.sshProtectEnabled'))
    if (result.data.warnings?.length) {
      await ElMessageBox.alert(result.data.warnings.join('\n'), t('fail2ban.attention'), { type: 'warning' }).catch(
        () => undefined
      )
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : t('fail2ban.sshProtectFailed')
    errorMessage.value = message
    ElMessage.error({ message, duration: 8000 })
  } finally {
    savingSshd.value = false
    actionLoading.value = false
  }
}

async function disableSshd() {
  try {
    await ElMessageBox.confirm(t('fail2ban.disableSshConfirm'), t('fail2ban.disableSshProtect'), {
      type: 'warning',
      confirmButtonText: t('fail2ban.disableSshProtect'),
      cancelButtonText: t('common.cancel')
    })
  } catch {
    return
  }
  savingSshd.value = true
  actionLoading.value = true
  errorMessage.value = ''
  try {
    const result = await window.electronAPI.fail2ban.disableSshd(props.connectionId)
    if (!result.success || !result.data) throw new Error(result.error || t('fail2ban.sshProtectFailed'))
    if (result.data.overview) acceptOverview(result.data.overview)
    sshdDialogVisible.value = false
    ElMessage.success(t('fail2ban.sshProtectDisabled'))
  } catch (error) {
    const message = error instanceof Error ? error.message : t('fail2ban.sshProtectFailed')
    errorMessage.value = message
    ElMessage.error(message)
  } finally {
    savingSshd.value = false
    actionLoading.value = false
  }
}

function selectFirstJail() {
  selectedJailName.value = overview.value?.jails[0]?.name || ''
}

async function focusBannedIps() {
  query.value = ''
  selectFirstJail()
  await nextTick()
  searchInput.value?.focus?.()
}

watch(
  () => [props.connectionId, props.active] as const,
  ([connectionId, active]) => {
    if (connectionId && active) loadOverview()
  },
  { immediate: true }
)

onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now()
  }, 1000)
})

onUnmounted(() => {
  disposed = true
  if (timer) clearInterval(timer)
})
</script>

<style scoped>
.fail2ban-panel {
  height: 100%;
  min-width: 0;
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  color: var(--text-primary);
  background: var(--bg-main);
}

.fail2ban-header,
.fail2ban-toolbar,
.fail2ban-content {
  padding-left: 16px;
  padding-right: 16px;
}

.fail2ban-header {
  min-height: 58px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-bottom: 1px solid var(--border-color);
  background: linear-gradient(110deg, rgba(var(--primary-color-rgb), .09), transparent 55%), var(--bg-secondary);
}

.title-line,
.header-actions,
.connection-state,
.section-heading,
.jail-toolbar,
.detail-header,
.banned-heading,
.banned-row {
  display: flex;
  align-items: center;
}

.title-line { gap: 10px; }
.title-mark {
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border-radius: 9px;
  color: var(--primary-color);
  background: rgba(var(--primary-color-rgb), .14);
}
.fail2ban-header h3 { margin: 0; font-size: 15px; font-weight: 700; }
.fail2ban-header p { margin: 3px 0 0; color: var(--text-secondary); font-size: 11px; }
.header-actions { gap: 5px; }

.fail2ban-toolbar {
  min-height: 34px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: var(--text-tertiary);
  font-size: 11px;
  border-bottom: 1px solid var(--border-color);
}
.connection-state { gap: 6px; }
.state-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--danger-color); }
.connection-state.ready .state-dot { background: var(--success-color); box-shadow: 0 0 0 3px color-mix(in srgb, var(--success-color) 14%, transparent); }

.fail2ban-content { flex: 1; min-height: 0; overflow: auto; padding-top: 14px; padding-bottom: 18px; }
.summary-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.summary-card {
  min-width: 0;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  grid-template-rows: auto auto;
  gap: 2px 8px;
  padding: 11px;
  text-align: left;
  border: 1px solid var(--border-color);
  border-radius: 10px;
  color: inherit;
  background: var(--bg-secondary);
  cursor: pointer;
  transition: transform 160ms ease-out, border-color 160ms ease-out, background-color 160ms ease-out;
}
.summary-card:hover { border-color: rgba(var(--primary-color-rgb), .45); background: var(--bg-hover); }
.summary-card:active { transform: scale(.98); }
.summary-icon { grid-row: 1 / span 2; width: 27px; height: 27px; display: grid; place-items: center; border-radius: 8px; color: var(--primary-color); background: rgba(var(--primary-color-rgb), .12); }
.summary-card.is-success .summary-icon { color: var(--success-color); background: color-mix(in srgb, var(--success-color) 14%, transparent); }
.summary-card.is-warning .summary-icon { color: var(--warning-color); background: color-mix(in srgb, var(--warning-color) 14%, transparent); }
.summary-card.is-danger .summary-icon { color: var(--danger-color); background: color-mix(in srgb, var(--danger-color) 14%, transparent); }
.summary-copy { display: flex; flex-direction: column; min-width: 0; }
.summary-copy small, .summary-hint { color: var(--text-tertiary); font-size: 10px; }
.summary-copy strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15px; }
.summary-hint { grid-column: 2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.environment-card,
.install-card,
.jail-detail,
.beginner-note { margin-top: 12px; padding: 13px; border: 1px solid var(--border-color); border-radius: 11px; background: var(--bg-secondary); }
.section-heading, .jail-toolbar, .detail-header, .banned-heading { justify-content: space-between; gap: 10px; }
.eyebrow { display: block; color: var(--text-tertiary); font-size: 10px; letter-spacing: .08em; text-transform: uppercase; }
.section-heading h4, .jail-toolbar h4, .detail-header h4 { margin: 3px 0 0; font-size: 14px; }
.environment-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin-top: 12px; }
.environment-grid div, .detail-stats div { min-width: 0; padding: 8px 9px; border-radius: 8px; background: var(--bg-main); }
.environment-grid span, .detail-stats span { display: block; color: var(--text-tertiary); font-size: 10px; }
.environment-grid strong, .detail-stats strong { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 3px; font-size: 12px; }
.service-error { display: flex; flex-direction: column; gap: 4px; margin-top: 10px; padding: 8px 9px; border-radius: 8px; color: var(--danger-color); background: color-mix(in srgb, var(--danger-color) 9%, transparent); }
.service-error span { font-size: 10px; }
.service-error code { overflow-wrap: anywhere; color: inherit; font-family: var(--font-mono); font-size: 10px; line-height: 1.45; }

.install-card { display: flex; align-items: center; gap: 11px; border-color: rgba(var(--primary-color-rgb), .26); background: linear-gradient(110deg, rgba(var(--primary-color-rgb), .08), var(--bg-secondary)); }
.install-illustration { flex: 0 0 auto; width: 34px; height: 34px; display: grid; place-items: center; border-radius: 10px; color: var(--primary-color); background: rgba(var(--primary-color-rgb), .15); }
.install-copy { min-width: 0; flex: 1; }
.install-copy strong { display: block; font-size: 13px; }
.install-copy p { margin: 3px 0 0; color: var(--text-secondary); font-size: 11px; line-height: 1.45; }

.jail-toolbar { margin-top: 18px; }
.jail-search { width: min(230px, 50%); }
.jail-layout { display: grid; grid-template-columns: minmax(130px, .36fr) minmax(0, 1fr); gap: 9px; margin-top: 9px; }
.jail-list { min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.jail-item { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 9px 10px; border: 1px solid var(--border-color); border-radius: 9px; color: inherit; background: var(--bg-secondary); text-align: left; cursor: pointer; transition: border-color 160ms ease-out, background-color 160ms ease-out, transform 160ms ease-out; }
.jail-item:hover { border-color: rgba(var(--primary-color-rgb), .4); background: var(--bg-hover); }
.jail-item:active { transform: scale(.99); }
.jail-item.selected { border-color: var(--primary-color); background: rgba(var(--primary-color-rgb), .1); }
.jail-item-main { min-width: 0; display: flex; flex-direction: column; }
.jail-item-main strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.jail-item-main small { margin-top: 2px; color: var(--text-tertiary); font-size: 10px; }
.jail-item-count { min-width: 22px; padding: 3px 6px; border-radius: 999px; color: var(--text-secondary); background: var(--bg-main); text-align: center; font-size: 11px; }
.jail-item-count.danger { color: var(--danger-color); background: color-mix(in srgb, var(--danger-color) 14%, transparent); }
.jail-detail { min-width: 0; margin-top: 0; }
.detail-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin-top: 12px; }
.banned-heading { margin-top: 14px; color: var(--text-secondary); font-size: 11px; }
.banned-heading span { color: var(--text-tertiary); }
.banned-list { display: flex; flex-direction: column; gap: 5px; margin-top: 7px; }
.banned-row { justify-content: space-between; gap: 8px; padding: 7px 8px; border-radius: 7px; background: var(--bg-main); }
.banned-row code { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-primary); font-family: var(--font-mono); font-size: 11px; }
.beginner-note { display: flex; align-items: flex-start; gap: 7px; color: var(--text-secondary); font-size: 11px; line-height: 1.5; }
.beginner-note .el-icon { flex: 0 0 auto; margin-top: 1px; color: var(--success-color); }

@container (max-width: 640px) {
  .summary-grid, .environment-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .jail-layout { grid-template-columns: 1fr; }
  .jail-detail { margin-top: 0; }
  .jail-search { width: 52%; }
  .install-card { align-items: flex-start; flex-wrap: wrap; }
  .install-card .el-button { margin-left: 45px; }
}

.protect-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 12px;
  border: 1px solid color-mix(in srgb, var(--warning-color) 45%, var(--border-color));
  border-radius: 10px;
  background: color-mix(in srgb, var(--warning-color) 7%, var(--bg-secondary));
}
.protect-card.active {
  border-color: color-mix(in srgb, var(--success-color) 40%, var(--border-color));
  background: color-mix(in srgb, var(--success-color) 6%, var(--bg-secondary));
}
.protect-icon { flex: 0 0 auto; width: 27px; height: 27px; display: grid; place-items: center; border-radius: 8px; color: var(--warning-color); background: color-mix(in srgb, var(--warning-color) 14%, transparent); }
.protect-card.active .protect-icon { color: var(--success-color); background: color-mix(in srgb, var(--success-color) 14%, transparent); }
.protect-copy { flex: 1; min-width: 0; }
.protect-copy strong { display: block; font-size: 12px; }
.protect-copy p { margin: 2px 0 0; color: var(--text-secondary); font-size: 11px; line-height: 1.45; }
.sshd-form-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.sshd-form :deep(.el-input-number), .sshd-form :deep(.el-select) { width: 100%; }
.form-hint { margin: 4px 0 0; color: var(--text-tertiary); font-size: 11px; line-height: 1.45; }
.sshd-preview { margin: 0; padding: 8px 10px; border-radius: 8px; color: var(--text-primary); background: var(--bg-main); font-size: 12px; }
@container (max-width: 420px) {
  .protect-card { flex-wrap: wrap; }
  .protect-card .el-button { margin-left: 37px; }
}
@media (prefers-reduced-motion: reduce) {
  .summary-card, .jail-item { transition: none; }
}
</style>
