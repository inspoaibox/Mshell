// @vitest-environment node
/**
 * 外观语义变量的完整性与对比度校验（docs/appearance-refactor-plan.md 第 2 阶段）。
 *
 * 1. 12 个"外观 × 模式"组合各自的变量块都必须显式声明全部语义变量，不依赖其它块的层叠碰巧正确。
 * 2. 按 <html> 类名层叠、解析 var() / color-mix() 后检查 WCAG 对比度。
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { appearances as APPEARANCES } from '../../utils/app-appearance'
import { describe, expect, it } from 'vitest'
import { cascadeRootProps, contrast, findBlock, over, parseBlocks, parseColor, resolveVars, toHex, type Rgba } from './css-tokens'

// element-theme.css 由 main.css 紧跟 variables.css 之后导入，拼接后块顺序即层叠顺序
const readCss = (name: string) => readFileSync(fileURLToPath(new URL(`../${name}`, import.meta.url)), 'utf8')
const css = readCss('variables.css') + '\n' + readCss('element-theme.css')
const blocks = parseBlocks(css)

const MODES = ['dark', 'light'] as const

/** 每个组合"自己的"变量块：现代外观就是基础 :root 与 :root.light-theme */
const OWN_BLOCK: Record<string, string> = {
  'orbit-dark': ':root.app-appearance-orbit',
  'orbit-light': ':root.light-theme.app-appearance-orbit',
  'zen-dark': ':root.app-appearance-zen',
  'zen-light': ':root.light-theme.app-appearance-zen',
  'modern-dark': ':root',
  'modern-light': ':root.light-theme',
  'terminal-dark': ':root.app-appearance-terminal',
  'terminal-light': ':root.light-theme.app-appearance-terminal',
  'minimal-dark': ':root.app-appearance-minimal',
  'minimal-light': ':root.light-theme.app-appearance-minimal',
  'aurora-dark': ':root.app-appearance-aurora',
  'aurora-light': ':root.light-theme.app-appearance-aurora'
}

/** 语义变量表：每个组合必须完整赋值 */
const SEMANTIC_TOKENS = [
  '--surface-app',
  '--surface-panel',
  '--surface-raised',
  '--surface-sunken',
  '--surface-overlay',
  '--surface-terminal-frame',
  '--text-primary',
  '--text-secondary',
  '--text-tertiary',
  '--text-disabled',
  '--text-inverse',
  '--line-subtle',
  '--line-default',
  '--line-strong',
  '--focus-ring',
  '--on-primary',
  '--primary-color',
  '--primary-color-rgb',
  '--accent-color',
  '--accent-color-rgb',
  '--accent-glow-rgb',
  '--shadow-sm',
  '--shadow-md',
  '--shadow-lg',
  '--shadow-xl',
  '--shadow-glow'
]

const combos = APPEARANCES.flatMap((appearance) => MODES.map((mode) => ({ appearance, mode, id: `${appearance}-${mode}` })))

function themeOf(appearance: string, mode: string) {
  const props = cascadeRootProps(blocks, [`app-appearance-${appearance}`, mode === 'dark' ? 'dark' : 'light-theme'])
  const color = (name: string): Rgba => parseColor(resolveVars(`var(${name})`, props))
  const rgbTriplet = (name: string): Rgba => parseColor(`rgb(${resolveVars(`var(${name})`, props)})`)
  const app = color('--surface-app')
  if (app.a < 1) throw new Error(`${appearance}-${mode} 的 --surface-app 必须不透明`)
  /** 半透明表面叠加到应用底色上 */
  const surface = (name: string) => over(color(name), app)
  return { props, color, rgbTriplet, app, surface }
}

/**
 * 主按钮文字对比度的例外（其余组合要求 ≥ 4.5）。
 * TODO(docs/appearance-refactor-plan.md 第 2 阶段 / 决策点)：现代外观主按钮是白字配天蓝色，
 * 深色 #0ea5e9 约 2.8:1、浅色 #0284c7 约 4.1:1。是否加深主色或改用深色文字尚未决定，
 * 先按现状守住不再变差，决定后统一提高到 4.5。
 */
const ON_PRIMARY_MIN: Record<string, number> = {
  'modern-dark': 2.7,
  'modern-light': 4.0
}

interface Check {
  combo: string
  pair: string
  ratio: number
  min: number
  fg: string
  bg: string
}

function runChecks(): Check[] {
  const checks: Check[] = []
  for (const { appearance, mode, id } of combos) {
    const theme = themeOf(appearance, mode)
    const add = (pair: string, fg: Rgba, bg: Rgba, min: number) => {
      const solidFg = fg.a < 1 ? over(fg, bg) : fg
      checks.push({ combo: id, pair, ratio: contrast(solidFg, bg), min, fg: toHex(solidFg), bg: toHex(bg) })
    }
    for (const surfaceName of ['--surface-app', '--surface-panel']) {
      const bg = theme.surface(surfaceName)
      add(`text-primary / ${surfaceName.slice(2)}`, theme.color('--text-primary'), bg, 4.5)
      add(`text-secondary / ${surfaceName.slice(2)}`, theme.color('--text-secondary'), bg, 4.5)
      add(`line-strong / ${surfaceName.slice(2)}`, theme.color('--line-strong'), bg, 1.5)
    }
    // 三级文字：浅色模式按 4.5；深色模式现状在 4.0-4.5 之间（现代深色约 4.0），
    // 第 2 阶段不改变视觉，先按 4.0 守住，后续调色时再提高到 4.5。
    add('text-tertiary / surface-app', theme.color('--text-tertiary'), theme.app, mode === 'light' ? 4.5 : 4.0)
    add('on-primary / primary-color', theme.color('--on-primary'), theme.color('--primary-color'), ON_PRIMARY_MIN[id] ?? 4.5)
    // --primary-color-rgb / --accent-color-rgb 必须与对应的颜色一致
    add('primary-color-rgb = primary-color', theme.rgbTriplet('--primary-color-rgb'), theme.color('--primary-color'), 1)
    add('accent-color-rgb = accent-color', theme.rgbTriplet('--accent-color-rgb'), theme.color('--accent-color'), 1)
  }
  return checks
}

function table(rows: Check[]): string {
  return rows
    .map((row) => `${row.combo.padEnd(15)} ${row.pair.padEnd(36)} ${row.ratio.toFixed(2).padStart(6)} (≥ ${row.min})  ${row.fg} on ${row.bg}`)
    .join('\n')
}

describe('appearance semantic tokens', () => {
  it.each(combos)('$id declares every semantic token in its own block', ({ id }) => {
    const block = findBlock(blocks, OWN_BLOCK[id])
    expect(block, OWN_BLOCK[id]).toBeDefined()
    const missing = SEMANTIC_TOKENS.filter((name) => !block!.decls.has(name))
    expect(missing, `${OWN_BLOCK[id]} 缺少语义变量`).toEqual([])
  })

  it('resolves every semantic token in every combination', () => {
    for (const { appearance, mode } of combos) {
      const { props } = themeOf(appearance, mode)
      for (const name of SEMANTIC_TOKENS) expect(() => resolveVars(`var(${name})`, props)).not.toThrow()
    }
  })

  it('resolves the Element Plus derived colors (color-mix) in every combination', () => {
    const derived = ['--el-color-primary-light-3', '--el-color-primary-light-9', '--el-color-primary-dark-2', '--el-fill-color-light', '--el-disabled-bg-color']
    for (const { appearance, mode } of combos) {
      const { color } = themeOf(appearance, mode)
      for (const name of derived) expect(color(name).a, `${appearance}-${mode} ${name}`).toBeGreaterThan(0)
    }
    // 解析器自检：srgb 下红蓝各半 = #800080
    expect(toHex(parseColor('color-mix(in srgb, #ff0000 50%, #0000ff)'))).toBe('#800080')
    expect(toHex(over(parseColor('rgba(0, 0, 0, 0.5)'), parseColor('#ffffff')))).toBe('#808080')
  })

  it('keeps the appearance picker previews legible', () => {
    const rows: Check[] = []
    for (const { appearance, mode, id } of combos) {
      const props = new Map<string, string>()
      const selectors = ['.appearance-preview', `.appearance-preview-${appearance}`]
      if (mode === 'light') selectors.push(':root.light-theme .appearance-preview', `:root.light-theme .appearance-preview-${appearance}`)
      for (const selector of selectors) findBlock(blocks, selector)?.decls.forEach((value, name) => props.set(name, value))
      const color = (name: string) => parseColor(resolveVars(`var(${name})`, props))
      const surface = color('--preview-surface')
      // 缩略图是图形而非正文，按非文本对比度 3:1
      for (const name of ['--preview-accent', '--preview-ink']) {
        rows.push({ combo: id, pair: `${name.slice(2)} / preview-surface`, ratio: contrast(color(name), surface), min: 3, fg: toHex(color(name)), bg: toHex(surface) })
      }
    }
    const failures = rows.filter((row) => row.ratio < row.min)
    if (failures.length || process.env.PRINT_CONTRAST) console.log(table(rows))
    expect(failures.map((row) => `${row.combo} ${row.pair} ${row.ratio.toFixed(2)}`)).toEqual([])
  })

  it('meets the contrast thresholds', () => {
    const checks = runChecks()
    const isRgbCheck = (row: Check) => row.pair.includes('-rgb =')
    // rgb 三元组检查：同色时对比度恰好为 1
    const failures = checks.filter((row) => (isRgbCheck(row) ? Math.abs(row.ratio - 1) > 0.001 : row.ratio < row.min))
    if (failures.length || process.env.PRINT_CONTRAST) {
      console.log(`对比度不达标：\n${table(failures)}\n\n全部结果：\n${table(checks.filter((row) => !isRgbCheck(row)))}`)
    }
    expect(failures.map((row) => `${row.combo} ${row.pair} ${row.ratio.toFixed(2)}`)).toEqual([])
  })
})

