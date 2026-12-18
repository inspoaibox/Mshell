const shellQuote = (value: string) => "'" + String(value).replace(/'/g, "'\\''") + "'"

export const FAIL2BAN_DETECT_START = '__MSHELL_FAIL2BAN_V1__'
export const FAIL2BAN_DETECT_END = '__MSHELL_FAIL2BAN_END__'
export const FAIL2BAN_OPERATION_DONE = '__MSHELL_FAIL2BAN_OPERATION_DONE__'

export const MANAGED_SSHD_CONFIG = '/etc/fail2ban/jail.d/99-mshell-sshd.local'

// 当前连接来源、sshd 实际端口、MShell 配置文件状态以及运行中 sshd Jail 的参数
const SSHD_DETECT = String.raw`
self_ip=$(printf '%s' "${'$'}{SSH_CONNECTION:-}" | awk '{print $1}')
self_port=$(printf '%s' "${'$'}{SSH_CONNECTION:-}" | awk '{print $4}')
priv=''
if [ "$uid" != 0 ] && command -v sudo >/dev/null 2>&1 && sudo -n true >/dev/null 2>&1; then priv='sudo -n'; fi
sshd_bin=$(command -v sshd 2>/dev/null || printf '/usr/sbin/sshd')
ssh_ports=''
if [ -x "$sshd_bin" ]; then
  ssh_ports=$($priv "$sshd_bin" -T 2>/dev/null | awk '$1 == "port" {print $2}' | sort -un | tr '\n' ',' | sed 's/,$//')
fi
[ -n "$ssh_ports" ] || ssh_ports="$self_port"
cfg_file='/etc/fail2ban/jail.d/99-mshell-sshd.local'
cfg_exists='no'; cfg_enabled=''
if [ -f "$cfg_file" ]; then
  cfg_exists='yes'
  cfg_enabled=$( (cat "$cfg_file" 2>/dev/null || $priv cat "$cfg_file" 2>/dev/null) | sed -n 's/^[[:space:]]*enabled[[:space:]]*=[[:space:]]*//p' | tail -n 1)
fi
printf 'SSHD|%s|%s|%s|%s\n' "$(clean_field "$self_ip")" "$cfg_exists" "$(clean_field "$cfg_enabled")" "$(clean_field "$ssh_ports")"
if [ "$installed" = yes ] && $client status sshd >/dev/null 2>&1; then
  maxretry=$($client get sshd maxretry 2>/dev/null | head -n 1)
  findtime=$($client get sshd findtime 2>/dev/null | head -n 1)
  bantime=$($client get sshd bantime 2>/dev/null | head -n 1)
  ignore=$($client get sshd ignoreip 2>/dev/null | sed -n 's/^[[:space:]]*[|\`]-[[:space:]]*//p' | tr '\n' ',' | sed 's/,$//')
  printf 'SSHDCFG|%s|%s|%s|%s\n' "$(clean_field "$maxretry")" "$(clean_field "$findtime")" "$(clean_field "$bantime")" "$(clean_field "$ignore")"
fi
`

export const buildFail2BanDetectCommand = () => `
set +e
export LC_ALL=C
printf '%s\\n' ${shellQuote(FAIL2BAN_DETECT_START)}

os_id='unknown'; os_name='unknown'; version_id=''
if [ -r /etc/os-release ]; then
  . /etc/os-release
  os_id="\${ID:-unknown}"
  os_name="\${PRETTY_NAME:-\${NAME:-\$os_id}}"
  version_id="\${VERSION_ID:-}"
fi
package_manager='unknown'
if command -v apt-get >/dev/null 2>&1; then package_manager='apt'
elif command -v dnf >/dev/null 2>&1; then package_manager='dnf'
elif command -v yum >/dev/null 2>&1; then package_manager='yum'
elif command -v zypper >/dev/null 2>&1; then package_manager='zypper'
elif command -v pacman >/dev/null 2>&1; then package_manager='pacman'
elif command -v apk >/dev/null 2>&1; then package_manager='apk'
fi

uid=\$(id -u 2>/dev/null || printf '1')
needs_privilege='yes'; [ "\$uid" = 0 ] && needs_privilege='no'
can_sudo='no'
if [ "\$uid" = 0 ] || (command -v sudo >/dev/null 2>&1 && sudo -n true >/dev/null 2>&1); then can_sudo='yes'; fi
clean_field() { printf '%s' "\$1" | tr '\\r\\n|' '   '; }
printf 'ENV|%s|%s|%s|%s|%s|%s\\n' \\
  "\$(clean_field "\$os_id")" "\$(clean_field "\$os_name")" "\$(clean_field "\$version_id")" \\
  "\$(clean_field "\$package_manager")" "\$needs_privilege" "\$can_sudo"

installed='no'; version=''; status='not-installed'; running='no'; enabled='no'
service_error=''
if command -v fail2ban-client >/dev/null 2>&1; then
  installed='yes'
  version=\$(fail2ban-client --version 2>/dev/null | head -n 1 || true)
  if command -v systemctl >/dev/null 2>&1; then
    status=\$(systemctl is-active fail2ban 2>/dev/null || true)
    [ -z "\$status" ] && status='unknown'
    systemctl is-active --quiet fail2ban 2>/dev/null && running='yes'
    systemctl is-enabled --quiet fail2ban 2>/dev/null && enabled='yes'
    if [ "\$status" = failed ] && command -v journalctl >/dev/null 2>&1; then
      service_error=\$(journalctl -u fail2ban -n 8 --no-pager 2>/dev/null | tail -n 8 | tr '\\r\\n|' '   ' || true)
    fi
  elif command -v service >/dev/null 2>&1; then
    service fail2ban status >/dev/null 2>&1 && status='active' || status='inactive'
    [ "\$status" = active ] && running='yes'
  else
    status='unknown'
  fi
fi
printf 'META|%s|%s|%s|%s|%s|%s|%s\\n' \"\$installed\" \"\$version\" \"\$status\" \"\$running\" \"\$enabled\" \"\$uid\" \"\$(clean_field \"\$service_error\")\"

if [ "\$installed" = yes ]; then
  client='fail2ban-client'
  if [ "\$uid" != 0 ] && command -v sudo >/dev/null 2>&1 && sudo -n true >/dev/null 2>&1; then
    client='sudo -n fail2ban-client'
  fi
  jail_output=\$(\$client status 2>/dev/null || true)
  jail_list=\$(printf '%s\\n' "\$jail_output" | sed -n 's/^[[:space:]]*Jail list:[[:space:]]*//p' | tr ',' '\\n' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//' | sed '/^$/d')
  while IFS= read -r jail; do
    [ -n "\$jail" ] || continue
    detail=\$(\$client status "\$jail" 2>/dev/null || true)
    failed=\$(printf '%s\\n' "\$detail" | sed -n 's/^[[:space:]]*Currently failed:[[:space:]]*//p' | head -n 1)
    total_failed=\$(printf '%s\\n' "\$detail" | sed -n 's/^[[:space:]]*Total failed:[[:space:]]*//p' | head -n 1)
    banned=\$(printf '%s\\n' "\$detail" | sed -n 's/^[[:space:]]*Currently banned:[[:space:]]*//p' | head -n 1)
    total_banned=\$(printf '%s\\n' "\$detail" | sed -n 's/^[[:space:]]*Total banned:[[:space:]]*//p' | head -n 1)
    ips=\$(printf '%s\\n' "\$detail" | sed -n 's/^[[:space:]]*Banned IP list:[[:space:]]*//p' | head -n 1)
    printf 'JAIL|%s|%s|%s|%s|%s|%s\\n' "\$jail" "\${failed:-0}" "\${total_failed:-0}" "\${banned:-0}" "\${total_banned:-0}" "\$ips"
  done <<EOF
\$jail_list
EOF
fi
${SSHD_DETECT}
printf '%s\\n' ${shellQuote(FAIL2BAN_DETECT_END)}
`

const privilegedScript = (body: string) => `
set -eu
export LC_ALL=C
if [ "\$(id -u)" = 0 ]; then
  sh -c ${shellQuote(body)}
elif command -v sudo >/dev/null 2>&1 && sudo -n true >/dev/null 2>&1; then
  sudo -n sh -c ${shellQuote(body)}
else
  echo '需要 root 或免密 sudo 权限' >&2
  exit 126
fi
`

export const buildFail2BanInstallCommand = () => privilegedScript(`
set -e
if command -v fail2ban-client >/dev/null 2>&1; then
  echo 'Fail2Ban 已安装，跳过安装'
else
  if command -v apt-get >/dev/null 2>&1; then
    apt-get update
    DEBIAN_FRONTEND=noninteractive apt-get install -y fail2ban
  elif command -v dnf >/dev/null 2>&1; then
    dnf install -y fail2ban
  elif command -v yum >/dev/null 2>&1; then
    yum install -y fail2ban
  elif command -v zypper >/dev/null 2>&1; then
    zypper --non-interactive install fail2ban
  elif command -v pacman >/dev/null 2>&1; then
    pacman -S --needed --noconfirm fail2ban
  elif command -v apk >/dev/null 2>&1; then
    apk add fail2ban
  else
    echo '未识别可用的软件包管理器' >&2
    exit 2
  fi
fi

# Debian 系列经常只把 SSH 认证日志写入 journald，默认 sshd Jail 却引用
# /var/log/auth.log，导致 fail2ban-server 启动后立即退出。使用 99-* 覆盖文件
# 保留发行版配置，同时根据当前系统选择 systemd 或文件日志后端。
config_dir='/etc/fail2ban/jail.d'
config_file="\$config_dir/99-mshell-sshd.local"
mkdir -p "\$config_dir"

write_systemd_config() {
  cat > "\$config_file" <<EOF
[sshd]
enabled = true
backend = systemd
journalmatch = \$journal_match
EOF
}

write_file_config() {
  cat > "\$config_file" <<EOF
[sshd]
enabled = true
backend = auto
logpath = \$log_file
EOF
}

write_disabled_config() {
  cat > "\$config_file" <<'EOF'
[sshd]
enabled = false
EOF
}

repair_mode='disabled'
log_file=''
journal_match=''
if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ] && command -v journalctl >/dev/null 2>&1; then
  ssh_unit=''
  for unit in ssh.service sshd.service; do
    if systemctl cat "\$unit" >/dev/null 2>&1; then
      ssh_unit="\$unit"
      break
    fi
  done
  if [ -n "\$ssh_unit" ]; then
    journal_match="_SYSTEMD_UNIT=\$ssh_unit"
  else
    journal_match='_COMM=sshd'
  fi
  write_systemd_config
  repair_mode='systemd'
else
  for candidate in /var/log/auth.log /var/log/secure /var/log/messages; do
    if [ -f "\$candidate" ]; then
      log_file="\$candidate"
      break
    fi
  done
  if [ -n "\$log_file" ]; then
    write_file_config
    repair_mode='file'
  else
    write_disabled_config
  fi
fi

# 先校验配置；某些精简系统没有 python-systemd 时回退到可用的文件日志，
# 仍然没有日志时禁用 sshd Jail，确保服务本身可以稳定启动并给出明确提示。
if ! validation_output=\$(fail2ban-client -t 2>&1); then
  if [ "\$repair_mode" = systemd ]; then
    for candidate in /var/log/auth.log /var/log/secure /var/log/messages; do
      if [ -f "\$candidate" ]; then
        log_file="\$candidate"
        write_file_config
        repair_mode='file'
        break
      fi
    done
    if [ "\$repair_mode" = systemd ]; then
      write_disabled_config
      repair_mode='disabled'
    fi
  fi
  if [ "\$repair_mode" = file ] && ! validation_output=\$(fail2ban-client -t 2>&1); then
    write_disabled_config
    repair_mode='disabled'
  fi
  if [ "\$repair_mode" = disabled ] && ! validation_output=\$(fail2ban-client -t 2>&1); then
    printf '%s\\n' "\$validation_output" >&2
    exit 1
  fi
fi

if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  systemctl enable fail2ban
  systemctl restart fail2ban
  if ! systemctl is-active --quiet fail2ban; then
    systemctl status fail2ban --no-pager >&2 || true
    journalctl -u fail2ban -n 40 --no-pager >&2 || true
    exit 1
  fi
elif command -v service >/dev/null 2>&1; then
  service fail2ban restart || service fail2ban start
else
  fail2ban-client ping >/dev/null
fi
printf 'Fail2Ban 修复模式: %s\\n' "\$repair_mode"
printf '%s\\n' ${shellQuote(FAIL2BAN_OPERATION_DONE)}
`)

export const buildFail2BanUnbanCommand = (jail: string, ip: string) => {
  if (!/^[a-zA-Z0-9_.:@+/_-]+$/.test(jail)) throw new Error('Fail2Ban jail 名称无效')
  if (!/^[0-9a-fA-F:.]+(?:\/[0-9]{1,3})?$/.test(ip)) throw new Error('IP 地址无效')
  return privilegedScript(`
command -v fail2ban-client >/dev/null 2>&1 || { echo 'Fail2Ban 未安装' >&2; exit 2; }
fail2ban-client set ${shellQuote(jail)} unbanip ${shellQuote(ip)}
printf '%s\\n' ${shellQuote(FAIL2BAN_OPERATION_DONE)}
`)
}

const IP_RULE = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}(?:\/(?:3[0-2]|[12]?\d))?|[0-9a-fA-F:]*:[0-9a-fA-F:.]*(?:\/(?:12[0-8]|1[01]\d|[1-9]?\d))?)$/

export const isValidIgnoreIp = (value: string) => IP_RULE.test(value.trim())

const DEFAULT_IGNORE_IPS = ['127.0.0.1/8', '::1']

export interface NormalizedSshdConfig {
  maxRetry: number
  findTime: number
  banTime: number
  ignoreIps: string[]
  sshPorts: string
}

/** 校验并换算为 Fail2Ban 使用的秒数；白名单始终包含本机回环地址 */
export const normalizeSshdConfig = (config: {
  maxRetry: number
  findTimeMinutes: number
  banTimeMinutes: number
  ignoreIps: string[]
  sshPorts?: string
}): NormalizedSshdConfig => {
  if (!config || typeof config !== 'object') throw new Error('参数无效')
  const { maxRetry, findTimeMinutes, banTimeMinutes } = config
  if (!Number.isInteger(maxRetry) || maxRetry < 1 || maxRetry > 100) {
    throw new Error('失败次数需为 1-100 的整数')
  }
  if (!Number.isInteger(findTimeMinutes) || findTimeMinutes < 1 || findTimeMinutes > 10080) {
    throw new Error('统计时间需为 1-10080 分钟')
  }
  if (
    !Number.isInteger(banTimeMinutes) ||
    (banTimeMinutes !== -1 && (banTimeMinutes < 1 || banTimeMinutes > 525600))
  ) {
    throw new Error('封禁时长需为 1-525600 分钟，或 -1 表示永久')
  }
  const ips = Array.isArray(config.ignoreIps) ? config.ignoreIps.map((ip) => String(ip).trim()) : []
  const invalid = ips.filter((ip) => ip && !isValidIgnoreIp(ip))
  if (invalid.length) throw new Error('白名单中有无效的 IP：' + invalid.join(', '))
  const ignoreIps = [...new Set([...DEFAULT_IGNORE_IPS, ...ips.filter(Boolean)])]
  if (ignoreIps.length > 64) throw new Error('白名单最多 64 条')
  const sshPorts = String(config.sshPorts || '').trim()
  if (sshPorts && !/^\d{1,5}(?:,\d{1,5})*$/.test(sshPorts)) throw new Error('SSH 端口无效')
  return {
    maxRetry,
    findTime: findTimeMinutes * 60,
    banTime: banTimeMinutes === -1 ? -1 : banTimeMinutes * 60,
    ignoreIps,
    sshPorts
  }
}

export const FAIL2BAN_WARNING_PREFIX = 'MSHELL_F2B_WARN|'

// 写入 99-mshell-sshd.local；失败时恢复原文件并重新加载，不留下半成品配置
const SSHD_ENABLE_BODY = String.raw`
command -v fail2ban-client >/dev/null 2>&1 || { echo 'Fail2Ban 未安装' >&2; exit 2; }
config_dir='/etc/fail2ban/jail.d'
config_file="$config_dir/99-mshell-sshd.local"
mkdir -p "$config_dir"
backup=''
if [ -f "$config_file" ]; then
  backup="$config_file.mshell-bak"
  cp -p "$config_file" "$backup"
fi
restore() {
  if [ -n "$backup" ]; then mv -f "$backup" "$config_file"; else rm -f "$config_file"; fi
  fail2ban-client reload >/dev/null 2>&1 || true
}
warn() { printf '%s%s\n' "$WARN_PREFIX" "$1"; }

# SSH 端口以 sshd 实际配置为准，避免改过端口后封禁只作用于 22
ports=''
sshd_bin=$(command -v sshd 2>/dev/null || printf '/usr/sbin/sshd')
if [ -x "$sshd_bin" ]; then
  ports=$("$sshd_bin" -T 2>/dev/null | awk '$1 == "port" {print $2}' | sort -un | tr '\n' ',' | sed 's/,$//')
fi
[ -n "$ports" ] || ports="$FALLBACK_PORTS"
[ -n "$ports" ] || ports='ssh'

# 优先使用 journald（Debian 12+/较新系统通常没有 /var/log/auth.log）
python_ok() {
  server=$(command -v fail2ban-server 2>/dev/null || true)
  py=''
  if [ -n "$server" ]; then
    shebang=$(head -n 1 "$server" | sed 's/^#![[:space:]]*//')
    case "$shebang" in
      */env\ *) py=${'$'}{shebang#* } ;;
      *) py=${'$'}{shebang%% *} ;;
    esac
  fi
  for candidate in "$py" python3 python; do
    [ -n "$candidate" ] || continue
    command -v "$candidate" >/dev/null 2>&1 || [ -x "$candidate" ] || continue
    "$candidate" -c 'import systemd.journal' >/dev/null 2>&1 && return 0
  done
  return 1
}
install_python_systemd() {
  if command -v apt-get >/dev/null 2>&1; then
    DEBIAN_FRONTEND=noninteractive apt-get install -y python3-systemd >/dev/null 2>&1 ||
      { apt-get update >/dev/null 2>&1 && DEBIAN_FRONTEND=noninteractive apt-get install -y python3-systemd >/dev/null 2>&1; }
  elif command -v dnf >/dev/null 2>&1; then dnf install -y python3-systemd >/dev/null 2>&1
  elif command -v yum >/dev/null 2>&1; then yum install -y python3-systemd >/dev/null 2>&1
  elif command -v zypper >/dev/null 2>&1; then zypper --non-interactive install python3-systemd >/dev/null 2>&1
  elif command -v pacman >/dev/null 2>&1; then pacman -S --needed --noconfirm python-systemd >/dev/null 2>&1
  else return 1
  fi
}

backend=''
journal_match=''
log_file=''
if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ] && command -v journalctl >/dev/null 2>&1; then
  if ! python_ok; then
    echo '正在安装 python3-systemd（读取 journald 日志所需）'
    install_python_systemd || true
  fi
  if python_ok; then
    backend='systemd'
    ssh_unit=''
    for unit in ssh.service sshd.service; do
      if systemctl cat "$unit" >/dev/null 2>&1; then ssh_unit="$unit"; break; fi
    done
    if [ -n "$ssh_unit" ]; then journal_match="_SYSTEMD_UNIT=$ssh_unit"; else journal_match='_COMM=sshd'; fi
  fi
fi
if [ -z "$backend" ]; then
  for candidate in /var/log/auth.log /var/log/secure; do
    if [ -s "$candidate" ]; then log_file="$candidate"; break; fi
  done
  [ -n "$log_file" ] && backend='file'
fi
if [ -z "$backend" ]; then
  echo '没有可用的 SSH 日志来源：journald 需要 python3-systemd，且未找到 /var/log/auth.log 或 /var/log/secure' >&2
  restore
  exit 3
fi

{
  echo '# 由 MShell 生成：SSH 暴力破解防护'
  echo '[sshd]'
  echo 'enabled = true'
  echo "port = $ports"
  echo "maxretry = $MAXRETRY"
  echo "findtime = $FINDTIME"
  echo "bantime = $BANTIME"
  echo "ignoreip = $IGNOREIP"
  if [ "$backend" = systemd ]; then
    echo 'backend = systemd'
    echo "journalmatch = $journal_match"
  else
    echo 'backend = auto'
    echo "logpath = $log_file"
  fi
} > "$config_file"
chmod 644 "$config_file"

if ! check_output=$(fail2ban-client -t 2>&1); then
  printf '配置校验失败，已恢复原配置：\n%s\n' "$check_output" >&2
  restore
  exit 1
fi

if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  systemctl enable fail2ban >/dev/null 2>&1 || true
fi
if fail2ban-client ping >/dev/null 2>&1; then
  if ! reload_output=$(fail2ban-client reload 2>&1); then
    printf 'Fail2Ban 重新加载失败，已恢复原配置：\n%s\n' "$reload_output" >&2
    restore
    exit 1
  fi
elif command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  systemctl restart fail2ban || { restore; exit 1; }
else
  service fail2ban restart 2>/dev/null || service fail2ban start || { restore; exit 1; }
fi

i=0
until fail2ban-client status sshd >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -ge 10 ]; then
    echo 'sshd Jail 未能启动，已恢复原配置' >&2
    journalctl -u fail2ban -n 20 --no-pager >&2 2>/dev/null || true
    restore
    exit 1
  fi
  sleep 1
done
rm -f "$backup"

# OpenSSH 9.8+ 把认证日志记在 sshd-session 进程下，旧版过滤规则可能识别不到
if [ -x /usr/lib/openssh/sshd-session ] || [ -x /usr/libexec/openssh/sshd-session ] || [ -x /usr/libexec/sshd-session ]; then
  if command -v fail2ban-regex >/dev/null 2>&1; then
    sample="$(date '+%b %d %H:%M:%S') $(hostname) sshd-session[1234]: Invalid user mshelltest from 192.0.2.1 port 22"
    if ! fail2ban-regex "$sample" sshd 2>/dev/null | grep -Eq '^Lines:.* 1 matched'; then
      warn '当前 Fail2Ban 的 sshd 规则识别不到 OpenSSH 9.8+ 的 sshd-session 日志，SSH 防护可能不会触发；请升级 fail2ban 软件包'
    fi
  fi
fi

if [ "$backend" = systemd ]; then source_label="journald（$journal_match）"; else source_label="$log_file"; fi
echo "SSH 防护已启用：端口 $ports，日志来源 $source_label"
`

const SSHD_DISABLE_BODY = String.raw`
command -v fail2ban-client >/dev/null 2>&1 || { echo 'Fail2Ban 未安装' >&2; exit 2; }
config_dir='/etc/fail2ban/jail.d'
config_file="$config_dir/99-mshell-sshd.local"
mkdir -p "$config_dir"
backup=''
if [ -f "$config_file" ]; then
  backup="$config_file.mshell-bak"
  cp -p "$config_file" "$backup"
fi
printf '# 由 MShell 生成：已停用 SSH 防护\n[sshd]\nenabled = false\n' > "$config_file"
chmod 644 "$config_file"
if ! check_output=$(fail2ban-client -t 2>&1); then
  printf '配置校验失败，已恢复原配置：\n%s\n' "$check_output" >&2
  if [ -n "$backup" ]; then mv -f "$backup" "$config_file"; else rm -f "$config_file"; fi
  exit 1
fi
if fail2ban-client ping >/dev/null 2>&1; then fail2ban-client reload >/dev/null; fi
rm -f "$backup"
echo 'SSH 防护已停用'
`

const doneLine = () => `printf '%s\\n' ${shellQuote(FAIL2BAN_OPERATION_DONE)}`

export const buildFail2BanEnableSshdCommand = (config: NormalizedSshdConfig) =>
  privilegedScript(
    [
      'set -e',
      `MAXRETRY=${config.maxRetry}`,
      `FINDTIME=${config.findTime}`,
      `BANTIME=${config.banTime}`,
      `IGNOREIP=${shellQuote(config.ignoreIps.join(' '))}`,
      `FALLBACK_PORTS=${shellQuote(config.sshPorts)}`,
      `WARN_PREFIX=${shellQuote(FAIL2BAN_WARNING_PREFIX)}`,
      SSHD_ENABLE_BODY,
      doneLine()
    ].join('\n')
  )

export const buildFail2BanDisableSshdCommand = () =>
  privilegedScript(['set -e', SSHD_DISABLE_BODY, doneLine()].join('\n'))
