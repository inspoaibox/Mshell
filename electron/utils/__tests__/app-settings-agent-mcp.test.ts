import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) =>
      name === 'downloads' ? 'C:\\Users\\test\\Downloads' : 'C:\\nonexistent-mshell-test'
  },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => Buffer.from(`enc(${value})`),
    decryptString: (buffer: Buffer) => buffer.toString().replace(/^enc\((.*)\)$/, '$1')
  }
}))

import { appSettingsManager } from '../app-settings'

describe('Agent MCP permission settings', () => {
  const normalize = (value: Record<string, unknown>) =>
    (appSettingsManager as any).normalizeAgentMcpSettings(value)

  it('migrates the legacy write switch to query or execute mode', () => {
    expect(normalize({ allowWriteEnabled: false }).permissionMode).toBe('query')
    expect(normalize({ allowWriteEnabled: true }).permissionMode).toBe('execute')
  })

  it('keeps an explicit confirm mode and derives the compatibility flag', () => {
    expect(normalize({ permissionMode: 'confirm', allowWriteEnabled: true })).toMatchObject({
      permissionMode: 'confirm',
      allowWriteEnabled: false
    })
  })

  it('defaults protectSecrets to true and keeps executeUntil only in execute mode', () => {
    expect(normalize({}).protectSecrets).toBe(true)
    expect(normalize({ protectSecrets: false }).protectSecrets).toBe(false)
    const until = '2026-12-18T10:00:00.000Z'
    expect(normalize({ permissionMode: 'execute', executeUntil: until }).executeUntil).toBe(until)
    expect(normalize({ permissionMode: 'confirm', executeUntil: until })).not.toHaveProperty('executeUntil')
    expect(normalize({ permissionMode: 'execute', executeUntil: 'bogus' })).not.toHaveProperty('executeUntil')
  })

  it('encrypts the token at rest and reads legacy plaintext tokens', () => {
    const manager = appSettingsManager as any
    const token = 'a'.repeat(43)
    const stored = manager.encodeTokenForDisk(token)
    expect(stored).toMatch(/^safe:v1:/)
    expect(stored).not.toContain(token)
    expect(manager.decodeStoredToken(stored)).toBe(token)
    expect(manager.decodeStoredToken(token)).toBe(token)
  })
})
