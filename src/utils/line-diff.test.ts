import { describe, expect, it } from 'vitest'
import { collapseDiffContext, diffLines } from './line-diff'

describe('diffLines', () => {
  it('returns only equal lines for identical input', () => {
    const result = diffLines('a\nb\nc\n', 'a\nb\nc\n')
    expect(result.added).toBe(0)
    expect(result.removed).toBe(0)
    expect(result.lines.map((line) => line.type)).toEqual(['equal', 'equal', 'equal'])
  })

  it('marks a changed line as remove + add with correct line numbers', () => {
    const result = diffLines('a\nb\nc', 'a\nB\nc')
    expect(result.lines).toEqual([
      { type: 'equal', text: 'a', oldNo: 1, newNo: 1 },
      { type: 'remove', text: 'b', oldNo: 2 },
      { type: 'add', text: 'B', newNo: 2 },
      { type: 'equal', text: 'c', oldNo: 3, newNo: 3 }
    ])
    expect(result.added).toBe(1)
    expect(result.removed).toBe(1)
  })

  it('handles insertions and deletions in the middle (LCS)', () => {
    const result = diffLines('1\n2\n3\n4\n5', '1\n3\n4\nx\n5')
    const summary = result.lines.map((line) => `${line.type[0]}${line.text}`)
    expect(summary).toEqual(['e1', 'r2', 'e3', 'e4', 'ax', 'e5'])
  })

  it('treats an empty original as a new file', () => {
    const result = diffLines('', 'line1\nline2\n')
    expect(result.lines.every((line) => line.type === 'add')).toBe(true)
    expect(result.added).toBe(2)
  })

  it('normalizes CRLF line endings', () => {
    const result = diffLines('a\r\nb\r\n', 'a\nb\n')
    expect(result.added).toBe(0)
    expect(result.removed).toBe(0)
  })

  it('falls back to a full replacement when the input exceeds the cell cap', () => {
    const oldText = Array.from({ length: 50 }, (_, i) => `old${i}`).join('\n')
    const newText = Array.from({ length: 50 }, (_, i) => (i % 2 ? `old${i}` : `new${i}`)).join('\n')
    const result = diffLines(oldText, newText, { maxCells: 100 })
    expect(result.tooLarge).toBe(true)
    expect(result.removed).toBe(49) // last line is a common suffix
    expect(result.added).toBe(49)
  })

  it('keeps common prefix/suffix outside the capped region', () => {
    const result = diffLines('same\nx\nend', 'same\ny\nend', { maxCells: 0 })
    expect(result.lines[0]).toMatchObject({ type: 'equal', text: 'same' })
    expect(result.lines[result.lines.length - 1]).toMatchObject({ type: 'equal', text: 'end' })
  })
})

describe('collapseDiffContext', () => {
  it('collapses long unchanged runs and keeps context around changes', () => {
    const oldText = Array.from({ length: 20 }, (_, i) => `l${i}`).join('\n')
    const newText = oldText.replace('l10', 'changed')
    const rows = collapseDiffContext(diffLines(oldText, newText).lines, 2)
    expect(rows[0]).toEqual({ type: 'skip', count: 8 })
    expect(rows.filter((row) => row.type !== 'skip')).toHaveLength(6)
    expect(rows[rows.length - 1]).toEqual({ type: 'skip', count: 7 })
  })
})
