/**
 * MCP 敏感信息保护：远程敏感文件路径识别与输出打码。
 * 只读工具的结果会发送给云端模型，默认阻止读取密钥类文件，并对常见的密码 / 令牌字段打码。
 * 用户可在设置中关闭（agentMcp.protectSecrets）。
 */

interface SensitivePathRule {
  pattern: RegExp
  reason: string
}

const SENSITIVE_PATHS: SensitivePathRule[] = [
  { pattern: /^\/etc\/(?:g?shadow|security\/opasswd)(?:[-.]|$)/, reason: '系统密码哈希文件' },
  { pattern: /^\/etc\/sudoers(?:\.d\/|$)/, reason: 'sudo 权限配置' },
  { pattern: /^\/etc\/ssh\/ssh_host_[^/]*_key$/, reason: 'SSH 主机私钥' },
  { pattern: /(?:^|\/)\.ssh\/(?!(?:known_hosts|authorized_keys|config)$)[^/]+$/, reason: 'SSH 私钥目录' },
  { pattern: /(?:^|\/)id_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?$/, reason: 'SSH 私钥' },
  { pattern: /\.(?:pem|key|p12|pfx|jks|keystore|ppk|kdbx)$/i, reason: '证书私钥或密钥库' },
  { pattern: /(?:^|\/)\.env(?:\.[\w-]+)?$/, reason: '环境变量文件' },
  { pattern: /(?:^|\/)\.(?:pgpass|my\.cnf|netrc|git-credentials|npmrc|pypirc)$/, reason: '凭据文件' },
  { pattern: /(?:^|\/)\.(?:aws|azure|kube|docker|gnupg)\/(?:credentials|config\.json|config|[^/]*\.key)$/, reason: '云平台或容器凭据' },
  { pattern: /(?:^|\/)\.gnupg\//, reason: 'GPG 密钥目录' },
  { pattern: /^\/proc\/(?:\d+|self|thread-self)\/environ$/, reason: '进程环境变量' },
  { pattern: /^\/root\/\.(?:bash|zsh|mysql|psql|python)_history$/, reason: 'root 命令历史' },
  { pattern: /(?:^|\/)\.(?:bash|zsh|mysql|psql|rediscli)_history$/, reason: '命令历史' }
]

/** 规范化远程路径：合并多余斜杠、去掉 ./ 和 ..（不访问服务器） */
export const normalizeRemotePath = (value: string): string => {
  const absolute = value.startsWith('/')
  const parts: string[] = []
  for (const part of value.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') parts.pop()
    else parts.push(part)
  }
  return (absolute ? '/' : '') + parts.join('/')
}

/** 敏感路径的原因；不敏感时返回 undefined */
export const sensitivePathReason = (path: string): string | undefined => {
  const normalized = normalizeRemotePath(path.trim())
  return SENSITIVE_PATHS.find((rule) => rule.pattern.test(normalized))?.reason
}

export const SENSITIVE_PATH_HINT =
  '已阻止读取敏感文件。如确需读取，请在 MShell 设置 - Agent 接入中关闭“敏感信息保护”'

const MASK = '******'

const REDACTIONS: Array<{ pattern: RegExp; replace: (...groups: string[]) => string }> = [
  // PEM 私钥块
  {
    pattern: /-----BEGIN ([A-Z0-9 ]*PRIVATE KEY)-----[\s\S]*?-----END \1-----/g,
    replace: (_m, type) => `-----BEGIN ${type}-----\n${MASK}\n-----END ${type}-----`
  },
  // Authorization 头（需在通用 KEY=VALUE 规则之前）
  {
    pattern: /\b(Authorization:\s*(?:Bearer|Basic|Token)\s+)[^\s"']+/gi,
    replace: (_m, head) => `${head}${MASK}`
  },
  // KEY=VALUE / KEY: VALUE（环境变量、配置文件、docker inspect Env）
  {
    pattern:
      /((?:^|[\s"'{,[])[\w.-]*(?:PASSWORD|PASSWD|PASSPHRASE|SECRET|TOKEN|API[_-]?KEY|ACCESS[_-]?KEY|PRIVATE[_-]?KEY|CREDENTIALS?|AUTH[_-]?KEY)[\w.-]*["']?\s*[=:]\s*["']?)([^\s"',}\]]+)/gi,
    replace: (_m, prefix) => `${prefix}${MASK}`
  },
  // URL 中的密码：scheme://user:pass@host
  {
    pattern: /\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)([^\s@/]+)(@)/gi,
    replace: (_m, head, _secret, at) => `${head}${MASK}${at}`
  },
  // 命令行参数中的密码：--password=xxx、-pXXX（mysql）
  {
    pattern: /(\s--?(?:password|passwd|pass|token|secret)[= ])([^\s]+)/gi,
    replace: (_m, head) => `${head}${MASK}`
  },
  // /etc/shadow 格式的哈希
  {
    pattern: /^([\w.-]+:)(\$[0-9a-z]+\$[^:\n]+)(:)/gim,
    replace: (_m, head, _hash, tail) => `${head}${MASK}${tail}`
  }
]

/** 对输出中的密码、令牌、私钥打码，返回打码后的文本和打码次数 */
export const redactSecrets = (text: string): { text: string; redactions: number } => {
  let redactions = 0
  let result = text
  for (const rule of REDACTIONS) {
    result = result.replace(rule.pattern, (...args: any[]) => {
      const match = args[0] as string
      const groups = args.slice(1, -2) as string[]
      const replaced = rule.replace(match, ...groups)
      if (replaced !== match) redactions++
      return replaced
    })
  }
  return { text: result, redactions }
}

export const REDACTION_NOTE = (count: number) =>
  `\n[MShell 已对 ${count} 处疑似密码 / 令牌 / 私钥打码；如需原文请在 MShell 设置中关闭“敏感信息保护”]`
