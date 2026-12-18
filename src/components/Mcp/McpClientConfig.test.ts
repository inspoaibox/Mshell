import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import ElementPlus from 'element-plus'
import i18n from '@/i18n'
import McpClientConfig from './McpClientConfig.vue'
import type { McpClientSnippets } from '@/types/mcp'

const TOKEN = 'tok_ABCDEFGHIJKLMNOPQRSTUVWXYZ123456'

const snippets: McpClientSnippets = {
  claude: {
    command: `claude mcp add --transport http mshell http://127.0.0.1:47821/mcp --header "Authorization: Bearer ${TOKEN}"`,
    config: JSON.stringify({ mcpServers: { mshell: { headers: { Authorization: `Bearer ${TOKEN}` } } } }, null, 2),
    language: 'json',
    path: '~/.claude.json',
    notes: ['重启 Claude Code']
  },
  codex: {
    command: 'codex mcp add mshell --url http://127.0.0.1:47821/mcp --bearer-token-env-var MSHELL_MCP_TOKEN',
    config: '[mcp_servers.mshell]\nurl = "http://127.0.0.1:47821/mcp"\nbearer_token_env_var = "MSHELL_MCP_TOKEN"',
    language: 'toml',
    path: '~/.codex/config.toml',
    envCommand: `setx MSHELL_MCP_TOKEN "${TOKEN}"`,
    notes: []
  },
  cursor: {
    config: JSON.stringify({ mcpServers: { mshell: { url: 'http://127.0.0.1:47821/mcp' } } }),
    language: 'json',
    path: '~/.cursor/mcp.json',
    notes: []
  },
  generic: { endpoint: 'http://127.0.0.1:47821/mcp', header: `Authorization: Bearer ${TOKEN}` }
}

const flush = async () => {
  for (let i = 0; i < 4; i++) await nextTick()
  await Promise.resolve()
}

describe('McpClientConfig', () => {
  let app: App | null = null
  let host: HTMLElement
  const writeText = vi.fn().mockResolvedValue(undefined)
  const writeClientConfig = vi.fn()

  beforeEach(() => {
    writeText.mockClear()
    writeClientConfig.mockReset()
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    vi.stubGlobal('electronAPI', {
      mcp: {
        getClientSnippets: vi.fn().mockResolvedValue({ success: true, data: snippets }),
        writeClientConfig
      }
    })
    host = document.createElement('div')
    document.body.append(host)
    app = createApp({
      render: () => h(McpClientConfig, { token: TOKEN, endpoint: 'http://127.0.0.1:47821/mcp' })
    })
    app.use(ElementPlus).use(i18n).mount(host)
  })

  afterEach(() => {
    app?.unmount()
    app = null
    host.remove()
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
  })

  it('renders tabs for each client and masks the token by default', async () => {
    await vi.waitFor(() => expect(host.querySelector('[data-client="claude"]')).not.toBeNull())
    const tabs = Array.from(host.querySelectorAll('.el-tabs__item')).map((el) => el.textContent?.trim())
    expect(tabs).toEqual(['Claude Code', 'Codex', 'Cursor', '通用 HTTP'])
    expect(host.textContent).not.toContain(TOKEN)
    expect(host.textContent).toContain('tok_')
    expect(host.textContent).toContain('~/.codex/config.toml')
    expect(host.textContent).toContain('setx MSHELL_MCP_TOKEN')

    ;(host.querySelector('.mcp-token-toggle') as HTMLButtonElement).click()
    await flush()
    expect(host.textContent).toContain(TOKEN)
  })

  it('copies the real token even while masked', async () => {
    await vi.waitFor(() => expect(host.querySelector('[data-client="claude"]')).not.toBeNull())
    ;(host.querySelector('[data-client="claude"] .copy-config') as HTMLButtonElement).click()
    await flush()
    expect(writeText).toHaveBeenCalledWith(snippets.claude.config)
    expect(writeText.mock.calls[0][0]).toContain(TOKEN)
    await vi.waitFor(() => expect(document.body.textContent).toContain('请勿发到聊天或截图'))

    ;(host.querySelector('[data-client="codex"] .copy-env') as HTMLButtonElement).click()
    await flush()
    expect(writeText).toHaveBeenLastCalledWith(snippets.codex.envCommand)
  })

  it('previews with dryRun before writing and shows the result paths', async () => {
    writeClientConfig
      .mockResolvedValueOnce({
        success: true,
        data: { path: 'C:/Users/me/.claude.json', preview: `{"token":"${TOKEN}"}`, written: false, updated: false }
      })
      .mockResolvedValueOnce({
        success: true,
        data: {
          path: 'C:/Users/me/.claude.json',
          backupPath: 'C:/Users/me/.claude.json.bak',
          preview: '{}',
          written: true,
          updated: true
        }
      })
    await vi.waitFor(() => expect(host.querySelector('[data-client="claude"]')).not.toBeNull())
    ;(host.querySelector('[data-client="claude"] .write-config') as HTMLButtonElement).click()
    await vi.waitFor(() => expect(writeClientConfig).toHaveBeenCalledWith('claude', { dryRun: true }))
    await flush()
    await vi.waitFor(() => expect(document.body.querySelector('.confirm-write')).not.toBeNull())
    expect(document.body.querySelector('.mcp-code-preview')?.textContent).not.toContain(TOKEN)

    ;(document.body.querySelector('.confirm-write') as HTMLButtonElement).click()
    await vi.waitFor(() => expect(writeClientConfig).toHaveBeenLastCalledWith('claude'))
    await vi.waitFor(() => expect(host.textContent).toContain('C:/Users/me/.claude.json.bak'))
    expect(host.textContent).toContain('已更新原有 mshell 配置')
  })
})
