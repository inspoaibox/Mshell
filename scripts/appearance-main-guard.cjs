/**
 * 截图脚本专用：通过 NODE_OPTIONS=--require 注入到被测应用的主进程（只影响脚本自己启动的实例）。
 *
 * - 禁止主进程发起任何网络连接（net.Socket.connect / Electron 会话中的 http、https、ws 请求），
 *   保证截图过程中不会连接真实服务器、不会同步、不会调用 AI 接口。
 * - 把 ssh:connect 换成模拟实现：不建立连接，直接返回成功并推送一段固定的终端输出，
 *   让终端区域、工具栏和侧边面板以"已连接但没有真实服务器"的状态渲染。
 *   连接 ID 含 "connecting" 时永不返回（停在连接中），含 "reconnecting" 时随后推送重连事件。
 * - sftp / vnc / rdp / ipmi 的连接一律返回失败。
 *
 * 被拦截的请求和模拟调用写入 SHOT_GUARD_LOG 指定的文件，脚本结束时汇总输出。
 */
const fs = require('fs')
const Module = require('module')

const LOG = process.env.SHOT_GUARD_LOG
const log = (line) => {
  if (!LOG) return
  try {
    fs.appendFileSync(LOG, `${process.pid} ${line}\n`)
  } catch {}
}

// 1. 主进程 Node 网络：除本地命名管道外全部拒绝
const net = require('net')
const originalConnect = net.Socket.prototype.connect
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0]
  const pipePath = first && typeof first === 'object' ? first.path : typeof first === 'string' && isNaN(Number(first)) ? first : null
  if (pipePath) return originalConnect.apply(this, args)
  const target = first && typeof first === 'object' ? `${first.host || 'localhost'}:${first.port}` : `${args[1] || 'localhost'}:${first}`
  log(`BLOCKED net ${target}`)
  process.nextTick(() => this.destroy(new Error('网络已被截图脚本禁用')))
  return this
}

const FAKE_OUTPUT = [
  '\x1b[1;32mroot@demo-server\x1b[0m:\x1b[1;34m~\x1b[0m# uname -a',
  'Linux demo-server 6.1.0-21-amd64 #1 SMP PREEMPT_DYNAMIC Debian 6.1.90-1 x86_64 GNU/Linux',
  '\x1b[1;32mroot@demo-server\x1b[0m:\x1b[1;34m~\x1b[0m# ls -la',
  'total 48',
  'drwx------  6 root root 4096 Jan  1 08:00 \x1b[1;34m.\x1b[0m',
  'drwxr-xr-x 18 root root 4096 Jan  1 08:00 \x1b[1;34m..\x1b[0m',
  '-rw-r--r--  1 root root 3106 Jan  1 08:00 .bashrc',
  'drwxr-xr-x  3 root root 4096 Jan  1 08:00 \x1b[1;34m.config\x1b[0m',
  '-rwxr-xr-x  1 root root  220 Jan  1 08:00 \x1b[1;32mdeploy.sh\x1b[0m',
  'lrwxrwxrwx  1 root root   11 Jan  1 08:00 \x1b[1;36mlogs\x1b[0m -> /var/log/app',
  '-rw-r--r--  1 root root  807 Jan  1 08:00 \x1b[31mbackup.tar.gz\x1b[0m',
  '\x1b[1;32mroot@demo-server\x1b[0m:\x1b[1;34m~\x1b[0m# systemctl is-active nginx',
  '\x1b[32mactive\x1b[0m',
  '\x1b[1;32mroot@demo-server\x1b[0m:\x1b[1;34m~\x1b[0m# echo "warning" >&2',
  '\x1b[33mwarning\x1b[0m',
  '\x1b[1;32mroot@demo-server\x1b[0m:\x1b[1;34m~\x1b[0m# '
].join('\r\n')

// 2. Electron：拦截会话网络请求，替换连接类 IPC
const MOCKS = {
  'ssh:connect': (event, id) => {
    log(`MOCK ssh:connect ${id}`)
    if (String(id).includes('connecting') && !String(id).includes('reconnecting')) return new Promise(() => {})
    setTimeout(() => {
      if (!event.sender.isDestroyed()) event.sender.send('ssh:data', id, FAKE_OUTPUT)
    }, 400)
    if (String(id).includes('reconnecting')) {
      setTimeout(() => {
        if (!event.sender.isDestroyed()) event.sender.send('ssh:reconnecting', id, 2, 5)
      }, 800)
    }
    return { success: true }
  },
  'sftp:connect': (_event, id) => (log(`MOCK sftp:connect ${id}`), { success: false, error: '截图模式：未连接' }),
  'vnc:connect': () => (log('MOCK vnc:connect'), { success: false, error: '截图模式：未连接' }),
  'rdp:connect': () => (log('MOCK rdp:connect'), { success: false, error: '截图模式：未连接' }),
  'ipmi:connect': () => (log('MOCK ipmi:connect'), { success: false, error: '截图模式：未连接' })
}

let patched = false
const patchElectron = (electron) => {
  if (patched || !electron || !electron.ipcMain || !electron.app) return
  patched = true
  const { ipcMain, app } = electron
  const originalHandle = ipcMain.handle.bind(ipcMain)
  ipcMain.handle = (channel, listener) => originalHandle(channel, MOCKS[channel] || listener)

  const blockSession = (session) => {
    session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, callback) => {
      log(`BLOCKED request ${details.url}`)
      callback({ cancel: true })
    })
  }
  app.on('session-created', blockSession)
  app.whenReady().then(() => blockSession(electron.session.defaultSession))
  log('guard installed')
}

const originalRequire = Module.prototype.require
Module.prototype.require = function (id) {
  const result = originalRequire.apply(this, arguments)
  if (id === 'electron' && !patched) patchElectron(result)
  return result
}
