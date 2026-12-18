import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

const userData = vi.hoisted(() => ({ dir: '' }))

vi.mock('electron', () => ({
  app: { getPath: () => userData.dir }
}))

vi.mock('../../utils/app-settings', () => ({
  appSettingsManager: { getSettings: () => ({ general: { enableAuditLog: false } }) }
}))

userData.dir = mkdtempSync(join(tmpdir(), 'mshell-audit-'))

import { AuditAction, AuditLogManager } from '../AuditLogManager'

describe('AuditLogManager force option', () => {
  afterAll(() => rmSync(userData.dir, { recursive: true, force: true }))

  it('skips ordinary logs when audit logging is disabled but always records forced MCP logs', async () => {
    vi.useFakeTimers()
    const manager = new AuditLogManager()
    vi.useRealTimers()
    const skipped = manager.log(AuditAction.SETTINGS_UPDATE, { resource: 'x' })
    expect(skipped.id).toBe('')
    const forced = manager.log(AuditAction.MCP_TOOL_CALL, { resource: 'execute_command', force: true })
    expect(forced.id).not.toBe('')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(manager.getAll().map((log) => log.action)).toEqual([AuditAction.MCP_TOOL_CALL])
    expect(AuditAction.MCP_APPROVAL).toBe('mcp.approval')
    expect(AuditAction.MCP_CONFIG_CHANGE).toBe('mcp.config_change')
  })
})
