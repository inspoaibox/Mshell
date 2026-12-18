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
        <svg class="sample" :class="style.id" viewBox="0 0 200 88" aria-hidden="true">
          <rect width="200" height="88" fill="var(--surface)" />
          <rect :width="style.nav" height="88" fill="var(--rail)" />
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
              <rect x="11" :y="style.step/2-3" :width="n%2 ? 18 : 22" height="4" rx="1" fill="var(--ink)" opacity=".6" />
            </g>
          </g>
          <g :transform="`translate(${style.nav + 48} 0)`">
            <rect y="4" width="34" height="10" :rx="style.round" fill="currentColor" opacity=".45" />
            <rect x="37" y="4" width="29" height="10" :rx="style.round" fill="var(--ink)" opacity=".15" />
            <rect y="17" :width="147 - style.nav" height="66" :rx="style.round" fill="#101624" />
            <path d="M8 26l3 3-3 3m6 0h5m-11 9h28m4 0h17M8 49h43M8 63l3 3-3 3m6 0h5" stroke="#a5b6d0" stroke-width="2" fill="none" />
            <path d="M24 29h33m-2 20h10" stroke="#71dabe" stroke-width="3" />
          </g>
        </svg>
        <span class="style-name">{{ t(`appearance.${style.id}`) }}
          <el-icon v-if="appearance === style.id" aria-hidden="true"><CircleCheckFilled /></el-icon>
        </span>
        <span class="style-detail">{{ t(`appearance.${style.id}Hint`) }}</span>
      </label>
    </div>
    <p>{{ t('appearance.hint') }}</p>
  </section>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { CircleCheckFilled, Monitor, Moon, Sunny } from '@element-plus/icons-vue'
import type { AppAppearance, AppColorTheme } from '@/utils/app-appearance'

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
  { id: 'aurora', nav: 44, rows: 4, step: 17, round: 5 }
] as const
</script>

<style scoped>
.appearance-picker { container-type: inline-size; }
.appearance-heading, .style-name, .mode, .modes { display: flex; align-items: center; }
.appearance-heading, .style-name { justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.appearance-heading { margin-bottom: 14px; }
h3 { font-size: 16px; font-weight: 600; }
.modes { padding: 3px; border: 1px solid var(--border-medium); border-radius: var(--radius-md); background: var(--bg-secondary); }
.mode, .style-choice { position: relative; color: var(--text-secondary); cursor: pointer; }
.mode { gap: 6px; padding: 6px 12px; font-size: 13px; border-radius: var(--radius-sm); }
.mode:has(:checked) { background: var(--bg-tertiary); color: var(--text-primary); box-shadow: inset 0 0 0 1px var(--border-medium); }
.mode:has(:checked) .el-icon, .style-name .el-icon { color: var(--primary-color); }
input { position: absolute; inset: 0; width: 100%; height: 100%; cursor: pointer; opacity: 0; }
label:has(:focus-visible) { outline: 2px solid var(--primary-color); outline-offset: 3px; }
.styles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.style-choice { display: flex; flex-direction: column; padding: 10px 10px 12px; border-radius: var(--radius-lg); border: 1px solid var(--border-medium); background: var(--bg-secondary); }
.style-choice:has(:checked) { border-color: var(--primary-color); box-shadow: inset 0 0 0 1px var(--primary-color); background: rgba(var(--primary-color-rgb), .08); }
.style-name { color: var(--text-primary); margin: 10px 2px 2px; font-size: 14px; font-weight: 600; }
.style-name .el-icon { font-size: 17px; }
.style-detail, p { font-size: 12px; line-height: 1.5; color: var(--text-secondary); }
.style-detail { margin-inline: 2px; }
p { margin-top: 12px; }
.sample { width: 100%; border-radius: var(--radius-sm); --ink: #b9c4d4; }
.modern { --surface: #25334a; --rail: #18243a; color: #38bdf8; }
.terminal { --surface: #132724; --rail: #071614; color: #48e6b1; }
.minimal { --surface: #382f24; --rail: #231e18; color: #e5ae6c; }
.aurora { --surface: #303457; --rail: #222442; color: #aaaaff; }
html.light-theme .sample { --ink: #42506b; }
html.light-theme .modern { --surface: #e5eef9; --rail: #cddff4; color: #0369a1; }
html.light-theme .terminal { --surface: #e5f3ea; --rail: #cee6d9; color: #047857; }
html.light-theme .minimal { --surface: #eee5d1; --rail: #e1d3b6; color: #765735; }
html.light-theme .aurora { --surface: #ececff; --rail: #d6d8ff; color: #6258e8; }
@media (hover: hover) and (pointer: fine) {
  .style-choice:hover { border-color: var(--primary-color); }
  .mode:hover { color: var(--text-primary); }
}
@container (max-width: 775px) {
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
