import { randomUUID } from 'node:crypto'
import type { McpActivityEntry } from '../../src/types/mcp'

export const MCP_ACTIVITY_LIMIT = 200
export const MCP_ACTIVITY_SUMMARY_CHARS = 200

/** 摘要：单行化并截断到约 200 个字符 */
export function summarizeForActivity(value: string, maxChars = MCP_ACTIVITY_SUMMARY_CHARS): string {
  const singleLine = value.replace(/\s*\r?\n\s*/g, ' ⏎ ').trim()
  return singleLine.length > maxChars ? `${singleLine.slice(0, maxChars)}…` : singleLine
}

/** 最近的 MCP 工具调用（仅内存，应用重启后清空） */
export class McpActivityLog {
  private entries: McpActivityEntry[] = []

  constructor(private readonly limit = MCP_ACTIVITY_LIMIT) {}

  add(entry: Omit<McpActivityEntry, 'id' | 'time'> & Partial<Pick<McpActivityEntry, 'id' | 'time'>>) {
    const full: McpActivityEntry = {
      ...entry,
      id: entry.id || randomUUID(),
      time: entry.time || new Date().toISOString()
    }
    this.entries.push(full)
    if (this.entries.length > this.limit) {
      this.entries.splice(0, this.entries.length - this.limit)
    }
    return full
  }

  /** 最新的在前 */
  list(): McpActivityEntry[] {
    return [...this.entries].reverse()
  }

  clear(): void {
    this.entries = []
  }
}
