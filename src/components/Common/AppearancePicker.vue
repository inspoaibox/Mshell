<template>
  <section class="appearance-picker">
    <div class="appearance-heading">
      <h3>{{ t('appearance.title') }}</h3>
      <div class="modes" role="radiogroup" :aria-label="t('appearance.mode')">
        <label v-for="mode in modes" :key="mode.id" class="mode">
          <input v-model="theme" type="radio" name="shell-theme" :value="mode.id" />
          <el-icon aria-hidden="true"><component :is="mode.icon" /></el-icon>
          {{ t(`appearance.${mode.id}`) }}
        </label>
      </div>
    </div>
    <div class="styles" role="radiogroup" :aria-label="t('appearance.title')">
      <label v-for="style in styles" :key="style.id" class="style-choice">
        <input v-model="appearance" type="radio" name="shell-appearance" :value="style.id" />
        <svg class="sample appearance-preview" :class="`appearance-preview-${style.id}`" viewBox="0 0 200 88" aria-hidden="true">
          <rect width="200" height="88" fill="var(--preview-surface)" />
          <g v-if="style.id === 'zen'">
            <rect width="200" height="88" fill="var(--preview-terminal-bg)" />
            <path d="M0 13H200 M0 80H200" stroke="var(--preview-rail)" />
            <path d="M6 7h32m7 0h30M8 25h46m-46 8h88M8 41h68m-68 9h52M8 83h22" stroke="var(--preview-terminal-text)" stroke-width="3" />
            <path d="M5 12h35M8 61l4 3-4 3m10 0h6" fill="none" stroke="currentColor" stroke-width="2" />
          </g>
          <g v-else-if="style.id === 'orbit'">
            <rect width="35" height="88" fill="var(--preview-rail)" />
            <path d="M6 9h22M6 23h19m-19 9h23m-23 9h16M6 76h22M42 9h66" stroke="currentColor" stroke-width="4" />
            <g v-for="n in 6" :key="n" :transform="`translate(${42+(n-1)%3*52} ${n>3 ? 54 : 22})`">
              <rect width="47" height="26" rx="4" fill="var(--preview-rail)" />
              <circle cx="9" cy="9" r="4" fill="currentColor" />
              <path d="M17 9h22M6 18h26" stroke="var(--preview-ink)" stroke-width="3" />
            </g>
          </g>
          <g v-else-if="style.id === 'aurora'">
            <rect x="3" y="4" width="24" height="80" rx="6" fill="var(--preview-rail)"/>
            <path d="M9 13h12M9 23h12M9 33h12M9 43h12M9 75h12" stroke="currentColor" stroke-width="3"/>
            <rect x="32" y="6" width="162" height="32" rx="7" fill="#123954" />
            <path d="M76 31Q110 4 142 20T192 10" fill="none" stroke="#72e9d3" stroke-width="3"/>
            <path d="M43 18h27M43 27h16" stroke="#d7fffa" stroke-width="4"/>
            <rect x="32" y="43" width="105" height="40" rx="7" fill="var(--preview-rail)"/>
            <rect x="142" y="43" width="52" height="40" rx="7" fill="var(--preview-rail)"/>
            <path d="M42 54h64M42 64h48M42 74h71M151 54h29M151 64h21" stroke="currentColor" stroke-width="3"/>
          </g>
          <g v-else-if="style.id === 'minimal'">
            <path d="M0 0h200v11H0zM0 81h200v7H0z" fill="currentColor" />
            <path d="M4 15h23v60H4zM31 15h102v60H31zM138 15h58v60h-58z" fill="var(--preview-rail)" stroke="currentColor"/>
            <path d="M10 24h11m-11 11h11m-11 11h11M35 20h94M35 30h44m6 0h42M35 40h43m6 0h42M35 50h43m6 0h42M142 22h47M142 32h35M142 42h28" stroke="currentColor" stroke-width="3"/>
          </g>
          <g v-else-if="style.id === 'terminal'">
            <path d="M0 0h16v88H0zM20 0h43v78H20zM67 0h133v78H67z" fill="var(--preview-terminal-bg)"/>
            <path d="M5 8h6M5 17h6M5 26h6M5 35h6M5 44h6M5 53h6M25 7h32M72 9h119M71 83h47M155 83h37" stroke="currentColor" stroke-width="3"/>
            <path v-for="n in 6" :key="n" :d="`M25 ${n*9+8}h28m18 0h44m12 0h37m10 0h15`" stroke="var(--preview-terminal-text)" stroke-width="2" />
          </g>
          <g v-else>
            <rect :width="style.nav" height="88" fill="var(--preview-rail)" />
            <rect x="6" y="6" width="8" height="8" rx="2" fill="currentColor" />
            <g v-for="n in 5" :key="n" :transform="`translate(0 ${n * 11 + 12})`">
              <rect x="7" width="6" height="6" rx="1" fill="currentColor" :opacity="n === 1 ? 1 : .35" />
              <rect v-if="style.nav > 24" x="17" y="1" :width="style.nav - 23" height="4" rx="1" fill="currentColor" opacity=".45" />
            </g>
            <g :transform="`translate(${style.nav} 0)`">
              <rect x="6" y="7" width="33" height="5" rx="2" fill="currentColor" opacity=".55" />
              <g v-for="n in style.rows" :key="n" :transform="`translate(5 ${19 + (n-1)*style.step})`">
                <rect v-if="n === 2" width="37" :height="style.step-2" :rx="style.round" fill="currentColor" opacity=".2" />
                <circle cx="5" :cy="style.step/2-1" r="2" fill="currentColor" />
                <rect x="11" :y="style.step/2-3" :width="n%2 ? 18 : 22" height="4" rx="1" fill="var(--preview-ink)" opacity=".6" />
              </g>
            </g>
            <g :transform="`translate(${style.nav + 48} 0)`">
              <rect y="4" width="34" height="10" :rx="style.round" fill="currentColor" opacity=".45" />
              <rect x="37" y="4" width="29" height="10" :rx="style.round" fill="var(--preview-ink)" opacity=".15" />
              <rect y="17" :width="147 - style.nav" height="66" :rx="style.round" fill="var(--preview-terminal-bg)" />
              <path d="M8 26l3 3-3 3m6 0h5m-11 9h28m4 0h17M8 49h43M8 63l3 3-3 3m6 0h5" stroke="var(--preview-terminal-text)" stroke-width="2" fill="none" />
              <path d="M24 29h33m-2 20h10" stroke="var(--preview-terminal-accent)" stroke-width="3" />
            </g>
          </g>
        </svg>
        <span class="style-name"><span class="sample-name"><ShellIcon :appearance="style.id" name="sessions" />{{ t(`appearance.${style.id}`) }}</span>
          <el-icon v-if="appearance === style.id" aria-hidden="true"><CircleCheckFilled /></el-icon>
        </span>
        <span class="style-detail">{{ t(`appearance.${style.id}Hint`) }}</span>
      </label>
    </div>
    <div class="appearance-heading navigation-heading">
      <h3>{{ t('appearance.navigation') }}</h3>
      <div class="modes" role="radiogroup" :aria-label="t('appearance.navigation')">
        <label v-for="mode in navigationModes" :key="mode" class="mode">
          <input v-model="navigation" type="radio" name="navigation-mode" :value="mode" />
          {{ t('appearance.navigationModes.' + mode) }}
        </label>
      </div>
    </div>
    <p>{{ t('appearance.hint') }}</p>
  </section>
</template>

<script setup lang="ts">
import ShellIcon from './ShellIcon.vue'
import { useI18n } from 'vue-i18n'
import { CircleCheckFilled, Monitor, Moon, Sunny } from '@element-plus/icons-vue'
import { navigationModes, type NavigationMode, type AppAppearance, type AppColorTheme } from '@/utils/app-appearance'

const navigation = defineModel<NavigationMode>('navigation', { required: true })
const theme = defineModel<AppColorTheme>('theme', { required: true })
const appearance = defineModel<AppAppearance>('appearance', { required: true })
const { t } = useI18n()
const modes = [
  { id: 'auto', icon: Monitor },
  { id: 'light', icon: Sunny },
  { id: 'dark', icon: Moon }
] as const
const styles = [
  { id: 'modern', nav: 20, rows: 4, step: 16, round: 3 },
  { id: 'terminal', nav: 18, rows: 6, step: 11, round: 1 },
  { id: 'minimal', nav: 39, rows: 5, step: 13, round: 0 },
  { id: 'aurora', nav: 44, rows: 4, step: 17, round: 5 },
  { id: 'orbit', nav: 35, rows: 0, step: 0, round: 4 },
  { id: 'zen', nav: 0, rows: 0, step: 0, round: 0 }
] as const
</script>

<style scoped>
.appearance-picker { container-type: inline-size; }
.appearance-heading, .style-name, .mode, .modes { display: flex; align-items: center; }
.appearance-heading, .style-name { justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.appearance-heading { margin-bottom: 14px; }
.navigation-heading { margin: 18px 0 0; }
.navigation-heading .modes { flex-wrap: wrap; }
h3 { font-size: 16px; font-weight: 600; }
.modes { padding: 3px; border: 1px solid var(--border-medium); border-radius: var(--radius-md); background: var(--bg-secondary); }
.mode, .style-choice { position: relative; color: var(--text-secondary); cursor: pointer; }
.mode { gap: 6px; padding: 6px 12px; font-size: 13px; border-radius: var(--radius-sm); }
.mode:has(:checked) { background: var(--bg-tertiary); color: var(--text-primary); box-shadow: inset 0 0 0 1px var(--border-medium); }
.sample-name {display:flex;align-items:center;gap:7px}
.sample-name .shell-icon {font-size:17px}
.mode:has(:checked) .el-icon, .style-name .el-icon { color: var(--primary-color); }
input { position: absolute; inset: 0; width: 100%; height: 100%; cursor: pointer; opacity: 0; }
label:has(:focus-visible) { outline: 2px solid var(--primary-color); outline-offset: 3px; }
.styles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.style-choice { display: flex; flex-direction: column; padding: 10px 10px 12px; border-radius: var(--radius-lg); border: 1px solid var(--border-medium); background: var(--bg-secondary); }
.style-choice:has(:checked) { border-color: var(--primary-color); box-shadow: inset 0 0 0 1px var(--primary-color); background: rgba(var(--primary-color-rgb), .08); }
.style-name { color: var(--text-primary); margin: 10px 2px 2px; font-size: 14px; font-weight: 600; }
.style-name .el-icon { font-size: 17px; }
.style-detail, p { font-size: 12px; line-height: 1.5; color: var(--text-secondary); }
.style-detail { margin-inline: 2px; }
p { margin-top: 12px; }
/* 预览色板（--preview-*）在 styles/variables.css 的"外观选择器预览色板"中按外观 × 模式定义 */
.sample { width: 100%; border-radius: var(--radius-sm); color: var(--preview-accent); }
@media (hover: hover) and (pointer: fine) {
  .style-choice:hover { border-color: var(--primary-color); }
  .mode:hover { color: var(--text-primary); }
}
@container (max-width: 710px) {
  .styles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .style-choice { display: grid; grid-template-columns: 40% 1fr; column-gap: 8px; align-items: center; padding: 10px; }
  .style-name { margin-top: 0; align-self: end; }
  .style-detail { align-self: start; }
  .sample { grid-row: span 2; }
}
@container (max-width: 520px) {
  .styles { grid-template-columns: 1fr; }
  .style-choice { grid-template-columns: 110px 1fr; }
}
</style>
