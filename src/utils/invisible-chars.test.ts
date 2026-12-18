import { describe, expect, it } from 'vitest'
import { isInvisibleChar, splitInvisibleSegments, visualizeInvisible } from './invisible-chars'

describe('invisible character visualizer', () => {
  it('leaves normal text, tabs and newlines untouched', () => {
    expect(visualizeInvisible('ls -la\n\tcat /etc/hosts')).toEqual({
      text: 'ls -la\n\tcat /etc/hosts',
      count: 0
    })
  })

  it('marks bidi override characters (Trojan Source)', () => {
    const result = visualizeInvisible('echo safe\u202E;rm -rf /\u202C')
    expect(result.count).toBe(2)
    expect(result.text).toBe('echo safe⟨U+202E⟩;rm -rf /⟨U+202C⟩')
  })

  it('marks zero-width, BOM and isolate characters', () => {
    const result = visualizeInvisible('a\u200Bb\uFEFFc\u2066d')
    expect(result.text).toBe('a⟨U+200B⟩b⟨U+FEFF⟩c⟨U+2066⟩d')
  })

  it('names common control characters', () => {
    expect(visualizeInvisible('x\x1b[31my\r\x00').text).toBe('x⟨ESC⟩[31my⟨CR⟩⟨NUL⟩')
  })

  it('handles astral tag characters', () => {
    expect(isInvisibleChar(0xe0041)).toBe(true)
    expect(visualizeInvisible('a\u{E0041}').text).toBe('a⟨U+E0041⟩')
  })

  it('splits text into plain and marker segments', () => {
    expect(splitInvisibleSegments('ab\u202Ecd')).toEqual([
      { text: 'ab', marker: false },
      { text: '⟨U+202E⟩', marker: true },
      { text: 'cd', marker: false }
    ])
  })

  it('does not flag CJK or emoji', () => {
    expect(visualizeInvisible('中文 😀').count).toBe(0)
  })
})
