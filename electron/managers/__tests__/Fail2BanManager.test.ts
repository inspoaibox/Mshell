// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
vi.mock('../SSHConnectionManager', () => ({ sshConnectionManager: {} }))
import { Fail2BanManager } from '../Fail2BanManager'
import {
  buildFail2BanDetectCommand,
  buildFail2BanDisableSshdCommand,
  buildFail2BanEnableSshdCommand,
  buildFail2BanInstallCommand,
  buildFail2BanUnbanCommand,
  FAIL2BAN_DETECT_END,
  FAIL2BAN_DETECT_START,
  FAIL2BAN_OPERATION_DONE,
  FAIL2BAN_WARNING_PREFIX,
  normalizeSshdConfig
} from '../../utils/fail2ban-commands'

const success = (stdout: string) => ({ stdout, stderr: '', exitCode: 0 })

const overviewOutput = () => `${FAIL2BAN_DETECT_START}
ENV|debian|Debian GNU/Linux 13 (trixie)|13|apt|yes|yes
META|yes|Fail2Ban v1.1.0|active|yes|yes|1000
JAIL|sshd|2|18|3|12|203.0.113.8 198.51.100.14
JAIL|nginx-http-auth|0|4|0|1|
${FAIL2BAN_DETECT_END}
`

const failedOverviewOutput = () =>
  [
    FAIL2BAN_DETECT_START,
    'ENV|debian|Debian GNU/Linux 12 (bookworm)|12|apt|no|yes',
    'META|yes|Fail2Ban v1.0.2|failed|no|yes|0|Have not found any log file for sshd jail',
    FAIL2BAN_DETECT_END
  ].join('\n') + '\n'

describe('Fail2BanManager', () => {
  it.skipIf(process.platform === 'win32' && !existsSync('C:\\Program Files\\Git\\usr\\bin\\sh.exe'))(
    'generates valid POSIX shell scripts',
    () => {
      const shell = process.platform === 'win32' ? 'C:\\Program Files\\Git\\usr\\bin\\sh.exe' : '/bin/sh'
      for (const script of [
        buildFail2BanDetectCommand(),
        buildFail2BanInstallCommand(),
        buildFail2BanUnbanCommand('sshd', '203.0.113.8'),
        buildFail2BanEnableSshdCommand(
          normalizeSshdConfig({
            maxRetry: 5,
            findTimeMinutes: 10,
            banTimeMinutes: -1,
            ignoreIps: ['203.0.113.9', '10.0.0.0/8', '2001:db8::/32'],
            sshPorts: '22,2222'
          })
        ),
        buildFail2BanDisableSshdCommand()
      ]) {
        const result = spawnSync(shell, ['-n'], { input: script, encoding: 'utf8' })
        expect(result.status, result.stderr).toBe(0)
      }
    }
  )

  it('parses server environment, service state, jails and banned IPs', async () => {
    const executeCommandDetailed = vi.fn().mockResolvedValue(success(overviewOutput()))
    const manager = new Fail2BanManager({ executeCommandDetailed })

    const overview = await manager.getOverview('connection-1')

    expect(overview).toMatchObject({
      installed: true,
      running: true,
      enabled: true,
      environment: { osId: 'debian', packageManager: 'apt', canSudo: true },
      totalCurrentlyBanned: 3,
      totalBanned: 13,
      totalFailed: 22
    })
    expect(overview.jails[0]).toMatchObject({
      name: 'sshd',
      currentlyFailed: 2,
      bannedIps: ['203.0.113.8', '198.51.100.14']
    })
  })

  it('surfaces the service failure reason instead of reporting a healthy install', async () => {
    const executeCommandDetailed = vi.fn().mockResolvedValue(success(failedOverviewOutput()))
    const manager = new Fail2BanManager({ executeCommandDetailed })

    const overview = await manager.getOverview('connection-1')

    expect(overview.running).toBe(false)
    expect(overview.serviceError).toContain('Have not found any log file')
    expect(overview.warnings.join(' ')).toContain('服务启动原因')
  })

  it('installs and refreshes the verified state', async () => {
    const executeCommandDetailed = vi
      .fn()
      .mockResolvedValueOnce(success(`${FAIL2BAN_OPERATION_DONE}\n安装完成`))
      .mockResolvedValueOnce(success(overviewOutput()))
    const manager = new Fail2BanManager({ executeCommandDetailed })

    const result = await manager.install('connection-1')

    expect(result.overview?.running).toBe(true)
    expect(executeCommandDetailed).toHaveBeenCalledTimes(2)
  })

  it('unbans only valid jail and IP values and refreshes afterward', async () => {
    const executeCommandDetailed = vi
      .fn()
      .mockResolvedValueOnce(success(`${FAIL2BAN_OPERATION_DONE}\nUnbanned`))
      .mockResolvedValueOnce(success(overviewOutput()))
    const manager = new Fail2BanManager({ executeCommandDetailed })

    await manager.unban('connection-1', 'sshd', '203.0.113.8')
    expect(executeCommandDetailed.mock.calls[0][1]).toContain('unbanip')
    await expect(manager.unban('connection-1', 'sshd;rm', '203.0.113.8')).rejects.toThrow('jail')
    await expect(manager.unban('connection-1', 'sshd', 'not-an-ip')).rejects.toThrow('IP')
  })

  it('parses the current client IP, SSH ports and sshd jail settings', async () => {
    const output = overviewOutput().replace(
      FAIL2BAN_DETECT_END,
      [
        'SSHD|203.0.113.9|yes|true|22,2222',
        'SSHDCFG|5|600|-1|127.0.0.1/8,::1,203.0.113.9',
        FAIL2BAN_DETECT_END
      ].join('\n')
    )
    const manager = new Fail2BanManager({
      executeCommandDetailed: vi.fn().mockResolvedValue(success(output))
    })

    const overview = await manager.getOverview('connection-1')

    expect(overview.clientIp).toBe('203.0.113.9')
    expect(overview.sshd).toEqual({
      active: true,
      managedConfig: true,
      managedEnabled: 'true',
      sshPorts: '22,2222',
      maxRetry: 5,
      findTime: 600,
      banTime: -1,
      ignoreIps: ['127.0.0.1/8', '::1', '203.0.113.9']
    })
  })

  it('explains a jail that was disabled during installation', async () => {
    const output = [
      FAIL2BAN_DETECT_START,
      'ENV|debian|Debian GNU/Linux 13 (trixie)|13|apt|no|yes',
      'META|yes|Fail2Ban v1.1.0|active|yes|yes|0|',
      'SSHD|203.0.113.9|yes|false|22',
      FAIL2BAN_DETECT_END
    ].join('\n')
    const manager = new Fail2BanManager({
      executeCommandDetailed: vi.fn().mockResolvedValue(success(output))
    })
    const overview = await manager.getOverview('connection-1')
    expect(overview.sshd.active).toBe(false)
    expect(overview.warnings.join(' ')).toContain('SSH 防护处于停用状态')
  })

  it('validates sshd settings and returns warnings from the enable script', async () => {
    expect(() =>
      normalizeSshdConfig({ maxRetry: 0, findTimeMinutes: 10, banTimeMinutes: 60, ignoreIps: [] })
    ).toThrow('失败次数')
    expect(() =>
      normalizeSshdConfig({ maxRetry: 5, findTimeMinutes: 10, banTimeMinutes: 60, ignoreIps: ['1.2.3.4; rm -rf /'] })
    ).toThrow('无效的 IP')
    expect(() =>
      normalizeSshdConfig({ maxRetry: 5, findTimeMinutes: 10, banTimeMinutes: 60, ignoreIps: [], sshPorts: '22;id' })
    ).toThrow('端口')
    expect(
      normalizeSshdConfig({ maxRetry: 5, findTimeMinutes: 10, banTimeMinutes: 60, ignoreIps: ['203.0.113.9'] })
    ).toEqual({
      maxRetry: 5,
      findTime: 600,
      banTime: 3600,
      ignoreIps: ['127.0.0.1/8', '::1', '203.0.113.9'],
      sshPorts: ''
    })

    const executeCommandDetailed = vi
      .fn()
      .mockResolvedValueOnce(
        success(
          `SSH 防护已启用：端口 22\n${FAIL2BAN_WARNING_PREFIX}规则识别不到 sshd-session\n${FAIL2BAN_OPERATION_DONE}\n`
        )
      )
      .mockResolvedValueOnce(success(overviewOutput()))
    const manager = new Fail2BanManager({ executeCommandDetailed })
    const result = await manager.enableSshd('connection-1', {
      maxRetry: 3,
      findTimeMinutes: 15,
      banTimeMinutes: 1440,
      ignoreIps: ['203.0.113.9'],
      sshPorts: '2222'
    })

    const script = executeCommandDetailed.mock.calls[0][1] as string
    expect(script).toContain('MAXRETRY=3')
    expect(script).toContain('FINDTIME=900')
    expect(script).toContain('BANTIME=86400')
    expect(script).toContain('IGNOREIP=')
    expect(script).toContain('127.0.0.1/8 ::1 203.0.113.9')
    expect(script).toContain('99-mshell-sshd.local')
    expect(result.warnings).toEqual(['规则识别不到 sshd-session'])
    expect(result.output).toBe('SSH 防护已启用：端口 22')
  })

  it('serializes install and unban operations per connection', async () => {
    let resolve!: (value: any) => void
    const executeCommandDetailed = vi.fn().mockImplementationOnce(
      () => new Promise((done) => (resolve = done))
    )
    const manager = new Fail2BanManager({ executeCommandDetailed })
    const first = manager.install('connection-1')

    await expect(manager.unban('connection-1', 'sshd', '203.0.113.8')).rejects.toThrow('正在进行')
    executeCommandDetailed.mockResolvedValueOnce(success('broken detection'))
    resolve(success(`${FAIL2BAN_OPERATION_DONE}\n安装完成`))
    await expect(first).rejects.toThrow('检测输出不完整')
  })
})
