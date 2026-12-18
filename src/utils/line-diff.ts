/**
 * 简单的按行 diff（LCS），用于审批弹窗展示远程文件写入前后的差异。
 * 输入过大时不做逐行比对，直接整体标记为删除 + 新增，避免阻塞界面。
 */

export type DiffLineType = 'equal' | 'add' | 'remove'

export interface DiffLine {
  type: DiffLineType
  text: string
  /** 原文件行号（新增行没有） */
  oldNo?: number
  /** 新文件行号（删除行没有） */
  newNo?: number
}

export interface LineDiffResult {
  lines: DiffLine[]
  added: number
  removed: number
  /** 超过比对上限，结果为整体替换 */
  tooLarge: boolean
}

export interface LineDiffOptions {
  /** LCS 矩阵单元上限（去掉公共首尾后 n*m），默认 4,000,000 */
  maxCells?: number
}

const splitLines = (text: string): string[] => {
  if (text === '') return []
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  // 末尾换行不产生额外空行
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

export function diffLines(
  oldText: string,
  newText: string,
  options: LineDiffOptions = {}
): LineDiffResult {
  const maxCells = options.maxCells ?? 4_000_000
  const a = splitLines(oldText)
  const b = splitLines(newText)

  let prefix = 0
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++
  let suffix = 0
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++
  }

  const midA = a.slice(prefix, a.length - suffix)
  const midB = b.slice(prefix, b.length - suffix)
  const n = midA.length
  const m = midB.length

  const lines: DiffLine[] = []
  let oldNo = 0
  let newNo = 0
  const pushEqual = (text: string) => {
    oldNo++
    newNo++
    lines.push({ type: 'equal', text, oldNo, newNo })
  }
  const pushRemove = (text: string) => {
    oldNo++
    lines.push({ type: 'remove', text, oldNo })
  }
  const pushAdd = (text: string) => {
    newNo++
    lines.push({ type: 'add', text, newNo })
  }

  for (let i = 0; i < prefix; i++) pushEqual(a[i])

  let tooLarge = false
  if (n * m > maxCells) {
    tooLarge = true
    midA.forEach(pushRemove)
    midB.forEach(pushAdd)
  } else if (n === 0 || m === 0) {
    midA.forEach(pushRemove)
    midB.forEach(pushAdd)
  } else {
    // lcs[i][j] = midA[i..] 与 midB[j..] 的 LCS 长度
    const width = m + 1
    const lcs = new Uint32Array((n + 1) * width)
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i * width + j] =
          midA[i] === midB[j]
            ? lcs[(i + 1) * width + j + 1] + 1
            : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1])
      }
    }
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (midA[i] === midB[j]) {
        pushEqual(midA[i])
        i++
        j++
      } else if (lcs[(i + 1) * width + j] >= lcs[i * width + j + 1]) {
        pushRemove(midA[i++])
      } else {
        pushAdd(midB[j++])
      }
    }
    while (i < n) pushRemove(midA[i++])
    while (j < m) pushAdd(midB[j++])
  }

  for (let i = a.length - suffix; i < a.length; i++) pushEqual(a[i])

  return {
    lines,
    added: lines.filter((line) => line.type === 'add').length,
    removed: lines.filter((line) => line.type === 'remove').length,
    tooLarge
  }
}

export type DiffDisplayRow = DiffLine | { type: 'skip'; count: number }

/** 只保留变更附近的上下文行，其余相同行折叠为一条“省略 N 行” */
export function collapseDiffContext(lines: DiffLine[], context = 3): DiffDisplayRow[] {
  const keep = new Array<boolean>(lines.length).fill(false)
  lines.forEach((line, index) => {
    if (line.type === 'equal') return
    const start = Math.max(0, index - context)
    const end = Math.min(lines.length - 1, index + context)
    for (let k = start; k <= end; k++) keep[k] = true
  })

  const rows: DiffDisplayRow[] = []
  let skipped = 0
  lines.forEach((line, index) => {
    if (keep[index]) {
      if (skipped > 0) rows.push({ type: 'skip', count: skipped })
      skipped = 0
      rows.push(line)
    } else {
      skipped++
    }
  })
  if (skipped > 0) rows.push({ type: 'skip', count: skipped })
  return rows
}
