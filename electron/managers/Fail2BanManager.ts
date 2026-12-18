import { sshConnectionManager } from './SSHConnectionManager'
import type {
  Fail2BanJail,
  Fail2BanOperationResult,
  Fail2BanOverview,
  Fail2BanSshdConfig,
  Fail2BanSshdState
} from '../../src/types/fail2ban'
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
} from '../utils/fail2ban-commands'

type CommandClient = Pick<typeof sshConnectionManager, 'executeCommandDetailed'>

const numberValue = (value: string | undefined) => {
  const parsed = Number.parseInt(value || '0', 10)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
}

const optionalNumber = (value: string | undefined) => {
  const parsed = Number.parseInt((value || '').trim(), 10)
  return Number.isFinite(parsed) ? parsed : undefined
}

const splitIps = (value: string | undefined) =>
  (value || '')
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean)

export class Fail2BanManager {
  private busy = new Set<string>()

  constructor(private ssh: CommandClient = sshConnectionManager) {}

  private validateConnection(connectionId: string) {
    if (typeof connectionId !== 'string' || !connectionId.trim()) {
      throw new Error('无效的 SSH 连接')
    }
  }

  async getOverview(connectionId: string): Promise<Fail2BanOverview> {
    this.validateConnection(connectionId)
    const result = await this.ssh.executeCommandDetailed(
      connectionId,
      buildFail2BanDetectCommand(),
      45000,
      4 * 1024 * 1024
    )
    if (result.exitCode !== 0 && result.exitCode !== null) {
      throw new Error([result.stderr, result.stdout].filter(Boolean).join('\n') || 'Fail2Ban 检测失败')
    }

    const start = result.stdout.indexOf(FAIL2BAN_DETECT_START)
    const end = result.stdout.indexOf(FAIL2BAN_DETECT_END, start + FAIL2BAN_DETECT_START.length)
    if (start < 0 || end < 0) throw new Error('Fail2Ban 检测输出不完整，请重新刷新')

    let environment = {
      osId: 'unknown',
      osName: 'unknown',
      versionId: '',
      packageManager: 'unknown',
      needsPrivilege: true,
      canSudo: false
    }
    let meta = {
      installed: false,
      version: '',
      serviceStatus: 'not-installed',
      serviceError: '',
      running: false,
      enabled: false
    }
    const jails: Fail2BanJail[] = []
    let clientIp: string | undefined
    const sshd: Fail2BanSshdState = {
      active: false,
      managedConfig: false,
      ignoreIps: [],
      sshPorts: ''
    }

    for (const line of result.stdout.slice(start + FAIL2BAN_DETECT_START.length, end).split(/\r?\n/)) {
      if (line.startsWith('ENV|')) {
        const [, osId, osName, versionId, packageManager, needsPrivilege, canSudo] = line.split('|')
        environment = {
          osId: osId || 'unknown',
          osName: osName || 'unknown',
          versionId: versionId || '',
          packageManager: packageManager || 'unknown',
          needsPrivilege: needsPrivilege === 'yes',
          canSudo: canSudo === 'yes'
        }
      } else if (line.startsWith('META|')) {
        const [, installed, version, serviceStatus, running, enabled, _uid, serviceError] = line.split('|')
        meta = {
          installed: installed === 'yes',
          version: version || '',
          serviceStatus: serviceStatus || 'unknown',
          serviceError: serviceError || '',
          running: running === 'yes',
          enabled: enabled === 'yes'
        }
      } else if (line.startsWith('SSHD|')) {
        const [, selfIp, managed, managedEnabled, ports] = line.split('|')
        clientIp = selfIp?.trim() || undefined
        sshd.managedConfig = managed === 'yes'
        sshd.managedEnabled = managedEnabled?.trim() || undefined
        sshd.sshPorts = (ports || '').trim()
      } else if (line.startsWith('SSHDCFG|')) {
        const [, maxRetry, findTime, banTime, ignore] = line.split('|')
        sshd.maxRetry = optionalNumber(maxRetry)
        sshd.findTime = optionalNumber(findTime)
        sshd.banTime = optionalNumber(banTime)
        sshd.ignoreIps = splitIps(ignore)
      } else if (line.startsWith('JAIL|')) {
        const [, name, currentlyFailed, totalFailed, currentlyBanned, totalBanned, ips] = line.split('|')
        if (name) {
          jails.push({
            name,
            currentlyFailed: numberValue(currentlyFailed),
            totalFailed: numberValue(totalFailed),
            currentlyBanned: numberValue(currentlyBanned),
            totalBanned: numberValue(totalBanned),
            bannedIps: splitIps(ips)
          })
        }
      }
    }

    sshd.active = jails.some((jail) => jail.name === 'sshd')

    const warnings: string[] = []
    if (!meta.installed) warnings.push('当前服务器未安装 Fail2Ban')
    else if (!meta.running) {
      warnings.push('Fail2Ban 已安装但服务未运行')
      if (meta.serviceError) warnings.push('服务启动原因：' + meta.serviceError)
    } else if (!jails.length) {
      warnings.push(
        sshd.managedConfig && /^(false|no|0)$/i.test(sshd.managedEnabled || '')
          ? 'Fail2Ban 服务已运行，但 SSH 防护处于停用状态（安装时可能没有找到可用的 SSH 日志来源），可点击“启用 SSH 防护”重新配置'
          : 'Fail2Ban 服务已运行，但当前没有启用任何 Jail'
      )
    }
    if (environment.needsPrivilege && !environment.canSudo)
      warnings.push('当前 SSH 用户没有 root 或免密 sudo 权限，无法自动安装和操作')

    return {
      installed: meta.installed,
      version: meta.version,
      serviceStatus: meta.serviceStatus,
      serviceError: meta.serviceError || undefined,
      running: meta.running,
      enabled: meta.enabled,
      environment,
      jails,
      totalCurrentlyBanned: jails.reduce((sum, jail) => sum + jail.currentlyBanned, 0),
      totalBanned: jails.reduce((sum, jail) => sum + jail.totalBanned, 0),
      totalFailed: jails.reduce((sum, jail) => sum + jail.totalFailed, 0),
      warnings,
      capturedAt: Date.now(),
      clientIp,
      sshd
    }
  }

  private async operate(
    connectionId: string,
    command: string,
    timeout: number,
    successMessage: string
  ): Promise<Fail2BanOperationResult> {
    this.validateConnection(connectionId)
    if (this.busy.has(connectionId)) throw new Error('当前服务器已有 Fail2Ban 操作正在进行，请稍后刷新')
    this.busy.add(connectionId)
    try {
      const result = await this.ssh.executeCommandDetailed(
        connectionId,
        command,
        timeout,
        8 * 1024 * 1024
      )
      const warnings: string[] = []
      const lines = [result.stdout, result.stderr]
        .filter(Boolean)
        .join('\n')
        .split(/\r?\n/)
        .filter((line) => {
          if (line.startsWith(FAIL2BAN_WARNING_PREFIX)) {
            warnings.push(line.slice(FAIL2BAN_WARNING_PREFIX.length))
            return false
          }
          return line !== FAIL2BAN_OPERATION_DONE
        })
      const output = lines.join('\n').trim()
      if (result.exitCode !== 0 || !result.stdout.includes(FAIL2BAN_OPERATION_DONE)) {
        throw new Error(output || `${successMessage}失败`)
      }
      const overview = await this.getOverview(connectionId)
      return { output: output || successMessage, warnings, overview }
    } finally {
      this.busy.delete(connectionId)
    }
  }

  install(connectionId: string) {
    return this.operate(connectionId, buildFail2BanInstallCommand(), 600000, 'Fail2Ban 安装')
  }

  /** 启用或更新 sshd Jail（写入 jail.d/99-mshell-sshd.local，校验后重新加载） */
  enableSshd(connectionId: string, config: Fail2BanSshdConfig) {
    const normalized = normalizeSshdConfig(config)
    return this.operate(
      connectionId,
      buildFail2BanEnableSshdCommand(normalized),
      300000,
      '启用 SSH 防护'
    )
  }

  disableSshd(connectionId: string) {
    return this.operate(connectionId, buildFail2BanDisableSshdCommand(), 60000, '停用 SSH 防护')
  }

  async unban(connectionId: string, jail: string, ip: string) {
    return this.operate(connectionId, buildFail2BanUnbanCommand(jail, ip), 60000, '解封 IP')
  }
}

export const fail2banManager = new Fail2BanManager()
