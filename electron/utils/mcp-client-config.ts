/**
 * 生成 Claude Code / Codex / Cursor 的 MShell MCP 配置片段，并可安全写入客户端配置文件：
 * 只合并 mshell 条目，写入前备份原文件，原子替换；解析失败时不覆盖。
 */
import * as fs from 'fs'
import * as path from 'path'
import type {
  McpClientKind,
  McpClientSnippet,
  McpClientSnippets,
  McpWriteClientConfigResult
} from '../../src/types/mcp'

export const MCP_SERVER_KEY = 'mshell'
export const CODEX_TOKEN_ENV_VAR = 'MSHELL_MCP_TOKEN'

export interface McpClientConfigInput {
  endpoint: string
  token: string
  platform: NodeJS.Platform
  homeDir: string
}

const joinFor = (platform: NodeJS.Platform, ...parts: string[]) =>
  platform === 'win32' ? path.win32.join(...parts) : path.posix.join(...parts)

const jsonString = (value: string) => JSON.stringify(value)

export function buildClaudeEntry(input: Pick<McpClientConfigInput, 'endpoint' | 'token'>) {
  return {
    type: 'http',
    url: input.endpoint,
    headers: { Authorization: `Bearer ${input.token}` }
  }
}

export function buildCursorEntry(input: Pick<McpClientConfigInput, 'endpoint' | 'token'>) {
  return {
    url: input.endpoint,
    headers: { Authorization: `Bearer ${input.token}` }
  }
}

/** Codex 配置块：令牌通过环境变量读取，不写入 config.toml */
export function buildCodexTomlBlock(endpoint: string): string {
  return [
    `[mcp_servers.${MCP_SERVER_KEY}]`,
    `url = ${jsonString(endpoint)}`,
    `bearer_token_env_var = ${jsonString(CODEX_TOKEN_ENV_VAR)}`,
    'tool_timeout_sec = 180'
  ].join('\n')
}

export function buildMcpClientSnippets(input: McpClientConfigInput): McpClientSnippets {
  const { endpoint, token, platform, homeDir } = input
  const header = `Authorization: Bearer ${token}`
  const isWindows = platform === 'win32'
  const shellRc = platform === 'darwin' ? '~/.zshrc' : '~/.bashrc'

  const claude: McpClientSnippet = {
    command: `claude mcp add --transport http --scope user ${MCP_SERVER_KEY} ${endpoint} --header "${header}"`,
    config: JSON.stringify({ mcpServers: { [MCP_SERVER_KEY]: buildClaudeEntry(input) } }, null, 2),
    language: 'json',
    path: joinFor(platform, homeDir, '.claude.json'),
    notes: [
      '推荐直接执行上面的命令（--scope user 会写入用户级配置，对所有项目生效）。',
      '不要把令牌写进项目目录的 .mcp.json：该文件通常会提交到 Git，令牌会随仓库泄露。',
      '重新生成令牌或修改端口后，需要更新配置并重启 Claude Code。'
    ]
  }

  const codex: McpClientSnippet = {
    config: buildCodexTomlBlock(endpoint),
    language: 'toml',
    path: joinFor(platform, homeDir, '.codex', 'config.toml'),
    envCommand: isWindows
      ? `setx ${CODEX_TOKEN_ENV_VAR} "${token}"`
      : `echo 'export ${CODEX_TOKEN_ENV_VAR}="${token}"' >> ${shellRc}`,
    notes: [
      `令牌通过环境变量 ${CODEX_TOKEN_ENV_VAR} 提供，不写入 config.toml。`,
      isWindows
        ? 'setx 只对之后新打开的终端和应用生效：执行后请完全退出 Codex（含托盘），再从新终端或开始菜单重新打开。'
        : `macOS 默认 Shell 为 zsh（~/.zshrc），多数 Linux 为 bash（~/.bashrc），请写入你实际使用的 Shell 配置文件，然后重新打开终端。`,
      '修改配置或重新生成令牌后，需要重启 Codex 才会重新加载 MCP 服务。',
      '也可以改用 http_headers = { "Authorization" = "Bearer <令牌>" } 直接写入令牌，但令牌会以明文保存在配置文件中。'
    ]
  }

  const cursor: McpClientSnippet = {
    config: JSON.stringify({ mcpServers: { [MCP_SERVER_KEY]: buildCursorEntry(input) } }, null, 2),
    language: 'json',
    path: joinFor(platform, homeDir, '.cursor', 'mcp.json'),
    notes: [
      '这是 Cursor 的全局配置；不要写入项目内的 .cursor/mcp.json 以免令牌随仓库提交。',
      '保存后在 Cursor 设置 - MCP 中确认 mshell 已启用。'
    ]
  }

  return { claude, codex, cursor, generic: { endpoint, header } }
}

// ---------------------------------------------------------------------------
// 合并逻辑（纯函数）
// ---------------------------------------------------------------------------

/** 合并 JSON 配置中的 mcpServers.mshell；existing 为空时新建。解析失败抛错，不覆盖 */
export function mergeJsonMcpConfig(
  existing: string | undefined,
  entry: Record<string, unknown>
): { content: string; updated: boolean } {
  let config: Record<string, any> = {}
  if (existing !== undefined && existing.trim()) {
    let parsed: unknown
    try {
      parsed = JSON.parse(existing.replace(/^\uFEFF/, ''))
    } catch {
      throw new Error('现有配置文件不是有效的 JSON，已停止写入以免覆盖。请手动修正后重试，或复制配置片段手动添加')
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('现有配置文件格式不是 JSON 对象，已停止写入')
    }
    config = parsed as Record<string, any>
  }
  const servers = config.mcpServers
  if (servers !== undefined && (typeof servers !== 'object' || servers === null || Array.isArray(servers))) {
    throw new Error('现有配置中的 mcpServers 不是对象，已停止写入')
  }
  const updated = Boolean(servers && Object.prototype.hasOwnProperty.call(servers, MCP_SERVER_KEY))
  config.mcpServers = { ...(servers || {}), [MCP_SERVER_KEY]: entry }
  return { content: `${JSON.stringify(config, null, 2)}\n`, updated }
}

const TABLE_HEADER = /^\s*\[\[?\s*([^\]]*?)\s*\]\]?\s*(?:#.*)?$/

const normalizeTomlKey = (key: string) =>
  key
    .split('.')
    .map((part) => part.trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1'))
    .join('.')

/**
 * 替换或追加 Codex config.toml 中的 [mcp_servers.mshell] 表（连同其子表 [mcp_servers.mshell.*]），
 * 其它表和注释原样保留。
 */
export function mergeCodexToml(existing: string | undefined, block: string): { content: string; updated: boolean } {
  const source = (existing || '').replace(/^\uFEFF/, '')
  const eol = source.includes('\r\n') ? '\r\n' : '\n'
  const lines = source.length ? source.split(/\r?\n/) : []
  const target = `mcp_servers.${MCP_SERVER_KEY}`
  const output: string[] = []
  let skipping = false
  let insertAt = -1
  let currentTable = ''

  for (const line of lines) {
    const header = TABLE_HEADER.exec(line)
    if (header) {
      currentTable = normalizeTomlKey(header[1])
      const isTarget = currentTable === target || currentTable.startsWith(`${target}.`)
      if (isTarget) {
        if (insertAt < 0) insertAt = output.length
        skipping = true
        continue
      }
      skipping = false
    } else if (!skipping && currentTable === 'mcp_servers' && new RegExp(`^\\s*["']?${MCP_SERVER_KEY}["']?\\s*=`).test(line)) {
      throw new Error('config.toml 在 [mcp_servers] 中以内联方式定义了 mshell，请手动修改，已停止写入')
    } else if (!skipping && currentTable === '' && new RegExp(`^\\s*mcp_servers\\s*\\.\\s*["']?${MCP_SERVER_KEY}["']?\\s*[.=]`).test(line)) {
      throw new Error('config.toml 以点号键方式定义了 mcp_servers.mshell，请手动修改，已停止写入')
    }
    if (!skipping) output.push(line)
  }

  const blockLines = block.split('\n')
  const updated = insertAt >= 0
  if (updated) {
    // 保留与下一个表之间的空行
    output.splice(insertAt, 0, ...blockLines, '')
  } else {
    while (output.length && output[output.length - 1].trim() === '') output.pop()
    if (output.length) output.push('')
    output.push(...blockLines)
  }
  // 合并多余空行
  const compact: string[] = []
  for (const line of output) {
    if (line.trim() === '' && compact.length && compact[compact.length - 1].trim() === '') continue
    compact.push(line)
  }
  while (compact.length && compact[compact.length - 1].trim() === '') compact.pop()
  return { content: compact.join(eol) + eol, updated }
}

// ---------------------------------------------------------------------------
// 写入
// ---------------------------------------------------------------------------

const timestamp = (date: Date) =>
  date.toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-')

export async function writeMcpClientConfig(
  client: McpClientKind,
  input: McpClientConfigInput,
  options: { dryRun?: boolean; now?: Date; filePath?: string } = {}
): Promise<McpWriteClientConfigResult> {
  if (client !== 'claude' && client !== 'codex' && client !== 'cursor') {
    throw new Error('不支持的客户端类型')
  }
  const snippets = buildMcpClientSnippets(input)
  const filePath = options.filePath || snippets[client].path

  let existing: string | undefined
  try {
    existing = await fs.promises.readFile(filePath, 'utf8')
  } catch (error: any) {
    if (error?.code !== 'ENOENT') throw new Error(`无法读取配置文件 ${filePath}：${error?.message || error}`)
  }

  const merged =
    client === 'codex'
      ? mergeCodexToml(existing, buildCodexTomlBlock(input.endpoint))
      : mergeJsonMcpConfig(existing, client === 'claude' ? buildClaudeEntry(input) : buildCursorEntry(input))

  if (options.dryRun) {
    return { path: filePath, preview: merged.content, written: false, updated: merged.updated }
  }
  if (existing === merged.content) {
    return { path: filePath, preview: merged.content, written: false, updated: merged.updated }
  }

  await fs.promises.mkdir(path.dirname(filePath), { recursive: true })
  let backupPath: string | undefined
  if (existing !== undefined) {
    backupPath = `${filePath}.mshell-backup-${timestamp(options.now || new Date())}`
    await fs.promises.copyFile(filePath, backupPath)
  }
  const tempPath = `${filePath}.mshell-tmp-${process.pid}-${Date.now()}`
  try {
    await fs.promises.writeFile(tempPath, merged.content, { encoding: 'utf8', mode: 0o600 })
    await fs.promises.rename(tempPath, filePath)
  } catch (error) {
    await fs.promises.rm(tempPath, { force: true }).catch(() => undefined)
    throw error
  }
  return { path: filePath, backupPath, preview: merged.content, written: true, updated: merged.updated }
}
