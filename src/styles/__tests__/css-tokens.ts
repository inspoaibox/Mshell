/**
 * variables.css 的极简解析器（仅供测试使用）。
 *
 * - 收集顶层规则块里的自定义属性；
 * - 按 <html> 上的类名（外观 + 颜色模式）挑出生效的块，按优先级和书写顺序层叠；
 * - 解析 var() 链（含回退值）、#hex、rgb()/rgba()、color-mix(in srgb, A p%, B [q%])；
 * - 半透明颜色可以叠加到背景上再计算 WCAG 对比度。
 *
 * 只支持 variables.css 中实际出现的写法，遇到不认识的值会抛错，避免静默算错。
 */

export type Rgba = { r: number; g: number; b: number; a: number }

export interface CssBlock {
  /** 每个逗号分隔的选择器对应一组 <html> 类名；含后代选择器的块不参与 :root 层叠 */
  selectors: string[]
  decls: Map<string, string>
  order: number
}

export function parseBlocks(css: string): CssBlock[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const blocks: CssBlock[] = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  let match: RegExpExecArray | null
  while ((match = re.exec(text))) {
    const decls = new Map<string, string>()
    for (const part of match[2].split(';')) {
      const index = part.indexOf(':')
      if (index < 0) continue
      const name = part.slice(0, index).trim()
      if (name.startsWith('--')) decls.set(name, part.slice(index + 1).trim())
    }
    blocks.push({
      selectors: match[1].split(',').map((selector) => selector.trim()),
      decls,
      order: blocks.length
    })
  }
  return blocks
}

/** `:root.light-theme.app-appearance-terminal` → ['light-theme', 'app-appearance-terminal']；不是 html 自身的选择器返回 null */
function rootSelectorClasses(selector: string): string[] | null {
  const match = /^(:root|html)?((?:\.[\w-]+)*)$/.exec(selector)
  if (!match || (!match[1] && !match[2])) return null
  return match[2].split('.').filter(Boolean)
}

/** 计算 <html class="..."> 上最终生效的自定义属性（未解析 var()） */
export function cascadeRootProps(blocks: CssBlock[], htmlClasses: string[]): Map<string, string> {
  const matched: Array<{ specificity: number; order: number; decls: Map<string, string> }> = []
  for (const block of blocks) {
    let best = -1
    for (const selector of block.selectors) {
      const classes = rootSelectorClasses(selector)
      if (!classes || !classes.every((name) => htmlClasses.includes(name))) continue
      // :root 与 .class 都是 (0,1,0)
      const specificity = classes.length + (selector.startsWith(':root') ? 1 : 0)
      best = Math.max(best, specificity)
    }
    if (best >= 0) matched.push({ specificity: best, order: block.order, decls: block.decls })
  }
  matched.sort((a, b) => a.specificity - b.specificity || a.order - b.order)
  const props = new Map<string, string>()
  for (const item of matched) item.decls.forEach((value, name) => props.set(name, value))
  return props
}

/** 只取某个块里显式声明的属性（用于"每个组合完整赋值"的检查） */
export function findBlock(blocks: CssBlock[], selector: string): CssBlock | undefined {
  return blocks.find((block) => block.selectors.includes(selector))
}

export function resolveVars(value: string, props: Map<string, string>, depth = 0): string {
  if (depth > 32) throw new Error(`var() 循环引用：${value}`)
  let out = ''
  let index = 0
  while (index < value.length) {
    const start = value.indexOf('var(', index)
    if (start < 0) {
      out += value.slice(index)
      break
    }
    out += value.slice(index, start)
    let level = 0
    let end = start + 3
    for (; end < value.length; end++) {
      if (value[end] === '(') level++
      else if (value[end] === ')' && --level === 0) break
    }
    const inner = value.slice(start + 4, end)
    const comma = inner.indexOf(',')
    const name = (comma < 0 ? inner : inner.slice(0, comma)).trim()
    const fallback = comma < 0 ? undefined : inner.slice(comma + 1).trim()
    const raw = props.get(name) ?? fallback
    if (raw === undefined) throw new Error(`未定义的变量 ${name}`)
    out += resolveVars(raw, props, depth + 1)
    index = end + 1
  }
  return out.trim()
}

function splitTopLevel(text: string): string[] {
  const parts: string[] = []
  let level = 0
  let current = ''
  for (const char of text) {
    if (char === '(') level++
    if (char === ')') level--
    if (char === ',' && level === 0) {
      parts.push(current.trim())
      current = ''
    } else current += char
  }
  parts.push(current.trim())
  return parts
}

export function parseColor(input: string): Rgba {
  const value = input.trim()
  const hex = /^#([0-9a-f]{3,8})$/i.exec(value)
  if (hex) {
    let digits = hex[1]
    if (digits.length <= 4) digits = [...digits].map((d) => d + d).join('')
    const n = (i: number) => parseInt(digits.slice(i, i + 2), 16)
    return { r: n(0), g: n(2), b: n(4), a: digits.length === 8 ? n(6) / 255 : 1 }
  }
  const rgb = /^rgba?\((.*)\)$/i.exec(value)
  if (rgb) {
    const [r, g, b, a = '1'] = rgb[1].split(/[\s,/]+/).filter(Boolean)
    return { r: Number(r), g: Number(g), b: Number(b), a: Number(a) }
  }
  const mix = /^color-mix\(\s*in srgb\s*,(.*)\)$/i.exec(value)
  if (mix) {
    const [first, second] = splitTopLevel(mix[1]).map((part) => {
      const pct = /\s(\d+(?:\.\d+)?)%$/.exec(part)
      return { color: parseColor(pct ? part.slice(0, pct.index) : part), pct: pct ? Number(pct[1]) / 100 : undefined }
    })
    const p1 = first.pct ?? (second.pct !== undefined ? 1 - second.pct : 0.5)
    const p2 = second.pct ?? 1 - p1
    const total = p1 + p2
    const w1 = p1 / total
    const w2 = p2 / total
    // srgb 下按预乘 alpha 插值
    const a = first.color.a * w1 + second.color.a * w2
    const ch = (k: 'r' | 'g' | 'b') =>
      a === 0 ? 0 : (first.color[k] * first.color.a * w1 + second.color[k] * second.color.a * w2) / a
    return { r: ch('r'), g: ch('g'), b: ch('b'), a: a * Math.min(total, 1) }
  }
  throw new Error(`无法解析的颜色：${value}`)
}

/** 把半透明颜色叠加到不透明背景上 */
export function over(top: Rgba, bottom: Rgba): Rgba {
  const a = top.a
  return {
    r: top.r * a + bottom.r * (1 - a),
    g: top.g * a + bottom.g * (1 - a),
    b: top.b * a + bottom.b * (1 - a),
    a: 1
  }
}

function luminance({ r, g, b }: Rgba): number {
  const lin = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

export function contrast(foreground: Rgba, background: Rgba): number {
  const bg = background.a < 1 ? over(background, { r: 255, g: 255, b: 255, a: 1 }) : background
  const fg = over(foreground, bg)
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

export function toHex({ r, g, b, a }: Rgba): string {
  const h = (n: number) => Math.round(n).toString(16).padStart(2, '0')
  return `#${h(r)}${h(g)}${h(b)}${a < 1 ? h(a * 255) : ''}`
}
