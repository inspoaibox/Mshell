import { createServer } from 'node:http'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const settings = {
    enabled: true,
    permissionMode: 'query' as 'query' | 'confirm' | 'execute',
    allowWriteEnabled: false,
    host: '127.0.0.1' as const,
    port: 47821,
    token: 'test-mcp-token-that-is-long-enough-for-auth',
    protectSecrets: true,
    executeUntil: undefined as string | undefined
  }

  return {
    settings,
    auditLog: vi.fn(),
    updateSettings: vi.fn(),
    getFocusedWindow: vi.fn(),
    getAllConnections: vi.fn(),
    getConnection: vi.fn(),
    executeCommand: vi.fn(),
    executeCommandDetailed: vi.fn(),
    hasSFTP: vi.fn(),
    initSFTP: vi.fn(),
    writeFile: vi.fn(),
    getFileSize: vi.fn(),
    readFileLimited: vi.fn(),
    readFilePreview: vi.fn(),
    realpath: vi.fn(),
    portInspect: vi.fn(),
    firewallInspect: vi.fn(),
    fail2banOverview: vi.fn(),
    securityDetails: vi.fn(),
    dockerOverview: vi.fn()
  }
})

vi.mock('electron', () => ({
  app: { getVersion: () => '0.2.16' },
  BrowserWindow: { getAllWindows: () => [], getFocusedWindow: mocks.getFocusedWindow },
  Notification: { isSupported: () => false }
}))

vi.mock('../AuditLogManager', () => ({
  AuditAction: {
    MCP_TOOL_CALL: 'mcp-tool-call',
    MCP_APPROVAL: 'mcp-approval',
    MCP_CONFIG_CHANGE: 'mcp-config-change'
  },
  auditLogManager: { log: mocks.auditLog }
}))

vi.mock('../SSHConnectionManager', () => ({
  sshConnectionManager: {
    getAllConnections: mocks.getAllConnections,
    getConnection: mocks.getConnection,
    executeCommand: mocks.executeCommand,
    executeCommandDetailed: mocks.executeCommandDetailed
  }
}))

vi.mock('../SFTPManager', () => ({
  sftpManager: {
    hasSFTP: mocks.hasSFTP,
    initSFTP: mocks.initSFTP,
    writeFile: mocks.writeFile,
    getFileSize: mocks.getFileSize,
    readFileLimited: mocks.readFileLimited,
    readFilePreview: mocks.readFilePreview,
    realpath: mocks.realpath
  }
}))

vi.mock('../PortManager', () => ({ portManager: { inspect: mocks.portInspect } }))
vi.mock('../FirewallManager', () => ({ firewallManager: { inspect: mocks.firewallInspect } }))
vi.mock('../Fail2BanManager', () => ({
  fail2banManager: { getOverview: mocks.fail2banOverview }
}))
vi.mock('../ServerSecurityManager', () => ({
  serverSecurityManager: { getDetails: mocks.securityDetails }
}))
vi.mock('../DockerManager', () => ({ dockerManager: { getOverview: mocks.dockerOverview } }))

vi.mock('../../utils/app-settings', () => ({
  appSettingsManager: {
    getSettings: () => ({ agentMcp: { ...mocks.settings } }),
    updateSettings: mocks.updateSettings
  }
}))

vi.mock('../../utils/logger', () => ({
  logger: { logInfo: vi.fn(), logError: vi.fn() }
}))

import { mcpServerManager } from '../MCPServerManager'

async function getAvailablePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 47821
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  )
  return port
}

async function postMcp(port: number, body: Record<string, unknown>, authorized = true) {
  const headers: Record<string, string> = {
    Accept: 'application/json, text/event-stream',
    'Content-Type': 'application/json'
  }
  if (authorized) {
    headers.Authorization = `Bearer ${mocks.settings.token}`
  }

  return fetch(`http://127.0.0.1:${port}/mcp`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body)
  })
}

async function readMcpPayload(response: Response): Promise<any> {
  const text = await response.text()
  if (response.headers.get('content-type')?.includes('application/json')) {
    return JSON.parse(text)
  }

  const dataLine = text.split(/\r?\n/).find((line) => line.startsWith('data:'))
  if (!dataLine) {
    throw new Error(`MCP response did not contain a data event: ${text}`)
  }
  return JSON.parse(dataLine.slice('data:'.length).trim())
}


const connection = {
  id: 'conn',
  status: 'connected',
  client: {},
  options: { host: 'server.example', port: 22, username: 'root', sessionName: 'Prod' },
  lastActivity: new Date('2026-09-03T00:00:00.000Z')
}

function makeWindow() {
  return {
    isDestroyed: vi.fn(() => false),
    isMinimized: vi.fn(() => false),
    isFocused: vi.fn(() => true),
    restore: vi.fn(),
    show: vi.fn(),
    focus: vi.fn(),
    webContents: { send: vi.fn() }
  }
}

const approvalRequests = (window: ReturnType<typeof makeWindow>) =>
  window.webContents.send.mock.calls
    .filter(([event]) => event === 'mcp:approval-request')
    .map(([, request]) => request)

const toolCall = (port: number, id: number, name: string, args: Record<string, unknown>) =>
  postMcp(port, { jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } })

const resultText = async (response: Promise<Response>) => {
  const payload = await readMcpPayload(await response)
  return payload.result as { isError?: boolean; content: Array<{ text: string }> }
}

async function startServer() {
  const port = await getAvailablePort()
  mocks.settings.port = port
  await mcpServerManager.applySettings({ ...mocks.settings } as any)
  return port
}

describe('MCPServerManager features', () => {
  beforeEach(() => {
    mocks.updateSettings.mockImplementation(async (updates: any) => {
      if (updates.agentMcp) {
        const next = { ...updates.agentMcp }
        if (next.permissionMode !== 'execute') delete next.executeUntil
        Object.keys(mocks.settings).forEach((key) => {
          if (!(key in next)) (mocks.settings as any)[key] = undefined
        })
        Object.assign(mocks.settings, next)
      }
    })
    mocks.getConnection.mockReturnValue(connection)
    mocks.hasSFTP.mockReturnValue(true)
  })

  afterEach(async () => {
    await mcpServerManager.stop()
    Object.assign(mocks.settings, {
      enabled: true,
      permissionMode: 'query',
      allowWriteEnabled: false,
      protectSecrets: true,
      executeUntil: undefined,
      token: 'test-mcp-token-that-is-long-enough-for-auth'
    })
    mcpServerManager.clearActivity()
    vi.useRealTimers()
    vi.clearAllMocks()
    mocks.executeCommandDetailed.mockReset()
    mocks.readFilePreview.mockReset()
  })

  it('reports a readable lastError when the port is occupied and rolls back setPort', async () => {
    const blocker = createServer()
    await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', resolve))
    const busyPort = (blocker.address() as { port: number }).port
    try {
      const port = await startServer()
      const result = await mcpServerManager.setPort(busyPort)
      expect(result.success).toBe(false)
      expect(result.error).toBe(`端口 ${busyPort} 已被占用，请在设置中更换端口`)
      expect(mocks.settings.port).toBe(port)
      const status = mcpServerManager.getStatus()
      expect(status).toMatchObject({ running: true, port })
      expect(status.lastError).toBeUndefined()
      expect((await postMcp(port, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).status).toBe(200)
      expect(mocks.auditLog).toHaveBeenCalledWith(
        'mcp-config-change',
        expect.objectContaining({
          details: expect.objectContaining({ change: 'port', rolledBack: true }),
          success: false,
          force: true
        })
      )

      await mcpServerManager.stop()
      mocks.settings.port = busyPort
      const failed = await mcpServerManager.applySettings({ ...mocks.settings } as any)
      expect(failed.success).toBe(false)
      expect(mcpServerManager.getStatus()).toMatchObject({
        running: false,
        lastError: `端口 ${busyPort} 已被占用，请在设置中更换端口`
      })
      expect((await mcpServerManager.setPort(80)).error).toContain('1024-65535')
    } finally {
      await new Promise<void>((resolve) => blocker.close(() => resolve()))
    }
  })

  it('moves to a new free port', async () => {
    await startServer()
    const next = await getAvailablePort()
    await expect(mcpServerManager.setPort(next)).resolves.toEqual({ success: true })
    expect(mcpServerManager.getStatus()).toMatchObject({ running: true, port: next })
  })

  it('tests the connection without registering the self test as a client', async () => {
    await startServer()
    const result = await mcpServerManager.testConnection()
    expect(result.error).toBeUndefined()
    expect(result.success).toBe(true)
    expect(result.data).toMatchObject({ serverName: 'mshell', serverVersion: '0.2.16', toolCount: 16 })
    expect(result.data!.latencyMs).toBeGreaterThanOrEqual(0)
    expect(mcpServerManager.getClients()).toEqual([])
  })

  it('records MCP clients from initialize and attributes tool calls', async () => {
    const port = await startServer()
    await readMcpPayload(
      await postMcp(port, {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 'claude-code', version: '2.1.0' }
        }
      })
    )
    mocks.getAllConnections.mockReturnValue([connection])
    await resultText(toolCall(port, 2, 'list_ssh_sessions', {}))
    expect(mcpServerManager.getClients()).toEqual([
      expect.objectContaining({ name: 'claude-code', version: '2.1.0', requestCount: 1 })
    ])
    const [entry] = mcpServerManager.getActivity()
    expect(entry).toMatchObject({ tool: 'list_ssh_sessions', clientName: 'claude-code', status: 'success' })
  })

  it('shows warnings, dangers, queue length and client name, and returns the denial reason', async () => {
    mocks.settings.permissionMode = 'confirm'
    const window = makeWindow()
    mocks.getFocusedWindow.mockReturnValue(window)
    const port = await startServer()

    const first = resultText(toolCall(port, 1, 'execute_command', { connectionId: 'conn', command: 'rm -rf /' }))
    const second = resultText(
      toolCall(port, 2, 'execute_command', { connectionId: 'conn', command: 'echo a\necho b' })
    )
    await vi.waitFor(() => expect(approvalRequests(window)).toHaveLength(1))
    await vi.waitFor(() => expect(mcpServerManager.getStatus().pendingApprovals).toBe(2))
    const [request] = approvalRequests(window)
    expect(request.dangers.join()).toContain('rm -r')
    expect(request.queueLength).toBeGreaterThanOrEqual(1)
    expect(mcpServerManager.resolveApproval(request.approvalId, false, { reason: '不要删根目录' })).toBe(true)
    const denied = await first
    expect(denied.isError).toBe(true)
    expect(denied.content[0].text).toContain('不要删根目录')

    await vi.waitFor(() => expect(approvalRequests(window)).toHaveLength(2))
    const secondRequest = approvalRequests(window)[1]
    expect(secondRequest.warnings.join()).toContain('2 行')
    expect(secondRequest.queueLength).toBe(1)
    mcpServerManager.resolveApproval(secondRequest.approvalId, false)
    await second

    expect(mocks.executeCommandDetailed).not.toHaveBeenCalled()
    expect(mcpServerManager.getActivity()[0]).toMatchObject({ status: 'denied', write: true })
    expect(mocks.auditLog).toHaveBeenCalledWith(
      'mcp-approval',
      expect.objectContaining({
        details: expect.objectContaining({ outcome: 'denied', reason: '不要删根目录', command: 'rm -rf /' }),
        force: true
      })
    )
  })

  it('remembers an approval for identical requests and forgets it on mode change', async () => {
    mocks.settings.permissionMode = 'confirm'
    const window = makeWindow()
    mocks.getFocusedWindow.mockReturnValue(window)
    mocks.executeCommandDetailed.mockResolvedValue({ stdout: 'ok\n', stderr: '', exitCode: 0 })
    const port = await startServer()
    const args = { connectionId: 'conn', command: 'systemctl restart nginx' }

    const first = resultText(toolCall(port, 1, 'execute_command', args))
    await vi.waitFor(() => expect(approvalRequests(window)).toHaveLength(1))
    mcpServerManager.resolveApproval(approvalRequests(window)[0].approvalId, true, {
      rememberForSession: true
    })
    expect((await first).isError).toBeUndefined()

    const second = await resultText(toolCall(port, 2, 'execute_command', args))
    expect(second.isError).toBeUndefined()
    expect(approvalRequests(window)).toHaveLength(1)
    expect(mocks.executeCommandDetailed).toHaveBeenCalledTimes(2)
    expect(mocks.auditLog).toHaveBeenCalledWith(
      'mcp-approval',
      expect.objectContaining({
        details: expect.objectContaining({ outcome: 'auto-approved', note: 'auto-approved (remembered)' })
      })
    )

    // 不同命令仍需确认
    const other = resultText(
      toolCall(port, 3, 'execute_command', { connectionId: 'conn', command: 'systemctl restart redis' })
    )
    await vi.waitFor(() => expect(approvalRequests(window)).toHaveLength(2))
    mcpServerManager.resolveApproval(approvalRequests(window)[1].approvalId, false)
    await other

    await mcpServerManager.setPermissionMode('confirm')
    const third = resultText(toolCall(port, 4, 'execute_command', args))
    await vi.waitFor(() => expect(approvalRequests(window)).toHaveLength(3))
    mcpServerManager.resolveApproval(approvalRequests(window)[2].approvalId, false)
    await third
  })

  it('rejects requests beyond the pending approval cap immediately', async () => {
    mocks.settings.permissionMode = 'confirm'
    const window = makeWindow()
    mocks.getFocusedWindow.mockReturnValue(window)
    const port = await startServer()
    const calls = Array.from({ length: 10 }, (_, index) =>
      resultText(toolCall(port, index, 'execute_command', { connectionId: 'conn', command: `touch /tmp/${index}` }))
    )
    await vi.waitFor(() => expect(mcpServerManager.getStatus().pendingApprovals).toBe(10))
    const overflow = await resultText(
      toolCall(port, 99, 'execute_command', { connectionId: 'conn', command: 'touch /tmp/x' })
    )
    expect(overflow.isError).toBe(true)
    expect(overflow.content[0].text).toBe('待确认请求过多，请稍后重试')
    mcpServerManager.onAppLocked()
    const results = await Promise.all(calls)
    expect(results.every((result) => result.isError)).toBe(true)
    expect(results[0].content[0].text).toContain('MShell 已锁屏')
    expect(mcpServerManager.getStatus().pendingApprovals).toBe(0)
  })

  it('reads the previous file content for write approvals', async () => {
    mocks.settings.permissionMode = 'confirm'
    const window = makeWindow()
    mocks.getFocusedWindow.mockReturnValue(window)
    mocks.readFilePreview.mockResolvedValue({ data: 'old\n', truncated: false, size: 4 })
    const port = await startServer()
    const call = resultText(
      toolCall(port, 1, 'write_remote_file', { connectionId: 'conn', filePath: '/etc/app.conf', content: 'new\n' })
    )
    await vi.waitFor(() => expect(approvalRequests(window)).toHaveLength(1))
    const [request] = approvalRequests(window)
    expect(request).toMatchObject({ previousContent: 'old\n', previousContentTruncated: false })
    expect(request.dangers.join()).toContain('/etc')
    mcpServerManager.resolveApproval(request.approvalId, true)
    mocks.writeFile.mockResolvedValue(undefined)
    expect((await call).isError).toBeUndefined()
    const audit = mocks.auditLog.mock.calls.find(
      ([action, entry]) => action === 'mcp-tool-call' && entry.resource === 'write_remote_file'
    )
    expect(audit?.[1].details).toMatchObject({
      filePath: '/etc/app.conf',
      bytes: 4,
      contentSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      permissionMode: 'confirm',
      sessionName: 'Prod'
    })
  })

  it('times out unanswered approvals with a clear message', async () => {
    mocks.settings.permissionMode = 'confirm'
    const window = makeWindow()
    mocks.getFocusedWindow.mockReturnValue(window)
    const port = await startServer()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const call = resultText(toolCall(port, 1, 'execute_command', { connectionId: 'conn', command: 'uptime' }))
    await vi.waitFor(() => expect(approvalRequests(window)).toHaveLength(1))
    await vi.advanceTimersByTimeAsync(120_001)
    vi.useRealTimers()
    const result = await call
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('120 秒')
    expect(window.webContents.send).toHaveBeenCalledWith('mcp:approval-closed', {
      approvalId: approvalRequests(window)[0].approvalId,
      reason: 'timeout'
    })
  })

  it('reverts a timed execute mode to query mode', async () => {
    expect((await mcpServerManager.setPermissionMode('execute', { durationMinutes: 3 })).success).toBe(false)
    expect((await mcpServerManager.setPermissionMode('confirm', { durationMinutes: 10 })).success).toBe(false)

    vi.useFakeTimers()
    await mcpServerManager.setPermissionMode('execute', { durationMinutes: 5 })
    expect(mocks.settings.permissionMode).toBe('execute')
    expect(Date.parse(mocks.settings.executeUntil!)).toBe(Date.now() + 5 * 60_000)
    expect(mcpServerManager.getStatus().executeUntil).toBe(mocks.settings.executeUntil)
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 10)
    expect(mocks.settings.permissionMode).toBe('query')
    expect(mocks.settings.executeUntil).toBeUndefined()
    expect(mocks.auditLog).toHaveBeenCalledWith(
      'mcp-config-change',
      expect.objectContaining({
        details: expect.objectContaining({ change: 'permissionMode', reason: 'execute-mode-expired' })
      })
    )
    vi.useRealTimers()

    // 启动时已过期
    Object.assign(mocks.settings, {
      enabled: false,
      permissionMode: 'execute',
      executeUntil: new Date(Date.now() - 1000).toISOString()
    })
    await mcpServerManager.initialize()
    await vi.waitFor(() => expect(mocks.settings.permissionMode).toBe('query'))
  })

  it('blocks sensitive files and redacts secrets in read-only outputs', async () => {
    const port = await startServer()
    mocks.realpath.mockImplementation(async (_id: string, path: string) =>
      path === '/srv/app/link' ? '/root/.ssh/id_rsa' : path
    )
    const blocked = await resultText(
      toolCall(port, 1, 'read_remote_file', { connectionId: 'conn', filePath: '/srv/app/../.env' })
    )
    expect(blocked.isError).toBe(true)
    expect(blocked.content[0].text).toContain('已阻止读取敏感文件')
    const viaLink = await resultText(
      toolCall(port, 2, 'read_remote_file', { connectionId: 'conn', filePath: '/srv/app/link' })
    )
    expect(viaLink.isError).toBe(true)
    expect(mocks.readFileLimited).not.toHaveBeenCalled()
    expect(mcpServerManager.getActivity()[0].status).toBe('denied')

    mocks.getFileSize.mockResolvedValue(40)
    mocks.readFileLimited.mockResolvedValue('DB_PASSWORD=hunter2\nname=app\n')
    const read = await resultText(
      toolCall(port, 3, 'read_remote_file', { connectionId: 'conn', filePath: '/srv/app/config.ini' })
    )
    expect(JSON.parse(read.content[0].text).content).toBe('DB_PASSWORD=******\nname=app\n')
    expect(read.content[1].text).toContain('1 处')

    mocks.executeCommandDetailed.mockResolvedValue({
      stdout: 'url=postgres://app:s3cret@db/app\n',
      stderr: '',
      exitCode: 0
    })
    const command = await resultText(
      toolCall(port, 4, 'execute_readonly_command', { connectionId: 'conn', command: 'uname -a' })
    )
    expect(JSON.parse(command.content[0].text).output).toBe('url=postgres://app:******@db/app\n')

    mocks.settings.protectSecrets = false
    const raw = await resultText(
      toolCall(port, 5, 'read_remote_file', { connectionId: 'conn', filePath: '/srv/app/config.ini' })
    )
    expect(JSON.parse(raw.content[0].text).content).toContain('hunter2')
    expect(raw.content).toHaveLength(1)
    expect(JSON.stringify(mocks.auditLog.mock.calls)).not.toContain('hunter2')
  })

  it('times out reads of special files', async () => {
    const port = await startServer()
    mocks.realpath.mockImplementation(async (_id: string, path: string) => path)
    mocks.getFileSize.mockResolvedValue(0)
    mocks.readFileLimited.mockReturnValue(new Promise(() => undefined))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const call = resultText(toolCall(port, 1, 'read_remote_file', { connectionId: 'conn', filePath: '/tmp/fifo' }))
    await vi.waitFor(() => expect(mocks.readFileLimited).toHaveBeenCalled())
    await vi.advanceTimersByTimeAsync(30_001)
    vi.useRealTimers()
    const result = await call
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('读取文件超时')
  })

  it('wires the structured read-only tools to the existing managers', async () => {
    const port = await startServer()
    mocks.portInspect.mockResolvedValue({ hostname: 'h', ports: [{ port: 22 }], warnings: [] })
    mocks.firewallInspect.mockResolvedValue({
      osName: 'Ubuntu',
      tools: [],
      rawRules: { ufw: ['secret raw'] },
      rules: [{ tool: 'ufw', action: 'allow', summary: '22/tcp', port: '22', raw: 'x', key: 'k' }],
      errors: []
    })
    mocks.fail2banOverview.mockResolvedValue({ installed: true, jails: [] })
    mocks.securityDetails.mockResolvedValue({
      logins: Array.from({ length: 250 }, (_, index) => ({ user: `u${index}` })),
      authEvents: [{ message: 'Accepted password for root token=abc123' }],
      failedSources: []
    })
    mocks.dockerOverview.mockResolvedValue({
      environment: { installed: true },
      containers: [{ id: '1', name: 'web', image: 'nginx', state: 'running', extra: 'x' }],
      warnings: []
    })

    const ports = JSON.parse((await resultText(toolCall(port, 1, 'list_listening_ports', { connectionId: 'conn' }))).content[0].text)
    expect(ports).toMatchObject({ connectionId: 'conn', ports: [{ port: 22 }] })
    expect(mocks.portInspect).toHaveBeenCalledWith('conn')

    const firewall = JSON.parse((await resultText(toolCall(port, 2, 'get_firewall_status', { connectionId: 'conn' }))).content[0].text)
    expect(firewall).not.toHaveProperty('rawRules')
    expect(firewall.rules).toEqual([expect.objectContaining({ action: 'allow', summary: '22/tcp' })])

    const fail2ban = JSON.parse((await resultText(toolCall(port, 3, 'get_fail2ban_status', { connectionId: 'conn' }))).content[0].text)
    expect(fail2ban).toMatchObject({ installed: true })

    const security = await resultText(toolCall(port, 4, 'get_security_overview', { connectionId: 'conn' }))
    const securityData = JSON.parse(security.content[0].text)
    expect(securityData.logins).toHaveLength(200)
    expect(securityData.loginsTruncated).toBe(true)
    expect(securityData.authEvents[0].message).toContain('token=******')

    const containers = JSON.parse((await resultText(toolCall(port, 5, 'list_containers', { connectionId: 'conn' }))).content[0].text)
    expect(containers.containers[0]).toEqual(
      expect.objectContaining({ id: '1', name: 'web', image: 'nginx', state: 'running' })
    )
    expect(containers.containers[0]).not.toHaveProperty('extra')

    mocks.executeCommandDetailed.mockResolvedValueOnce({
      stdout: 'regular file|12|1700000000|644|root|root\n',
      stderr: '',
      exitCode: 0
    })
    const stat = JSON.parse((await resultText(toolCall(port, 6, 'stat_remote_file', { connectionId: 'conn', path: "/tmp/it's" }))).content[0].text)
    expect(stat).toMatchObject({ exists: true, type: 'regular file', size: 12, permissions: '644', owner: 'root' })
    expect(mocks.executeCommandDetailed.mock.calls[0][1]).toContain(`'/tmp/it'"'"'s'`)
    mocks.executeCommandDetailed.mockResolvedValueOnce({
      stdout: '',
      stderr: "stat: cannot statx '/nope': No such file or directory\n",
      exitCode: 1
    })
    const missing = JSON.parse((await resultText(toolCall(port, 7, 'stat_remote_file', { connectionId: 'conn', path: '/nope' }))).content[0].text)
    expect(missing).toEqual({ connectionId: 'conn', path: '/nope', exists: false })

    mocks.getConnection.mockReturnValue({ ...connection, status: 'disconnected' })
    const offline = await resultText(toolCall(port, 8, 'list_listening_ports', { connectionId: 'conn' }))
    expect(offline.isError).toBe(true)
    expect(mocks.portInspect).toHaveBeenCalledTimes(1)
  })

  it('limits concurrent tool executions per connection to three', async () => {
    const port = await startServer()
    let running = 0
    let peak = 0
    const gates: Array<() => void> = []
    mocks.executeCommandDetailed.mockImplementation(async () => {
      running++
      peak = Math.max(peak, running)
      await new Promise<void>((resolve) => gates.push(resolve))
      running--
      return { stdout: 'ok', stderr: '', exitCode: 0 }
    })
    const calls = Array.from({ length: 5 }, (_, index) =>
      resultText(toolCall(port, index, 'execute_readonly_command', { connectionId: 'conn', command: 'uptime' }))
    )
    await vi.waitFor(() => expect(gates).toHaveLength(3))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(gates).toHaveLength(3)
    expect(mcpServerManager.getStatus().activeRequests).toBe(5)
    while (gates.length < 5 || gates.some(Boolean)) {
      const next = gates.find(Boolean)
      if (!next) {
        await new Promise((resolve) => setTimeout(resolve, 5))
        continue
      }
      gates[gates.indexOf(next)] = undefined as any
      next()
      if (gates.length === 5 && !gates.some(Boolean)) break
    }
    await Promise.all(calls)
    expect(peak).toBe(3)
  })
})
