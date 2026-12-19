<template>
  <aside
    class="sidebar"
    :data-display="navigationMode"
    :data-layout="layout"
    :data-theme="currentAppearance"
  >
    <header class="rail-head">
      <button
        v-if="canCollapse && layout === 'icons'"
        class="rail-mark collapse"
        :title="t('navigation.expand')"
        :aria-label="t('navigation.expand')"
        @click="collapsed = false"
      >
        <ShellIcon name="brand" />
      </button>
      <span v-else-if="layout !== 'text'" class="rail-mark"><ShellIcon name="brand" /></span>
      <strong v-if="layout !== 'icons'">MShell</strong>
      <button
        v-if="canCollapse && layout !== 'icons'"
        class="collapse"
        :title="t('navigation.collapse')"
        :aria-label="t('navigation.collapse')"
        @click="collapsed = true"
      >
        <el-icon><ArrowLeft /></el-icon>
      </button>
    </header>
    <nav
      v-for="group in sections"
      :key="group.key"
      class="rail-section"
      :aria-label="t(`navigation.${group.key}`)"
    >
      <div v-if="layout !== 'icons'" class="section-label">{{ t(`navigation.${group.key}`) }}</div>
      <el-tooltip
        v-for="item in group.items"
        :key="item"
        :content="t(`navigation.${item}`)"
        placement="right"
        :show-after="240"
        :disabled="layout !== 'icons'"
      >
        <button
          class="nav-item"
          :class="{ 'is-active': activeMenu === item }"
          :aria-current="activeMenu === item ? 'page' : undefined"
          :aria-label="t(`navigation.${item}`)"
          @click="emit('menuSelect', item)"
        >
          <ShellIcon v-if="layout !== 'text'" class="nav-icon" :name="item" />
          <span v-if="layout !== 'icons'" class="nav-label">{{ t(`navigation.${item}`) }}</span>
        </button>
      </el-tooltip>
    </nav>
    <footer class="rail-foot">
      <el-tooltip
        :content="`${t('navigation.about')} MShell · ${appVersion}`"
        placement="right"
        :show-after="240"
      >
        <button class="about-button" :aria-label="t('settings.about')" @click="emit('aboutSelect')">
          <ShellIcon v-if="layout !== 'text'" class="about-icon" name="about" />
          <span v-if="layout !== 'icons'" class="about-label"
            >{{ t('navigation.about') }} · {{ appVersion }}</span
          >
        </button>
      </el-tooltip>
    </footer>
  </aside>
</template>
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowLeft } from '@element-plus/icons-vue'
import { version as packageVersion } from '../../../package.json'
import { currentAppearance, navigationMode } from '@/utils/app-appearance'
import { useAppStore } from '@/stores/app'
import ShellIcon from './ShellIcon.vue'

const props = defineProps<{ compact?: boolean }>()
const emit = defineEmits<{ menuSelect: [index: string]; aboutSelect: [] }>()
const sections = [
  {
    key: 'workspace',
    items: [
      'sessions',
      'templates',
      'sftp',
      'port-forward',
      'snippets',
      'lazy-scripts',
      'statistics',
      'tasks',
      'workflows'
    ]
  },
  { key: 'system', items: ['keys', 'logs', 'settings'] }
] as const
const { t } = useI18n()
const store = useAppStore()
const activeMenu = computed(() => (store.activeView === 'hosts' ? 'sessions' : store.activeView))
const appVersion = ref('v' + packageVersion)
const compactWindow = window.matchMedia('(max-width: 1080px)')
const collapsed = ref(compactWindow.matches)
const canCollapse = computed(
  () =>
    navigationMode.value === 'auto' &&
    !props.compact &&
    ['minimal', 'aurora', 'orbit'].includes(currentAppearance.value)
)
const layout = computed(() =>
  navigationMode.value !== 'auto'
    ? navigationMode.value
    : canCollapse.value && !collapsed.value
      ? 'both'
      : 'icons'
)
const resize = () => {
  collapsed.value = compactWindow.matches
}
onMounted(async () => {
  compactWindow.addEventListener('change', resize)
  try {
    const version = await window.electronAPI.app?.getVersion?.()
    if (version) appVersion.value = 'v' + version
  } catch (error) {
    console.error('Failed to get app version:', error)
  }
})
onUnmounted(() => compactWindow.removeEventListener('change', resize))
</script>
<style scoped>
.sidebar {
  width: var(--rail-icons);
  height: 100%;
  display: flex;
  flex: none;
  flex-direction: column;
  position: relative;
  z-index: 10;
  background: var(--surface-panel);
  border-right: 1px solid var(--line-default);
  overflow: auto;
  scrollbar-width: thin;
  --hit: min(var(--rail-row), calc((100vh - var(--shell-header-height) - 72px) / 13));
  --gap: clamp(2px, calc((100vh - 630px) / 32), var(--rail-gap));
  --pad: var(--rail-pad);
}
.sidebar[data-layout='text'] {
  width: var(--rail-text);
}
.sidebar[data-layout='both'] {
  width: var(--rail-both);
}
.rail-head,
.nav-item,
.about-button,
.rail-mark,
.collapse {
  display: flex;
  align-items: center;
  gap: var(--rail-space);
  flex: none;
}
.rail-head {
  height: var(--shell-header-height);
  padding: 0 calc(var(--pad) + 9px);
  color: var(--text-primary);
  font-size: 17px;
  letter-spacing: -0.3px;
}
button {
  cursor: pointer;
  font: inherit;
  color: inherit;
  border: none;
  background: none;
  padding: 0;
}
button:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: -2px;
}
.rail-mark {
  color: var(--primary-color);
  font-size: var(--rail-logo);
  justify-content: center;
}
.collapse:not(.rail-mark) {
  margin-left: auto;
  width: 24px;
  height: 24px;
  color: var(--text-secondary);
  justify-content: center;
  font-size: 14px;
}
.collapse:hover {
  background: var(--bg-hover);
  color: var(--primary-color);
}
.rail-section {
  display: flex;
  flex-direction: column;
  gap: var(--gap);
  flex: none;
  margin-top: 10px;
  padding-inline: var(--pad);
}
.rail-section + .rail-section {
  margin-top: auto;
  padding-top: 12px;
}
.rail-foot {
  flex: none;
  padding: 6px var(--pad);
  margin-top: 6px;
  border-top: 1px solid var(--line-subtle);
}
.section-label {
  font-size: 11px;
  margin: 4px 10px 6px;
  color: var(--text-tertiary);
  line-height: 16px;
  letter-spacing: 0.04em;
}
.nav-item,
.about-button {
  width: 100%;
  height: var(--hit);
  min-height: 30px;
  padding-inline: 10px;
  font-size: var(--rail-type);
  border-radius: var(--rail-radius);
  color: var(--text-secondary);
  position: relative;
  white-space: nowrap;
  text-align: left;
  transition:
    color 110ms ease,
    background-color 110ms ease;
}
.about-button {
  font-size: 12px;
}
.nav-icon {
  font-size: var(--rail-glyph);
}
.about-icon {
  font-size: var(--rail-glyph);
}
.nav-label,
.about-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: 1.4;
}
[data-layout='icons'] :is(.rail-head, .nav-item, .about-button) {
  padding-inline: 0;
  justify-content: center;
}
.nav-item:hover,
.about-button:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.nav-item.is-active {
  font-weight: 600;
  color: var(--primary-color);
}
.nav-item.is-active::before,
.nav-item.is-active::after {
  position: absolute;
  pointer-events: none;
}
/* Modern: round outline glyphs, inset primary selection and a slim outer marker. */
[data-theme='modern'] {
  --rail-icons: 62px;
  --rail-text: 158px;
  --rail-both: 194px;
  --rail-row: 40px;
  --rail-gap: 5px;
  --rail-pad: 9px;
  --rail-space: 11px;
  --rail-type: 13px;
  --rail-glyph: 21px;
  --rail-logo: 24px;
  --rail-radius: 12px;
}
[data-theme='modern'] .rail-mark {
  width: 33px;
  height: 33px;
  font-size: 30px;
}
[data-theme='modern'] .is-active {
  background: rgba(var(--primary-color-rgb), 0.13);
}
[data-theme='modern'] .is-active::before {
  content: '';
  left: calc(-1 * var(--pad));
  width: 4px;
  height: 55%;
  border-radius: 0 4px 4px 0;
  background: var(--primary-color);
}
/* Compact: a continuous tool rack with crosshair corners. */
[data-theme='terminal'] {
  --rail-icons: 46px;
  --rail-text: 154px;
  --rail-both: 184px;
  --rail-row: 32px;
  --rail-gap: 2px;
  --rail-pad: 4px;
  --rail-space: 8px;
  --rail-type: 12px;
  --rail-glyph: 18px;
  --rail-logo: 23px;
  --rail-radius: 0px;
  font-family: var(--font-mono);
  background: var(--terminal-shell-bg);
  border-right-color: var(--line-strong);
}
[data-theme='terminal'] .rail-head {
  border-bottom: 1px solid var(--line-strong);
}
[data-theme='terminal'] .rail-section {
  margin-top: 5px;
}
[data-theme='terminal'] .rail-section + .rail-section {
  margin-top: auto;
}
[data-theme='terminal'] .section-label {
  text-transform: uppercase;
  margin-inline: 6px;
}
[data-theme='terminal'] .is-active {
  background: rgba(var(--primary-color-rgb), 0.09);
}
[data-theme='terminal'] .is-active::before,
[data-theme='terminal'] .is-active::after {
  content: '';
  height: 6px;
  width: 6px;
  border: 2px solid currentColor;
}
[data-theme='terminal'] .is-active::before {
  top: 1px;
  left: 1px;
  border-right: 0;
  border-bottom: 0;
}
[data-theme='terminal'] .is-active::after {
  bottom: 1px;
  right: 1px;
  border-top: 0;
  border-left: 0;
}
/* Retro: pixel art and raised keys with a recessed selected key. */
[data-theme='minimal'] {
  --rail-icons: 56px;
  --rail-text: 166px;
  --rail-both: 192px;
  --rail-row: 35px;
  --rail-gap: 4px;
  --rail-pad: 7px;
  --rail-space: 10px;
  --rail-type: 12px;
  --rail-glyph: 16px;
  --rail-logo: 24px;
  --rail-radius: 1px;
  font-family: var(--font-mono);
  background: var(--minimal-shell-bg);
  border-right: 3px double var(--line-strong);
}
[data-theme='minimal'] .rail-head {
  border-bottom: 3px double var(--line-strong);
  font-family: var(--font-mono);
}
[data-theme='minimal'] .section-label {
  text-transform: uppercase;
  letter-spacing: 0.1em;
}
[data-theme='minimal'] :is(.nav-item, .about-button) {
  border: 1px solid var(--line-default);
  box-shadow:
    inset 1px 1px var(--line-strong),
    inset -1px -1px var(--line-subtle);
  background: var(--minimal-shell-panel);
}
[data-theme='minimal'] button:hover {
  color: var(--primary-color);
  background: var(--minimal-shell-panel-alt);
}
[data-theme='minimal'] .nav-item.is-active {
  color: var(--on-primary);
  background: var(--primary-color);
  box-shadow: inset 2px 2px rgba(0, 0, 0, 0.27);
  border-color: var(--line-strong);
}
/* Aurora: a floating glass dock with luminous, two-layer glyphs. */
[data-theme='aurora'] {
  --rail-icons: 72px;
  --rail-text: 174px;
  --rail-both: 214px;
  --rail-row: 40px;
  --rail-gap: 6px;
  --rail-pad: 9px;
  --rail-space: 12px;
  --rail-type: 13px;
  --rail-glyph: 21px;
  --rail-logo: 28px;
  --rail-radius: 16px;
  background:var(--surface-panel);
  border:1px solid var(--line-subtle);
  border-radius:20px;
  height:calc(100% - 24px);
  margin:12px 0 12px 12px;
  box-shadow:var(--shadow-sm);
}
[data-theme='aurora'] .rail-mark { color: var(--primary-color); }
[data-theme='aurora'] .rail-head {border-bottom:1px solid var(--line-subtle)}
[data-theme='aurora'] .nav-item.is-active {
  background:rgba(var(--primary-color-rgb),.12);
  color:var(--primary-color);
}
[data-theme='aurora'] .rail-foot {
  border: 0;
}
/* Orbit: faceted marks on a continuous vertical route. */
[data-theme='orbit'] {
  --rail-icons: 60px;
  --rail-text: 164px;
  --rail-both: 206px;
  --rail-row: 38px;
  --rail-gap: 4px;
  --rail-pad: 9px;
  --rail-space: 11px;
  --rail-type: 13px;
  --rail-glyph: 20px;
  --rail-logo: 29px;
  --rail-radius: 8px;
}
[data-theme='orbit'] .nav-item.is-active {
  color: var(--primary-color);
  background: rgba(var(--primary-color-rgb), 0.12);
}
[data-theme='orbit'] .nav-item.is-active:after {
  content: '';
  right: 8px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
[data-theme='orbit'][data-layout='icons'] .nav-item.is-active:after {
  right: 2px;
  top: 2px;
}
[data-theme='orbit'] .rail-head {
  border-bottom: 1px solid var(--line-subtle);
}
[data-theme='orbit'] .section-label {
  text-transform: uppercase;
  font-size: 10px;
  letter-spacing: 0.14em;
}
/* Zen: no button chrome, just a prompt and fine rules. */
[data-theme='zen'] {
  --rail-icons: 42px;
  --rail-text: 152px;
  --rail-both: 180px;
  --rail-row: 31px;
  --rail-gap: 6px;
  --rail-pad: 3px;
  --rail-space: 8px;
  --rail-type: 12px;
  --rail-glyph: 17px;
  --rail-logo: 19px;
  --rail-radius: 0px;
  background: var(--surface-app);
  font-family: var(--font-mono);
}
[data-theme='zen'] .section-label {
  display: none;
}
[data-theme='zen'] .nav-item.is-active {
  color: var(--text-primary);
  box-shadow: inset 2px 0 currentColor;
}
[data-theme='zen'] .rail-section + .rail-section {
  border-top: 1px solid var(--line-subtle);
}
[data-theme='zen'] .rail-foot {
  border: 0;
}
@media (max-height: 800px) {
  .section-label {
    display: none;
  }
  .rail-section {
    margin-top: 4px;
  }
  .rail-section + .rail-section {
    padding-top: 6px;
  }
  .rail-foot {
    margin-top: 2px;
    padding-block: 3px;
  }
  .sidebar {
    --gap: 2px;
  }
}
@media (prefers-reduced-motion: reduce) {
  button {
    transition: none;
  }
}
</style>
