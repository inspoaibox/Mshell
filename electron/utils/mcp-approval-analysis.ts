/**
 * MCP 写操作确认弹窗的内容分析：可疑字符提示（warnings）与危险操作识别（dangers）。
 * 只做提示，不拦截；最终是否执行由用户在 MShell 中决定。
 */

import { normalizeRemotePath } from './mcp-sensitive'

const LONG_CONTENT_CHARS = 2000

// 零宽字符与不可见格式字符
const INVISIBLE_CHARS = /[\u200B-\u200F\u2060\uFEFF]/g
// 双向文本控制符（Trojan Source）
const BIDI_CHARS = /[\u202A-\u202E\u2066-\u2069]/g
// ANSI / VT 转义序列（CSI、OSC 及单字符转义）
// eslint-disable-next-line no-control-regex
const ANSI_ESCAPES = /\u001B(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001B]*(?:\u0007|\u001B\\)?|[@-Z\\-_])/g
// 其它 C0 控制字符（不含 \t \n）、DEL；\r 单独计
// eslint-disable-next-line no-control-regex
const OTHER_CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001A\u001C-\u001F\u007F]/g

const count = (value: string, pattern: RegExp) => value.match(pattern)?.length ?? 0

/** 内容中的可疑点（中文说明） */
export function analyzeApprovalWarnings(content: string): string[] {
  const warnings: string[] = []
  const lines = content.split('\n').length
  if (lines > 1) warnings.push(`内容包含 ${lines} 行，请逐行核对`)
  if (content.length > LONG_CONTENT_CHARS) {
    warnings.push(`内容较长（${content.length} 个字符），请完整查看后再批准`)
  }
  const invisible = count(content, INVISIBLE_CHARS)
  if (invisible) warnings.push(`包含 ${invisible} 个零宽 / 不可见字符，显示内容可能与实际执行内容不同`)
  const bidi = count(content, BIDI_CHARS)
  if (bidi) warnings.push(`包含 ${bidi} 个双向文本控制符，显示顺序可能与实际顺序不同`)
  const ansi = count(content, ANSI_ESCAPES)
  if (ansi) warnings.push(`包含 ${ansi} 处 ANSI 转义序列，可能隐藏或改写显示内容`)
  const withoutAnsi = content.replace(ANSI_ESCAPES, '')
  const carriageReturns = count(withoutAnsi, /\r(?!\n)/g)
  if (carriageReturns) warnings.push(`包含 ${carriageReturns} 个回车符（\\r），可能覆盖同一行已显示的内容`)
  const control = count(withoutAnsi.replace(/\u001B/g, '\u0001'), OTHER_CONTROL_CHARS)
  if (control) warnings.push(`包含 ${control} 个控制字符`)
  return warnings
}

interface DangerRule {
  pattern: { test(text: string): boolean }
  description: string
}

const SYSTEM_DIRS = new Set([
  'bin', 'boot', 'dev', 'etc', 'home', 'lib', 'lib32', 'lib64', 'opt', 'proc', 'root', 'sbin', 'srv', 'sys', 'usr', 'var'
])

/** 参数是否指向根目录、一级系统目录、家目录或通配符 */
const isRootishTarget = (arg: string): boolean => {
  const value = arg.replace(/^['"]|['"]$/g, '')
  if (value === '*' || value === '.*' || value === '~' || value === '~/' || value === '~/*') return true
  if (/^\$\{?HOME\}?\/?\*?$/.test(value)) return true
  if (/[*?]/.test(value)) return true
  if (!value.startsWith('/')) return false
  const normalized = normalizeRemotePath(value.replace(/\/\*$/, '/'))
  if (normalized === '/') return true
  const parts = normalized.split('/').filter(Boolean)
  return parts.length === 1 && SYSTEM_DIRS.has(parts[0])
}

const isRecursiveRm = (segment: string): boolean => {
  const words = segment.trim().split(/\s+/).filter(Boolean)
  while (words.length && /^(?:sudo|doas|nohup|time|command|exec|-\S+)$/.test(words[0])) words.shift()
  if (!words.length || !/^(?:\/\S*\/)?rm$/.test(words[0])) return false
  const args = words.slice(1)
  let recursive = false
  let endOfOptions = false
  const targets: string[] = []
  for (const arg of args) {
    if (!endOfOptions && arg === '--') endOfOptions = true
    else if (!endOfOptions && /^--recursive$/.test(arg)) recursive = true
    else if (!endOfOptions && /^-[a-zA-Z]+$/.test(arg)) recursive ||= /[rR]/.test(arg)
    else if (!endOfOptions && arg.startsWith('--')) continue
    else targets.push(arg)
  }
  return recursive && targets.some(isRootishTarget)
}

const COMMAND_DANGERS: DangerRule[] = [
  {
    pattern: { test: (text: string) => text.split(/[;&|\n]+|\$\(|`/).some(isRecursiveRm) },
    description: '递归删除根目录、系统目录、家目录或通配符路径（rm -r）'
  },
  { pattern: /\bdd\b[^\n;|&]*\bof=/, description: '使用 dd 直接写入设备或文件（dd of=）' },
  { pattern: /\bmkfs(?:\.\w+)?\b|\bmke2fs\b|\bmkswap\b/, description: '格式化文件系统（mkfs）' },
  { pattern: /\b(?:fdisk|sfdisk|gdisk|parted|wipefs)\b/, description: '修改磁盘分区表（fdisk / parted / wipefs）' },
  {
    pattern: /\bchmod\s+(?:-\S*\s+)*-[a-zA-Z]*R[a-zA-Z]*\s+(?:\S+\s+)*?0?777\s+\/(?:\s|$)|\bchmod\s+(?:-\S*\s+)*0?777\s+-R\s+\/(?:\s|$)/,
    description: '递归将根目录权限改为 777（chmod -R 777 /）'
  },
  {
    pattern: /\bchown\s+(?:-\S*\s+)*-[a-zA-Z]*R[a-zA-Z]*\s+(?:\S+\s+)*?\/(?:\s|$|;|&)/,
    description: '递归修改根目录属主（chown -R /）'
  },
  {
    pattern: /(?:^|[^<>&\d])>{1,2}\s*\/(?:etc|boot|usr|bin|sbin|lib)\//,
    description: '重定向写入系统目录文件（> /etc/...）'
  },
  {
    pattern: /\b(?:shutdown|reboot|poweroff|halt)\b|\binit\s+[06]\b|\bsystemctl\s+(?:reboot|poweroff|halt|kexec)\b/,
    description: '关机或重启服务器'
  },
  {
    pattern: /\bsystemctl\s+(?:\S+\s+)*?(?:stop|disable|mask|kill)\s+(?:\S+\s+)*?(?:sshd?|openssh-server)(?:\.service)?\b|\bservice\s+sshd?\s+stop\b/,
    description: '停止或禁用 SSH 服务，可能导致无法再次连接'
  },
  {
    pattern: /\b(?:iptables|ip6tables)\s+(?:-\S+\s+)*?(?:-F|--flush|-X)\b|\bnft\s+flush\b|\bufw\s+(?:--force\s+)?reset\b/,
    description: '清空防火墙规则（iptables -F / nft flush）'
  },
  { pattern: /(?:^|[;&|(]\s*|\bsudo\s+)(?:userdel|deluser)\b/m, description: '删除系统用户（userdel）' },
  { pattern: /(?:^|[;&|(]\s*|\bsudo\s+)(?:passwd|chpasswd)\b/m, description: '修改用户密码（passwd）' },
  {
    pattern: /\b(?:curl|wget)\b[^\n;&]*\|\s*(?:sudo\s+)?(?:ba|z|da|k)?sh\b/,
    description: '下载脚本并直接交给 Shell 执行（curl | sh）'
  },
  { pattern: /:\s*\(\s*\)\s*\{[^}]*:\s*\|\s*:/, description: 'Fork 炸弹（:(){ :|:& };:）' }
]

const FILE_DANGERS: DangerRule[] = [
  { pattern: /^\/etc\//, description: '写入 /etc 下的系统配置文件' },
  { pattern: /^\/boot\//, description: '写入 /boot 启动目录' },
  { pattern: /^\/usr\//, description: '写入 /usr 系统程序目录' },
  { pattern: /(?:^|\/)\.ssh\/authorized_keys2?$/, description: '修改 SSH 授权公钥（authorized_keys）' },
  { pattern: /(?:^|\/)sshd_config(?:\.d\/[^/]+)?$/, description: '修改 SSH 服务配置（sshd_config）' }
]

/** 命中的危险操作说明（中文），未命中时返回空数组 */
export function detectApprovalDangers(
  tool: 'execute_command' | 'write_remote_file',
  content: string,
  filePath?: string
): string[] {
  const dangers = new Set<string>()
  if (tool === 'execute_command') {
    // 去掉不可见字符与 ANSI 序列后再匹配，防止被插入字符绕过
    const text = content.replace(INVISIBLE_CHARS, '').replace(BIDI_CHARS, '').replace(ANSI_ESCAPES, '')
    for (const rule of COMMAND_DANGERS) {
      if (rule.pattern.test(text)) dangers.add(rule.description)
    }
  } else if (filePath) {
    const normalized = normalizeRemotePath(filePath.trim())
    for (const rule of FILE_DANGERS) {
      if (rule.pattern.test(normalized)) dangers.add(rule.description)
    }
  }
  return [...dangers]
}
