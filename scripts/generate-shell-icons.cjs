#!/usr/bin/env node
/**
 * 生成 src/components/Common/shell-icons.ts：每种外观使用一套与其风格契合的开源图标。
 *
 * 用法：先把各图标包解压到同一目录（npm pack 后 tar -xzf），再运行
 *   node scripts/generate-shell-icons.cjs --src <解压目录>
 *
 *   现代 modern    Lucide            ISC         2px 圆角线性
 *   简洁 terminal  Tabler Icons      MIT         1.5px 细线
 *   复古 minimal   Pixelarticons     MIT         像素
 *   极光 aurora    Phosphor Duotone  MIT         柔和双色
 *   星舰 orbit     Remix Icon Fill   Remix Icon License v1.0  实心几何
 *   纯粹 zen       Phosphor Light    MIT         极细线
 */
const fs = require('fs')
const path = require('path')

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, value, index, list) => (value.startsWith('--') ? [...pairs, [value.slice(2), list[index + 1]]] : pairs), [])
)
if (!args.src) {
  console.error('用法: node scripts/generate-shell-icons.cjs --src <icon packages dir>')
  process.exit(1)
}
const SRC = path.resolve(args.src)
const OUT = path.resolve(__dirname, '../src/components/Common/shell-icons.ts')

const findPackage = (prefix) => {
  const dir = fs.readdirSync(SRC).find((name) => name.startsWith(prefix) && fs.statSync(path.join(SRC, name)).isDirectory())
  if (!dir) throw new Error(`找不到 ${prefix}*`)
  return path.join(SRC, dir, 'package')
}
const findSvg = (root, name) => {
  const stack = [root]
  while (stack.length) {
    const dir = stack.pop()
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) stack.push(full)
      else if (entry.name === `${name}.svg`) return full
    }
  }
  throw new Error(`找不到图标 ${name}.svg（${root}）`)
}

const GLYPHS = [
  'brand', 'sessions', 'templates', 'sftp', 'port-forward', 'snippets', 'lazy-scripts', 'statistics', 'tasks',
  'workflows', 'keys', 'logs', 'settings', 'about', 'split', 'ai', 'new', 'import', 'quick', 'search'
]

const FAMILIES = {
  modern: {
    pkg: 'lucide-static', dir: 'icons', mode: 'stroke', viewBox: '0 0 24 24', source: 'Lucide (ISC)',
    icons: {
      brand: 'square-terminal', sessions: 'square-terminal', templates: 'layout-template', sftp: 'folder-open',
      'port-forward': 'arrow-left-right', snippets: 'square-code', 'lazy-scripts': 'wand-sparkles', statistics: 'chart-column',
      tasks: 'calendar-clock', workflows: 'workflow', keys: 'key-round', logs: 'scroll-text', settings: 'settings',
      about: 'info', split: 'columns-2', ai: 'sparkles', new: 'plus', import: 'upload', quick: 'zap', search: 'search'
    }
  },
  terminal: {
    pkg: 'tabler-icons', dir: 'icons/outline', mode: 'stroke', viewBox: '0 0 24 24', source: 'Tabler Icons (MIT)',
    icons: {
      brand: 'terminal', sessions: 'terminal-2', templates: 'template', sftp: 'folder-open', 'port-forward': 'arrows-left-right',
      snippets: 'code', 'lazy-scripts': 'wand', statistics: 'chart-bar', tasks: 'calendar-time', workflows: 'hierarchy-2',
      keys: 'key', logs: 'file-text', settings: 'settings', about: 'info-circle', split: 'layout-columns', ai: 'sparkles',
      new: 'plus', import: 'upload', quick: 'bolt', search: 'search'
    }
  },
  minimal: {
    pkg: 'pixelarticons', dir: 'svg', mode: 'fill', viewBox: '0 0 24 24', source: 'Pixelarticons (MIT)',
    icons: {
      brand: 'terminal', sessions: 'terminal', templates: 'layout', sftp: 'folder', 'port-forward': 'arrows-horizontal',
      snippets: 'code', 'lazy-scripts': 'script', statistics: 'chart-bar-big', tasks: 'clock', workflows: 'git-branch',
      keys: 'key', logs: 'file-text', settings: 'sliders', about: 'info-box', split: 'text-colums', ai: 'sparkles',
      new: 'plus', import: 'upload', quick: 'zap', search: 'search'
    }
  },
  aurora: {
    pkg: 'phosphor-icons-core', dir: 'assets/duotone', mode: 'fill', viewBox: '0 0 256 256', source: 'Phosphor Icons Duotone (MIT)', suffix: '-duotone',
    icons: {
      brand: 'terminal-window', sessions: 'terminal-window', templates: 'layout', sftp: 'folder-open', 'port-forward': 'arrows-left-right',
      snippets: 'code', 'lazy-scripts': 'magic-wand', statistics: 'chart-bar', tasks: 'clock-countdown', workflows: 'flow-arrow',
      keys: 'key', logs: 'scroll', settings: 'gear-six', about: 'info', split: 'columns', ai: 'sparkle',
      new: 'plus', import: 'upload-simple', quick: 'lightning', search: 'magnifying-glass'
    }
  },
  orbit: {
    pkg: 'remixicon', dir: 'icons', mode: 'fill', viewBox: '0 0 24 24', source: 'Remix Icon (Remix Icon License v1.0)',
    icons: {
      brand: 'rocket-2-fill', sessions: 'terminal-box-fill', templates: 'layout-masonry-fill', sftp: 'folder-open-fill',
      'port-forward': 'arrow-left-right-fill', snippets: 'code-box-fill', 'lazy-scripts': 'magic-fill', statistics: 'bar-chart-box-fill',
      tasks: 'calendar-schedule-fill', workflows: 'flow-chart', keys: 'key-2-fill', logs: 'file-list-3-fill', settings: 'settings-3-fill',
      about: 'information-fill', split: 'layout-column-fill', ai: 'sparkling-2-fill', new: 'add-fill', import: 'upload-2-fill',
      quick: 'flashlight-fill', search: 'search-2-fill'
    }
  },
  zen: {
    pkg: 'phosphor-icons-core', dir: 'assets/light', mode: 'fill', viewBox: '0 0 256 256', source: 'Phosphor Icons Light (MIT)', suffix: '-light',
    icons: {
      brand: 'terminal', sessions: 'terminal', templates: 'layout', sftp: 'folder', 'port-forward': 'arrows-left-right',
      snippets: 'code', 'lazy-scripts': 'magic-wand', statistics: 'chart-bar', tasks: 'clock', workflows: 'flow-arrow',
      keys: 'key', logs: 'list-dashes', settings: 'gear', about: 'info', split: 'columns', ai: 'sparkle',
      new: 'plus', import: 'upload-simple', quick: 'lightning', search: 'magnifying-glass'
    }
  }
}

// ---- SVG 元素 → path d ----
const num = (value) => Number(value || 0)
const fmt = (value) => String(Math.round(value * 1000) / 1000)
const attrs = (tag) => Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map((m) => [m[1], m[2]]))

/**
 * 路径开头的相对 moveto（m）在单独的 path 里等同于绝对坐标，但多个元素合并成一个 d 后会变成相对上一段终点。
 * 把开头的 "m x y ..." 改写为 "M x y l ..."（m 之后的隐式坐标对本来就是相对 lineto）。
 */
function absoluteStart(d) {
  const match = d.match(/^\s*m\s*(-?\d*\.?\d+(?:e-?\d+)?)\s*,?\s*(-?\d*\.?\d+(?:e-?\d+)?)/i)
  if (!match || match[0].trim()[0] === 'M') return d.trim()
  const rest = d.slice(match[0].length).trim()
  const implicitLine = rest && !/^[a-z]/i.test(rest)
  return `M${match[1]} ${match[2]}${implicitLine ? 'l' : ''}${rest}`
}

function elementToPath(name, a) {
  switch (name) {
    case 'path':
      return absoluteStart(a.d)
    case 'circle': {
      const cx = num(a.cx), cy = num(a.cy), r = num(a.r)
      return `M${fmt(cx - r)} ${fmt(cy)}a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(2 * r)} 0a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(-2 * r)} 0Z`
    }
    case 'ellipse': {
      const cx = num(a.cx), cy = num(a.cy), rx = num(a.rx), ry = num(a.ry)
      return `M${fmt(cx - rx)} ${fmt(cy)}a${fmt(rx)} ${fmt(ry)} 0 1 0 ${fmt(2 * rx)} 0a${fmt(rx)} ${fmt(ry)} 0 1 0 ${fmt(-2 * rx)} 0Z`
    }
    case 'rect': {
      const x = num(a.x), y = num(a.y), w = num(a.width), h = num(a.height)
      let rx = a.rx !== undefined ? num(a.rx) : a.ry !== undefined ? num(a.ry) : 0
      let ry = a.ry !== undefined ? num(a.ry) : rx
      rx = Math.min(rx, w / 2)
      ry = Math.min(ry, h / 2)
      if (!rx && !ry) return `M${fmt(x)} ${fmt(y)}h${fmt(w)}v${fmt(h)}h${fmt(-w)}Z`
      return (
        `M${fmt(x + rx)} ${fmt(y)}h${fmt(w - 2 * rx)}a${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(rx)} ${fmt(ry)}` +
        `v${fmt(h - 2 * ry)}a${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(-rx)} ${fmt(ry)}h${fmt(-(w - 2 * rx))}` +
        `a${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(-rx)} ${fmt(-ry)}v${fmt(-(h - 2 * ry))}a${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(rx)} ${fmt(-ry)}Z`
      )
    }
    case 'line':
      return `M${fmt(num(a.x1))} ${fmt(num(a.y1))}L${fmt(num(a.x2))} ${fmt(num(a.y2))}`
    case 'polyline':
    case 'polygon': {
      const points = (a.points || '').trim().split(/[\s,]+/).map(Number)
      let d = ''
      for (let i = 0; i < points.length; i += 2) d += `${i ? 'L' : 'M'}${fmt(points[i])} ${fmt(points[i + 1])}`
      return name === 'polygon' ? d + 'Z' : d
    }
    default:
      throw new Error(`不支持的元素 <${name}>`)
  }
}

function readIcon(file) {
  const svg = fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '')
  if (/transform=/.test(svg)) throw new Error(`${file} 含 transform，需要手动处理`)
  const layers = []
  for (const match of svg.matchAll(/<(path|circle|ellipse|rect|line|polyline|polygon)\b([^>]*)\/?>/g)) {
    const a = attrs(match[2])
    if (a.stroke === 'none' && a.fill === 'none') continue // Tabler 的 24×24 占位框
    const d = elementToPath(match[1], a)
    const opacity = a.opacity ?? a['fill-opacity']
    const key = opacity ? String(Number(opacity)) : ''
    const layer = layers.find((item) => item.key === key)
    if (layer) layer.d.push(d)
    else layers.push({ key, d: [d] })
  }
  if (!layers.length) throw new Error(`${file} 没有可用的图形`)
  // 半透明层在下，实色轮廓在上
  layers.sort((a, b) => (a.key ? 0 : 1) - (b.key ? 0 : 1))
  return layers.map((layer) => (layer.key ? [layer.d.join(''), Number(layer.key)] : [layer.d.join('')]))
}

const out = {}
for (const [family, config] of Object.entries(FAMILIES)) {
  const root = path.join(findPackage(config.pkg), config.dir)
  const icons = {}
  for (const glyph of GLYPHS) icons[glyph] = readIcon(findSvg(root, config.icons[glyph] + (config.suffix || '')))
  out[family] = { viewBox: config.viewBox, mode: config.mode, icons }
}

const header = `/*!
 * 本文件由 scripts/generate-shell-icons.cjs 生成，请勿手动修改。
 * 图标来源（版权归原作者所有，许可证全文见 docs/third-party-icons.md）：
${Object.entries(FAMILIES)
  .map(([family, config]) => ` *   ${family.padEnd(8)} ${config.source}`)
  .join('\n')}
 */
import type { AppAppearance } from '@/utils/app-appearance'
import type { ActiveView } from '@/stores/app'

export type ShellIconName =
  | Exclude<ActiveView, 'hosts'>
  | 'about'
  | 'brand'
  | 'split'
  | 'ai'
  | 'new'
  | 'import'
  | 'quick'
  | 'search'

/** 一层图形：路径与可选的不透明度（双色图标的浅色底层） */
export type ShellIconLayer = [d: string, opacity?: number]

export interface ShellIconFamily {
  viewBox: string
  /** stroke：线性图标，按描边绘制；fill：实心或已展开轮廓的图标 */
  mode: 'stroke' | 'fill'
  icons: Record<ShellIconName, ShellIconLayer[]>
}

`
const quote = (value) => `'${String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
const key = (value) => (/^[a-z]\w*$/i.test(value) ? value : quote(value))
const body =
  'export const shellIcons: Record<AppAppearance, ShellIconFamily> = {\n' +
  Object.entries(out)
    .map(
      ([family, data]) =>
        `  ${family}: {\n    viewBox: ${quote(data.viewBox)},\n    mode: ${quote(data.mode)},\n    icons: {\n` +
        Object.entries(data.icons)
          .map(([glyph, layers]) => `      ${key(glyph)}: [${layers.map((layer) => `[${layer.map((v) => (typeof v === 'number' ? v : quote(v))).join(', ')}]`).join(', ')}]`)
          .join(',\n') +
        '\n    }\n  }'
    )
    .join(',\n') +
  '\n}\n'
fs.writeFileSync(OUT, header + body)
console.log(`已生成 ${path.relative(process.cwd(), OUT)}（${Object.keys(out).length} 套 × ${GLYPHS.length} 个图标）`)
