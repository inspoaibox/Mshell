import { describe, expect, it } from 'vitest'
import i18n from '@/i18n'
import { getAuditActionLabel, humanizeAction, matchesAuditType } from './audit-actions'

const g = i18n.global as any
const ctx = { t: g.t, te: g.te, tm: g.tm, rt: g.rt }

describe('audit action labels', () => {
  it('translates dotted built-in actions without treating dots as paths', () => {
    g.locale.value = 'zh-CN'
    expect(getAuditActionLabel('session.create', ctx)).toBe('创建会话')
  })

  it('translates known mcp actions and falls back for unknown ones', () => {
    g.locale.value = 'zh-CN'
    expect(getAuditActionLabel('mcp.tool_call', ctx)).toBe('Agent 工具调用')
    expect(getAuditActionLabel('mcp.approval', ctx)).toBe('Agent 审批')
    expect(getAuditActionLabel('mcp.token_rotate', ctx)).toBe('Agent：token rotate')
    g.locale.value = 'en-US'
    expect(getAuditActionLabel('mcp.config_change', ctx)).toBe('Agent config change')
    g.locale.value = 'zh-CN'
  })

  it('returns the raw action for unknown non-mcp actions', () => {
    expect(getAuditActionLabel('foo.bar', ctx)).toBe('foo.bar')
  })

  it('matches type filters by prefix', () => {
    expect(matchesAuditType('mcp.tool_call', 'mcp')).toBe(true)
    expect(matchesAuditType('session.connect', 'mcp')).toBe(false)
    expect(matchesAuditType('file.upload', 'file_transfer')).toBe(true)
    expect(matchesAuditType('anything', '')).toBe(true)
    expect(humanizeAction('mcp.tool_call')).toBe('tool call')
  })
})
