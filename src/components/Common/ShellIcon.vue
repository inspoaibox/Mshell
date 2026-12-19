<template>
  <img
    v-if="useLogo"
    class="shell-icon shell-logo"
    :src="logoImg"
    alt=""
    aria-hidden="true"
    draggable="false"
  />
  <svg
    v-else
    class="shell-icon"
    :class="`is-${set.mode}`"
    :data-family="family"
    :data-glyph="name"
    :viewBox="set.viewBox"
    aria-hidden="true"
    focusable="false"
  >
    <path
      v-for="([d, opacity], index) in set.icons[name]"
      :key="index"
      :d="d"
      :opacity="opacity"
    />
  </svg>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import logoImg from '@/assets/logo.png'
import { currentAppearance, type AppAppearance } from '@/utils/app-appearance'
import { shellIcons, type ShellIconName } from './shell-icons'

const props = defineProps<{ name: ShellIconName; appearance?: AppAppearance }>()
const family = computed(() => props.appearance ?? currentAppearance.value)
const set = computed(() => shellIcons[family.value])
// 品牌位：现代、极光、星舰显示应用 logo；简洁（同时用作搜索提示符）、复古、纯粹用各自风格的终端符号
const LOGO_FAMILIES: AppAppearance[] = ['modern', 'aurora', 'orbit']
const useLogo = computed(() => props.name === 'brand' && LOGO_FAMILIES.includes(family.value))
</script>
<style scoped>
.shell-icon {
  display: block;
  flex: none;
  width: 1em;
  height: 1em;
}
.shell-logo {
  object-fit: contain;
  border-radius: 22%;
  user-select: none;
}
.is-stroke {
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.is-fill {
  fill: currentColor;
  stroke: none;
}
/*
 * 现代：功能图标按模块着色（浅色背景与深色背景上的对比度均 ≥ 3:1），
 * 操作类图标（新建、导入、搜索等）仍跟随文字颜色，放在主按钮里也不会冲突。
 */
[data-family='modern'][data-glyph='sessions'] { color: #3b82f6; }
[data-family='modern'][data-glyph='templates'] { color: #8b5cf6; }
[data-family='modern'][data-glyph='sftp'] { color: #d97706; }
[data-family='modern'][data-glyph='port-forward'] { color: #0d9488; }
[data-family='modern'][data-glyph='snippets'] { color: #d946ef; }
[data-family='modern'][data-glyph='lazy-scripts'] { color: #ea580c; }
[data-family='modern'][data-glyph='statistics'] { color: #16a34a; }
[data-family='modern'][data-glyph='tasks'] { color: #0284c7; }
[data-family='modern'][data-glyph='workflows'] { color: #6366f1; }
[data-family='modern'][data-glyph='keys'] { color: #e11d48; }
[data-family='modern']:is([data-glyph='logs'], [data-glyph='settings'], [data-glyph='about']) { color: #64748b; }
:global(:root.dark) [data-family='modern'][data-glyph='sessions'] { color: #60a5fa; }
:global(:root.dark) [data-family='modern'][data-glyph='templates'] { color: #a78bfa; }
:global(:root.dark) [data-family='modern'][data-glyph='sftp'] { color: #f59e0b; }
:global(:root.dark) [data-family='modern'][data-glyph='port-forward'] { color: #2dd4bf; }
:global(:root.dark) [data-family='modern'][data-glyph='snippets'] { color: #e879f9; }
:global(:root.dark) [data-family='modern'][data-glyph='lazy-scripts'] { color: #fb923c; }
:global(:root.dark) [data-family='modern'][data-glyph='statistics'] { color: #4ade80; }
:global(:root.dark) [data-family='modern'][data-glyph='tasks'] { color: #38bdf8; }
:global(:root.dark) [data-family='modern'][data-glyph='workflows'] { color: #818cf8; }
:global(:root.dark) [data-family='modern'][data-glyph='keys'] { color: #fb7185; }
:global(:root.dark) [data-family='modern']:is([data-glyph='logs'], [data-glyph='settings'], [data-glyph='about']) { color: #94a3b8; }
/* 简洁：更细的线条，紧凑列表里不显得笨重 */
[data-family='terminal'] {
  stroke-width: 1.6;
}
/* 复古：像素图标保持硬边 */
[data-family='minimal'] {
  shape-rendering: crispEdges;
}
</style>
