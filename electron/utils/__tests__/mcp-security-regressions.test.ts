import { describe, expect, it } from 'vitest'
import { parseMcpReadOnlyCommand, validateMcpReadOnlyCommand } from '../mcp-readonly-command'
import { buildMcpDatabaseQuery, validateMcpDatabaseQuery } from '../mcp-database-query'
import { validateOracleQuery } from '../mcp-extended-database-query'

const off = { protectSecrets: false }

describe('MCP read-only command security regressions', () => {
  it.each([
    // H2: pflag attached values and short clusters
    'docker compose config -o/tmp/x',
    'docker compose config -qo/tmp/x',
    'docker compose config -o=/tmp/x',
    'docker compose config --output=/tmp/x',
    'docker-compose config -qo /tmp/x',
    'docker compose -f /srv/app/compose.yml config -qo/tmp/x',
    // L2: --no-stream=false keeps streaming
    'docker stats --no-stream=false',
    'docker stats --no-stream --no-stream=false',
    'docker container stats --no-stream=0',
    // H3: journalctl writing files or never terminating
    'journalctl --cursor-file=/tmp/cursor',
    'journalctl --cursor-file /tmp/cursor',
    'journalctl --cursor-f=/tmp/cursor',
    'journalctl --follow',
    'journalctl -f',
    'journalctl -n 20 -f',
    'journalctl --vacuum-size=1M',
    'journalctl --flush',
    'journalctl --sync',
    'journalctl --relinquish-var',
    'journalctl --setup-keys',
    'journalctl --update-catalog',
    'journalctl --verify-key=abc',
    'journalctl -D /tmp/journal',
    'journalctl --file=/tmp/x.journal',
    'journalctl -o export',
    'journalctl --output=export',
    'journalctl -ojson-x',
    'journalctl --no-p'
  ])('rejects %s', (command) => {
    expect(() => validateMcpReadOnlyCommand(command, off)).toThrow()
  })

  it.each([
    'journalctl -u nginx -n 50 --no-pager',
    'journalctl -xeu nginx',
    'journalctl -n50 -o short-iso',
    'journalctl -ocat -r',
    'journalctl -b -1 -p err --no-pager',
    'journalctl --since "2026-01-01 00:00" --until "1 hour ago" --utc',
    'journalctl -k -q -a',
    'journalctl _SYSTEMD_UNIT=sshd.service + _PID=1',
    'journalctl --list-boots',
    'journalctl --disk-usage',
    'journalctl -g error -t sshd --output=json-pretty',
    'journalctl --lines=100 --boot=0 --reverse',
    'docker stats --no-stream',
    'docker stats --no-stream=true',
    'docker compose config --services',
    'docker compose config -q'
  ])('still allows %s', (command) => {
    expect(validateMcpReadOnlyCommand(command)).toBe(command)
  })

  it.each([
    'cat /etc/shadow',
    'cat /etc//./shadow',
    'cat ../../etc/shadow',
    'head -n 5 /root/.ssh/id_rsa',
    'tail /home/app/.env',
    'grep DB_PASSWORD /srv/app/.env.production',
    'grep -f /etc/shadow /dev/null',
    'grep --file=/etc/gshadow /dev/null',
    'grep -e root /etc/shadow',
    'grep --rege=root /etc/shadow',
    'wc -l /etc/sudoers',
    'md5sum /etc/ssh/ssh_host_ed25519_key',
    'sha256sum /srv/tls/server.key',
    'cat /proc/1/environ',
    'cat /proc/self/environ',
    'ls -la /root/.ssh/id_ed25519',
    'stat /root/.pgpass',
    'find /root/.ssh/id_rsa -type f',
    'getent shadow',
    'getent gshadow root',
    'ps auxe',
    'ps auxeww',
    'ps eww',
    'ps -ef e',
    'printenv',
    'printenv AWS_SECRET_ACCESS_KEY',
    'printenv -0'
  ])('blocks the secret source %s while protectSecrets is on', (command) => {
    expect(() => validateMcpReadOnlyCommand(command)).toThrow()
    expect(() => validateMcpReadOnlyCommand(command, { protectSecrets: true })).toThrow()
  })

  it.each([
    'cat /etc/shadow',
    'head -n 5 /root/.ssh/id_rsa',
    'grep -f /etc/shadow /dev/null',
    'getent shadow',
    'ps auxeww',
    'printenv'
  ])('allows %s when protectSecrets is off', (command) => {
    expect(validateMcpReadOnlyCommand(command, off)).toBe(command)
  })

  it.each([
    'cat /etc/passwd',
    'cat /root/.ssh/authorized_keys',
    'ls -la /root/.ssh',
    'grep -rn id_rsa /var/log/auth.log',
    'grep -r password /etc/nginx',
    'find / -name id_rsa -type f',
    'find /srv -name .env',
    'getent passwd root',
    'ps aux',
    'ps -ef',
    'ps -eo pid,user,cmd --sort=-%mem',
    'ps axo pid,user,etime',
    'printenv PATH HOME',
    'tail -n 100 /var/log/syslog'
  ])('keeps allowing the non-secret query %s', (command) => {
    expect(validateMcpReadOnlyCommand(command)).toBe(command)
  })

  it('reports the sensitive-path hint', () => {
    expect(() => parseMcpReadOnlyCommand('cat /etc/shadow')).toThrow(/敏感信息保护/)
  })
})

describe('MCP database query security regressions', () => {
  it.each([
    'select 1 from dual\n\nHO touch /tmp/pwned',
    'select 1 from dual\n.\nSPO /tmp/x',
    'select 1 from dual\r\nHOST id',
    "select 'a\n\nHO id' from dual",
    'select 1 from dual -- comment',
    'select 1 from dual where exec = 1',
    'select password from sys.user$',
    'select * from sys.link$'
  ])('H1 rejects Oracle input %j', (query) => {
    expect(() => validateOracleQuery(query)).toThrow()
  })

  it('allows Oracle credential tables only when protectSecrets is off', () => {
    expect(validateOracleQuery('select name from sys.user$', off)).toBe(
      'select name from sys.user$'
    )
    expect(validateOracleQuery('select 1 from dual /* note */')).toContain('dual')
  })

  it.each([
    "SELECT '$(MSSQL_SA_PASSWORD)'",
    'SELECT $(SQLCMDPASSWORD)',
    "SELECT 'a\n:!! id\n' AS x",
    "SELECT 'a\nGO\n' AS x",
    'SELECT 1\n:r /etc/passwd',
    'SELECT 1\n:setvar X 1'
  ])('H4 rejects SQL Server input %j', (query) => {
    expect(() => validateMcpDatabaseQuery(query, 'sqlserver')).toThrow()
  })

  it('H4 runs sqlcmd without variable substitution and keeps multi-line SELECTs working', () => {
    const plan = buildMcpDatabaseQuery({
      engine: 'sqlserver',
      database: 'app',
      container: 'mssql',
      query: 'SELECT name\nFROM sys.databases'
    })
    expect(plan.command).toContain("'sqlcmd' '-b' '-x'")
    expect(plan.stdin).not.toMatch(/SELECT[^\n]*\nFROM/)
  })

  it.each([
    'SHOW FULL PROCESSLIST',
    'SELECT * FROM information_schema.PROCESSLIST',
    'SELECT user, authentication_string FROM mysql.user',
    'SELECT sql_text FROM performance_schema.events_statements_history'
  ])('L3 rejects MySQL session / credential source %s while protectSecrets is on', (query) => {
    expect(() => validateMcpDatabaseQuery(query, 'mysql')).toThrow(/敏感信息保护/)
  })

  it('L3 keeps plain SHOW PROCESSLIST (FULL is not parseable by node-sql-parser anyway)', () => {
    expect(validateMcpDatabaseQuery('SHOW PROCESSLIST', 'mysql').metadata).toBe(true)
    expect(() => validateMcpDatabaseQuery('SHOW FULL PROCESSLIST', 'mysql', off)).toThrow()
    expect(
      validateMcpDatabaseQuery('SELECT id FROM information_schema.PROCESSLIST', 'mysql', off).sql
    ).toContain('PROCESSLIST')
  })

  it.each([
    ['postgresql', 'SELECT rolname, rolpassword FROM pg_authid'],
    ['postgresql', 'SELECT * FROM pg_shadow'],
    ['sqlserver', 'SELECT name, password_hash FROM sys.sql_logins']
  ] as const)('rejects %s credential table query %s', (engine, query) => {
    expect(() => validateMcpDatabaseQuery(query, engine)).toThrow(/敏感信息保护/)
  })

  it.each([
    { engine: 'sqlserver', username: '-Q' },
    { engine: 'sqlserver', host: '-i/etc/passwd' },
    { engine: 'postgresql', username: '-reader' },
    { engine: 'redis', username: '-h' },
    { engine: 'redis', host: '-x' },
    { engine: 'oracle', host: '-R' }
  ] as const)('L4 rejects option-like connection values %j', (fields) => {
    const query =
      fields.engine === 'redis'
        ? JSON.stringify({ command: 'DBSIZE' })
        : fields.engine === 'oracle'
          ? 'SELECT 1 FROM dual'
          : 'SELECT 1'
    expect(() =>
      buildMcpDatabaseQuery({ database: fields.engine === 'redis' ? '0' : 'app', query, ...fields })
    ).toThrow()
  })

  it('L4 still accepts socket directories and IPv6 hosts', () => {
    expect(() =>
      buildMcpDatabaseQuery({
        engine: 'postgresql',
        database: 'app',
        host: '/var/run/postgresql',
        username: 'reader',
        query: 'SELECT 1'
      })
    ).not.toThrow()
    expect(() =>
      buildMcpDatabaseQuery({
        engine: 'redis',
        database: '0',
        host: '::1',
        query: '{"command":"DBSIZE"}'
      })
    ).not.toThrow()
  })

  it.each([
    { command: 'XREAD', args: ['BLOCK', '0', 'STREAMS', 'events', '$'] },
    { command: 'xread', args: ['COUNT', '10', 'block', '1000', 'STREAMS', 'events', '0'] },
    { command: 'LCS', args: ['a', 'b'] },
    { command: 'SORT_RO', args: ['list'] },
    { command: 'MONITOR' },
    { command: 'DEBUG', args: ['SLEEP', '10'] },
    { command: 'KEYS', args: ['*'] }
  ])('L2 rejects blocking or expensive Redis request %j', (request) => {
    expect(() =>
      buildMcpDatabaseQuery({ engine: 'redis', database: '0', query: JSON.stringify(request) })
    ).toThrow()
  })

  it('L2 allows XREAD without BLOCK, even when a stream key is named block', () => {
    const plan = buildMcpDatabaseQuery({
      engine: 'redis',
      database: '0',
      query: JSON.stringify({ command: 'XREAD', args: ['COUNT', '5', 'STREAMS', 'block', '0'] })
    })
    expect(plan.stdin).toBe('"XREAD" "COUNT" "5" "STREAMS" "block" "0"\n')
  })

  it('PostgreSQL plans carry a server-side statement_timeout', () => {
    const plan = buildMcpDatabaseQuery({
      engine: 'postgresql',
      database: 'app',
      username: 'reader',
      query: 'SELECT count(*) FROM generate_series(1, 100000000000)',
      timeoutMs: 5000
    })
    expect(plan.command).toContain('statement_timeout=5000')
  })
})
