/**
 * 把命令 / 文件内容中的不可见字符、双向控制符和控制字符替换为可见标记，
 * 让用户在审批时看到真实要执行的内容（防止 Trojan Source 一类的欺骗）。
 */

export interface InvisibleSegment {
  text: string
  /** true 表示这是替换出来的标记，例如 ⟨U+202E⟩ */
  marker: boolean
}

const NAMED: Record<number, string> = {
  0x00: 'NUL',
  0x07: 'BEL',
  0x08: 'BS',
  0x0b: 'VT',
  0x0c: 'FF',
  0x0d: 'CR',
  0x1b: 'ESC',
  0x7f: 'DEL'
}

/** 是否需要显示为标记（换行和制表符保留原样） */
export function isInvisibleChar(code: number): boolean {
  if (code === 0x0a || code === 0x09) return false
  if (code < 0x20 || code === 0x7f) return true // C0 控制字符、DEL
  if (code >= 0x80 && code <= 0x9f) return true // C1 控制字符
  if (code === 0x00a0 || code === 0x00ad) return true // 不换行空格、软连字符
  if (code === 0x034f || code === 0x061c || code === 0x115f || code === 0x1160) return true
  if (code === 0x180e) return true
  if (code >= 0x2000 && code <= 0x200f) return true // 各种宽度空格、零宽字符、LRM/RLM
  if (code >= 0x2028 && code <= 0x202f) return true // 行/段分隔符、LRE..RLO、窄不换行空格
  if (code >= 0x205f && code <= 0x206f) return true // 数学空格、词连接符、LRI..PDI 等
  if (code === 0x3000 || code === 0x3164 || code === 0xfeff || code === 0xffa0) return true
  if (code >= 0xfff9 && code <= 0xfffb) return true
  if (code >= 0xe0000 && code <= 0xe007f) return true // Tag 字符
  return false
}

const markerFor = (code: number) => {
  const name = NAMED[code]
  if (name) return `⟨${name}⟩`
  return `⟨U+${code.toString(16).toUpperCase().padStart(4, '0')}⟩`
}

/** 将一行文本拆成普通文本与标记片段 */
export function splitInvisibleSegments(text: string): InvisibleSegment[] {
  const segments: InvisibleSegment[] = []
  let buffer = ''
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (isInvisibleChar(code)) {
      if (buffer) segments.push({ text: buffer, marker: false })
      buffer = ''
      segments.push({ text: markerFor(code), marker: true })
    } else {
      buffer += char
    }
  }
  if (buffer) segments.push({ text: buffer, marker: false })
  return segments
}

/** 返回替换后的文本与替换数量 */
export function visualizeInvisible(text: string): { text: string; count: number } {
  let count = 0
  let output = ''
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (isInvisibleChar(code)) {
      count++
      output += markerFor(code)
    } else {
      output += char
    }
  }
  return { text: output, count }
}
