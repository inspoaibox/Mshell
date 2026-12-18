import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  buildCodexTomlBlock,
  buildMcpClientSnippets,
  mergeCodexToml,
  mergeJsonMcpConfig,
  writeMcpClientConfig
} from '../mcp-client-config'

const endpoint = 'http://127.0.0.1:47821/mcp'
const token = 'tok_abcdefghijklmnopqrstuvwxyz0123456789'

describe('MCP client snippets', () => {
  it('builds Claude, Codex, Cursor and generic snippets for Windows', () => {
    const snippets = buildMcpClientSnippets({ endpoint, token, platform: 'win32', homeDir: 'C:\\Users\\me' })
    expect(snippets.claude.command).toBe(
      `claude mcp add --transport http --scope user mshell ${endpoint} --header "Authorization: Bearer ${token}"`
    )
    expect(JSON.parse(snippets.claude.config)).toEqual({
      mcpServers: { mshell: { type: 'http', url: endpoint, headers: { Authorization: `Bearer ${token}` } } }
    })
    expect(snippets.claude.path).toBe('C:\\Users\\me\\.claude.json')
    expect(snippets.claude.notes.join()).toContain('.mcp.json')
    expect(snippets.codex.config).toBe(
      `[mcp_servers.mshell]\nurl = "${endpoint}"\nbearer_token_env_var = "MSHELL_MCP_TOKEN"\ntool_timeout_sec = 180`
    )
    expect(snippets.codex.config).not.toContain(token)
    expect(snippets.codex.path).toBe('C:\\Users\\me\\.codex\\config.toml')
    expect(snippets.codex.envCommand).toBe(`setx MSHELL_MCP_TOKEN "${token}"`)
    expect(JSON.parse(snippets.cursor.config)).toEqual({
      mcpServers: { mshell: { url: endpoint, headers: { Authorization: `Bearer ${token}` } } }
    })
    expect(snippets.cursor.path).toBe('C:\\Users\\me\\.cursor\\mcp.json')
    expect(snippets.generic).toEqual({ endpoint, header: `Authorization: Bearer ${token}` })
  })

  it('uses shell profile commands on macOS and Linux', () => {
    const mac = buildMcpClientSnippets({ endpoint, token, platform: 'darwin', homeDir: '/Users/me' })
    expect(mac.codex.envCommand).toBe(`echo 'export MSHELL_MCP_TOKEN="${token}"' >> ~/.zshrc`)
    expect(mac.codex.path).toBe('/Users/me/.codex/config.toml')
    const linux = buildMcpClientSnippets({ endpoint, token, platform: 'linux', homeDir: '/home/me' })
    expect(linux.codex.envCommand).toContain('~/.bashrc')
  })
})

describe('MCP client config merge', () => {
  it('adds or replaces only the mshell JSON entry', () => {
    const existing = JSON.stringify({
      numStartups: 3,
      mcpServers: { other: { command: 'x' }, mshell: { url: 'old' } },
      projects: { a: 1 }
    })
    const merged = mergeJsonMcpConfig(existing, { url: endpoint })
    expect(merged.updated).toBe(true)
    expect(JSON.parse(merged.content)).toEqual({
      numStartups: 3,
      mcpServers: { other: { command: 'x' }, mshell: { url: endpoint } },
      projects: { a: 1 }
    })
    expect(mergeJsonMcpConfig(undefined, { url: endpoint }).updated).toBe(false)
    expect(() => mergeJsonMcpConfig('{ broken', {})).toThrow('不是有效的 JSON')
    expect(() => mergeJsonMcpConfig('{"mcpServers": []}', {})).toThrow('mcpServers')
  })

  it('replaces the [mcp_servers.mshell] table and its subtables without touching others', () => {
    const existing = [
      'model = "gpt-5"',
      '',
      '[mcp_servers.other]',
      'command = "npx"',
      '',
      '[mcp_servers.mshell]',
      'url = "http://127.0.0.1:1/mcp"',
      'bearer_token = "old"',
      '',
      '[mcp_servers.mshell.http_headers]',
      'X-Test = "1"',
      '',
      '[profiles.fast]',
      'model = "small"',
      ''
    ].join('\n')
    const merged = mergeCodexToml(existing, buildCodexTomlBlock(endpoint))
    expect(merged.updated).toBe(true)
    expect(merged.content).toBe(
      [
        'model = "gpt-5"',
        '',
        '[mcp_servers.other]',
        'command = "npx"',
        '',
        '[mcp_servers.mshell]',
        `url = "${endpoint}"`,
        'bearer_token_env_var = "MSHELL_MCP_TOKEN"',
        'tool_timeout_sec = 180',
        '',
        '[profiles.fast]',
        'model = "small"',
        ''
      ].join('\n')
    )
    expect(merged.content).not.toContain('old')
  })

  it('appends the table when missing, preserves CRLF and rejects inline definitions', () => {
    const appended = mergeCodexToml('model = "x"\r\n', buildCodexTomlBlock(endpoint))
    expect(appended.updated).toBe(false)
    expect(appended.content).toBe(
      `model = "x"\r\n\r\n[mcp_servers.mshell]\r\nurl = "${endpoint}"\r\nbearer_token_env_var = "MSHELL_MCP_TOKEN"\r\ntool_timeout_sec = 180\r\n`
    )
    expect(mergeCodexToml(undefined, 'a = 1').content).toBe('a = 1\n')
    expect(() => mergeCodexToml('[mcp_servers]\nmshell = { url = "x" }\n', 'a = 1')).toThrow('内联')
    expect(
      mergeCodexToml('[mcp_servers."mshell"]\nurl = "x"\n', buildCodexTomlBlock(endpoint)).content
    ).not.toContain('url = "x"')
  })
})

describe('writeMcpClientConfig', () => {
  let dir = ''
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'mshell-client-config-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const input = () => ({ endpoint, token, platform: process.platform, homeDir: dir })

  it('creates missing directories and files', async () => {
    const result = await writeMcpClientConfig('cursor', input())
    expect(result).toMatchObject({ written: true, updated: false, backupPath: undefined })
    expect(result.path).toBe(join(dir, '.cursor', 'mcp.json'))
    expect(JSON.parse(readFileSync(result.path, 'utf8')).mcpServers.mshell.url).toBe(endpoint)
  })

  it('backs up the original file, merges and supports dry runs', async () => {
    const file = join(dir, '.claude.json')
    const original = JSON.stringify({ theme: 'dark', mcpServers: { other: { type: 'stdio' } } })
    writeFileSync(file, original)

    const preview = await writeMcpClientConfig('claude', input(), { dryRun: true })
    expect(preview.written).toBe(false)
    expect(readFileSync(file, 'utf8')).toBe(original)
    expect(JSON.parse(preview.preview).mcpServers.mshell.headers.Authorization).toBe(`Bearer ${token}`)

    const result = await writeMcpClientConfig('claude', input(), { now: new Date('2026-12-18T01:02:03Z') })
    expect(result.written).toBe(true)
    expect(result.backupPath).toBe(`${file}.mshell-backup-20261218-010203`)
    expect(readFileSync(result.backupPath!, 'utf8')).toBe(original)
    const written = JSON.parse(readFileSync(file, 'utf8'))
    expect(written.theme).toBe('dark')
    expect(written.mcpServers.other).toEqual({ type: 'stdio' })
    expect(readdirSync(dir).some((name) => name.includes('mshell-tmp'))).toBe(false)
  })

  it('refuses to overwrite an unparsable JSON file', async () => {
    const file = join(dir, '.cursor', 'mcp.json')
    mkdirSync(join(dir, '.cursor'))
    writeFileSync(file, '{ not json')
    await expect(writeMcpClientConfig('cursor', input())).rejects.toThrow('不是有效的 JSON')
    expect(readFileSync(file, 'utf8')).toBe('{ not json')
  })

  it('writes the Codex table without the token', async () => {
    const file = join(dir, '.codex', 'config.toml')
    mkdirSync(join(dir, '.codex'))
    writeFileSync(file, '[mcp_servers.other]\nurl = "http://x"\n')
    const result = await writeMcpClientConfig('codex', input())
    const content = readFileSync(file, 'utf8')
    expect(result.written).toBe(true)
    expect(content).toContain('[mcp_servers.other]')
    expect(content).toContain('[mcp_servers.mshell]')
    expect(content).not.toContain(token)
  })
})
