#!/usr/bin/env node
/**
 * 外观回归截图：启动已构建的应用，对 4 种外观 × 浅色/深色 × 各页面截图，并可与基准目录逐像素对比。
 *
 * 用法（先执行 `npx vite build`）：
 *   node scripts/appearance-screenshots.cjs --data <userData 副本目录> --out <输出目录>
 *        [--baseline <基准目录>] [--views sessions,settings|none] [--scenes all|a,b|list] [--app <应用目录>]
 *
 * --data     建议使用真实数据的副本（含会话、片段等）。每次运行会再复制一份到临时目录使用，结束后删除，
 *            因此不会修改 --data 指向的目录。
 * --views    页面截图（默认 8 个主页面，共 64 张）；指定 --scenes 而不指定 --views 时只截场景。none 表示不截页面。
 * --scenes   场景截图（对话框、下拉、tooltip、悬停/聚焦、设置子页、终端与侧边面板等，见 appearance-scenes.cjs）。
 *            all 表示全部，list 只列出场景名。场景截图时会禁用过渡/动画/光标闪烁，保证同一构建两次运行结果一致。
 * --appearances / --modes  只截部分外观或模式（逗号分隔），用于调试场景。
 * --now      场景截图时页面时钟的起点（默认 2026-12-19T00:00:00+08:00），让相对时间显示保持不变。
 * --app      要启动的应用目录（含 dist 与 dist-electron），默认是本仓库，可用于对比其它检出的构建。
 * --baseline 指定后，输出每张截图与基准的差异像素占比，并生成高亮差异的 *.diff.png（需要 Python + Pillow）。
 * --compare-only 不截图，只把 --out 与 --baseline 两个目录对比。
 * --threshold 颜色通道差值超过多少算变化（默认 4；同一构建两次截图的渲染噪声最大为 1-2）。
 *
 * 安全：被测应用的主进程通过 NODE_OPTIONS 注入 appearance-main-guard.cjs，禁止一切网络连接，
 * ssh:connect 被替换为模拟实现（不连接任何服务器），sftp/vnc/rdp/ipmi 连接直接返回失败。
 */
const { spawn, spawnSync } = require('child_process')
const http = require('http')
const fs = require('fs')
const os = require('os')
const path = require('path')
const zlib = require('zlib')
const WebSocket = require('ws')

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .reduce((pairs, value, index, list) => (value.startsWith('--') ? [...pairs, [value.slice(2), list[index + 1]]] : pairs), [])
)

const ROOT = path.resolve(__dirname, '..')
const { SCENES, prepareTerminal, cleanupTerminal } = require('./appearance-scenes.cjs')

if (args.scenes === 'list') {
  console.log(SCENES.map((scene) => scene.name).join('\n'))
  process.exit(0)
}
if ('compare-only' in args && args.out && args.baseline) {
  compare()
  process.exit(0)
}
if (!args.data || !args.out) {
  console.error(
    '用法: node scripts/appearance-screenshots.cjs --data <dir> --out <dir> [--baseline <dir>] [--views a,b|none] [--scenes all|a,b|list] [--app <dir>]'
  )
  process.exit(1)
}

const APP = path.resolve(args.app || ROOT)
const ALL_APPEARANCES = ['modern', 'terminal', 'minimal', 'aurora']
const APPEARANCES = args.appearances ? args.appearances.split(',') : ALL_APPEARANCES
const MODES = args.modes ? args.modes.split(',') : ['dark', 'light']
const DEFAULT_VIEWS = 'sessions,settings,sftp,snippets,lazy-scripts,statistics,port-forward,logs'
const VIEWS = (args.views || (args.scenes ? 'none' : DEFAULT_VIEWS)).split(',').filter((view) => view && view !== 'none')
const SELECTED_SCENES = !args.scenes
  ? []
  : args.scenes === 'all'
    ? SCENES
    : args.scenes.split(',').map((name) => SCENES.find((scene) => scene.name === name) || console.error(`未知场景: ${name}`)).filter(Boolean)
const PORT = Number(args.port || 9341)
const GUARD = path.join(__dirname, 'appearance-main-guard.cjs')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const getTargets = () =>
  new Promise((resolve, reject) =>
    http
      .get({ host: '127.0.0.1', port: PORT, path: '/json' }, (res) => {
        let body = ''
        res.on('data', (chunk) => (body += chunk))
        res.on('end', () => resolve(JSON.parse(body)))
      })
      .on('error', reject)
  )

/** 生成一张固定的渐变条纹 PNG，作为终端背景图（数据副本里只有设置项、没有图片文件时使用） */
function writeBackgroundPng(file) {
  const width = 480
  const height = 270
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1)
    for (let x = 0; x < width; x++) {
      const stripe = Math.floor((x + y) / 30) % 2
      raw[row + 1 + x * 3] = 40 + Math.floor((x / width) * 150)
      raw[row + 2 + x * 3] = 70 + stripe * 50
      raw[row + 3 + x * 3] = 120 + Math.floor((y / height) * 120)
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (buffer) => {
    let c = 0xffffffff
    for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc(body), body.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 2
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, png)
}

/** 复制一份数据目录给本次运行使用，避免应用写入的缓存、统计、标签状态影响下一次运行（因此不能同时运行两个实例） */
function prepareUserData() {
  // 固定目录名：设置页会显示 userData 下的备份路径，随机目录名会让截图每次都不同
  const dir = path.join(os.tmpdir(), 'mshell-shot-userdata')
  fs.rmSync(dir, { recursive: true, force: true })
  const skip = new Set(['SingletonLock', 'SingletonCookie', 'SingletonSocket', 'DevToolsActivePort', 'lockfile'])
  fs.cpSync(path.resolve(args.data), dir, { recursive: true, filter: (source) => !skip.has(path.basename(source)) })
  if (SELECTED_SCENES.some((scene) => scene.terminal)) {
    try {
      const settings = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'))
      const image = settings?.terminal?.background?.image || ''
      const match = image.match(/^mshell-terminal-background:\/\/local\/(.+)$/)
      const file = match && path.join(dir, 'terminal-backgrounds', decodeURIComponent(match[1]))
      if (file && !fs.existsSync(file)) writeBackgroundPng(file)
    } catch {}
  }
  return dir
}

async function connect(url) {
  const ws = new WebSocket(url, { maxPayload: 512 * 1024 * 1024 })
  await new Promise((resolve, reject) => {
    ws.once('open', resolve)
    ws.once('error', reject)
  })
  let id = 0
  const pending = new Map()
  ws.on('message', (raw) => {
    const message = JSON.parse(raw)
    if (pending.has(message.id)) {
      pending.get(message.id)(message)
      pending.delete(message.id)
    }
  })
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const n = ++id
      pending.set(n, resolve)
      ws.send(JSON.stringify({ id: n, method, params }))
    })
  return { ws, send }
}

const applyAppearanceScript = (appearance, mode) => `(() => {
  const root = document.documentElement
  root.classList.remove(${ALL_APPEARANCES.map((a) => `'app-appearance-${a}'`).join(',')}, 'dark', 'light-theme')
  root.classList.add('app-appearance-${appearance}', '${mode === 'dark' ? 'dark' : 'light-theme'}')
})()`

// 场景截图时页面时钟的起点（可用 --now 指定）
const DEFAULT_NOW = '2026-12-19T00:00:00+08:00'
const fixedClockScript = (now) => `(() => {
  const RealDate = Date
  const offset = ${now} - RealDate.now()
  function ShotDate(...args) {
    if (!new.target) return new RealDate(RealDate.now() + offset).toString()
    return args.length ? new RealDate(...args) : new RealDate(RealDate.now() + offset)
  }
  ShotDate.prototype = RealDate.prototype
  Object.setPrototypeOf(ShotDate, RealDate)
  ShotDate.now = () => RealDate.now() + offset
  ShotDate.parse = RealDate.parse
  ShotDate.UTC = RealDate.UTC
  window.Date = ShotDate
})()`

// 场景截图时注入页面的辅助函数与样式
const SCENE_HELPERS = `(() => {
  const style = document.createElement('style')
  style.id = '__shot-style'
  style.textContent = \`
    *, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; }
    html.__shot-hide-toasts .el-message, html.__shot-hide-toasts .el-notification { display: none !important; }
  \`
  document.head.appendChild(style)
  document.documentElement.classList.add('__shot-hide-toasts')
  const visible = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
  let mark = 0
  window.__shot = {
    gp: () => document.querySelector('#app').__vue_app__.config.globalProperties,
    store: (name = 'app') => window.__shot.gp().$pinia._s.get(name),
    find(selector, text, index = 0) {
      let list = [...document.querySelectorAll(selector)].filter(visible)
      if (text != null) {
        list = list.filter((el) => (el.getAttribute('aria-label') || '').startsWith(text) || el.textContent.trim().includes(text))
      }
      return list[index] || null
    },
    center(selector, text, index) {
      const el = window.__shot.find(selector, text, index)
      if (!el) return null
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
    },
    mark(selector, text, index) {
      const el = window.__shot.find(selector, text, index)
      if (!el) return null
      const id = 'm' + ++mark
      el.setAttribute('data-shot-mark', id)
      return id
    },
    neutral() {
      const el = document.querySelector('.app-title-drag')
      const r = el && el.getBoundingClientRect()
      return r && r.width > 20 ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : { x: 720, y: 6 }
    },
    reset() {
      const gp = window.__shot.gp()
      try { gp.$msgbox.close() } catch {}
      try { gp.$message.closeAll() } catch {}
      try { gp.$notify.closeAll() } catch {}
      const store = window.__shot.store()
      for (const key of ['showSessionForm', 'showQuickConnect', 'showTerminalSettings']) if (key in store) store[key] = false
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur()
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
        document.body.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }))
      }
      document.querySelectorAll('[data-shot-mark]').forEach((el) => el.removeAttribute('data-shot-mark'))
      return true
    }
  }
  return true
})()`

async function capture() {
  fs.mkdirSync(args.out, { recursive: true })
  const userData = prepareUserData()
  const guardLog = path.join(userData, 'shot-guard.log')
  const electron = require('electron')
  const child = spawn(electron, [APP, `--user-data-dir=${userData}`, `--remote-debugging-port=${PORT}`], {
    stdio: 'ignore',
    env: { ...process.env, NODE_OPTIONS: `--require "${GUARD.replace(/\\/g, '/')}"`, SHOT_GUARD_LOG: guardLog }
  })
  const exited = new Promise((resolve) => child.once('exit', resolve))
  const problems = []
  let count = 0
  try {
    let target
    for (let i = 0; i < 120 && !target; i++) {
      await sleep(500)
      try {
        target = (await getTargets()).find((item) => item.type === 'page')
      } catch {}
    }
    if (!target) throw new Error('应用没有启动或未开启调试端口')

    const { ws, send } = await connect(target.webSocketDebuggerUrl)
    const evaluate = async (expression) => {
      const response = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      const details = response.result?.exceptionDetails
      if (details) throw new Error(details.exception?.description || details.text)
      return response.result?.result?.value
    }
    const shoot = async (name) => {
      const shot = await send('Page.captureScreenshot', { format: 'png' })
      fs.writeFileSync(path.join(args.out, `${name}.png`), Buffer.from(shot.result.data, 'base64'))
      count++
    }

    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    const waitForApp = async () => {
      for (let i = 0; i < 120; i++) {
        await sleep(500)
        if ((await evaluate("!!document.querySelector('.app-layout') && !document.querySelector('.app-boot-screen')")) === true) break
      }
      await sleep(2500)
    }
    await waitForApp()

    for (const view of VIEWS) {
      for (const appearance of APPEARANCES) {
        for (const mode of MODES) {
          await evaluate(`(() => {
            ${applyAppearanceScript(appearance, mode)}
            document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('app').activeView = '${view}'
          })()`)
          await sleep(900)
          await shoot(`${view}-${appearance}-${mode}`)
        }
      }
    }

    if (SELECTED_SCENES.length) {
      // 固定页面时钟的起点后重新加载：命令历史"N 小时前"、会话到期提示等相对时间不再随运行时刻变化（时钟仍正常走动）
      await send('Page.enable')
      await send('Page.addScriptToEvaluateOnNewDocument', { source: fixedClockScript(Date.parse(args.now || DEFAULT_NOW)) })
      await send('Page.reload', { ignoreCache: false })
      await sleep(1000)
      await waitForApp()
      const pageNow = await evaluate('new Date().toISOString()')
      if (Math.abs(Date.parse(pageNow) - Date.parse(args.now || DEFAULT_NOW)) > 10 * 60 * 1000) problems.push(`页面时钟没有固定：${pageNow}`)
      await send('DOM.enable')
      await send('CSS.enable')
      await evaluate(SCENE_HELPERS)
      const forced = []
      const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'none', ...extra })
      const locate = async (selector, text, index) => {
        const point = await evaluate(`__shot.center(${JSON.stringify(selector)}, ${JSON.stringify(text ?? null)}, ${index ?? 0})`)
        if (!point) throw new Error(`找不到元素 ${selector}${text ? ` "${text}"` : ''}${index ? ` #${index}` : ''}`)
        return point
      }
      const c = {
        sleep,
        ev: evaluate,
        async waitFor(selector, timeout = 5000) {
          for (let waited = 0; waited < timeout; waited += 200) {
            if (await evaluate(`!!__shot.find(${JSON.stringify(selector)})`)) return
            await sleep(200)
          }
          throw new Error(`等待超时 ${selector}`)
        },
        async waitGone(selector, timeout = 8000) {
          for (let waited = 0; waited < timeout; waited += 200) {
            if (!(await evaluate(`!!__shot.find(${JSON.stringify(selector)})`))) return
            await sleep(200)
          }
        },
        async hover(selector, text, index) {
          const { x, y } = await locate(selector, text, index)
          await mouse('mouseMoved', x, y)
        },
        async click(selector, text, index) {
          const { x, y } = await locate(selector, text, index)
          await mouse('mouseMoved', x, y)
          await mouse('mousePressed', x, y, { button: 'left', clickCount: 1 })
          await mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 })
        },
        async domClick(selector, text, index) {
          const ok = await evaluate(`(() => { const el = __shot.find(${JSON.stringify(selector)}, ${JSON.stringify(text ?? null)}, ${index ?? 0}); if (!el) return false; el.click(); return true })()`)
          if (!ok) throw new Error(`找不到元素 ${selector}${text ? ` "${text}"` : ''}`)
        },
        async focus(selector, text, index) {
          const ok = await evaluate(`(() => { const el = __shot.find(${JSON.stringify(selector)}, ${JSON.stringify(text ?? null)}, ${index ?? 0}); if (!el) return false; el.focus(); return true })()`)
          if (!ok) throw new Error(`找不到元素 ${selector}`)
        },
        async force(selector, text, index, states) {
          const mark = await evaluate(`__shot.mark(${JSON.stringify(selector)}, ${JSON.stringify(text ?? null)}, ${index ?? 0})`)
          if (!mark) throw new Error(`找不到元素 ${selector}${index ? ` #${index}` : ''}`)
          const root = (await send('DOM.getDocument', { depth: 0 })).result.root.nodeId
          const nodeId = (await send('DOM.querySelector', { nodeId: root, selector: `[data-shot-mark="${mark}"]` })).result?.nodeId
          if (!nodeId) throw new Error(`无法定位 ${selector}`)
          await send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: states })
          forced.push(nodeId)
        }
      }
      const resetUi = async () => {
        for (const nodeId of forced.splice(0)) await send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] })
        for (let i = 0; i < 2; i++) {
          await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
          await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
          await sleep(100)
        }
        await evaluate('__shot.reset()')
        const { x, y } = await evaluate('__shot.neutral()')
        await mouse('mouseMoved', x, y)
        await sleep(300)
      }
      const settle = async (ms) => {
        await sleep(ms)
        await evaluate('document.fonts.ready.then(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))')
      }

      await resetUi()
      let terminalReady = false
      for (const scene of SELECTED_SCENES) {
        if (scene.terminal && !terminalReady) {
          await evaluate(`__shot.store().activeView = 'sessions'`)
          await prepareTerminal(c)
          terminalReady = true
        }
        for (const appearance of APPEARANCES) {
          for (const mode of MODES) {
            const name = `scene-${scene.name}-${appearance}-${mode}`
            try {
              await evaluate(`(() => { ${applyAppearanceScript(appearance, mode)}; __shot.store().activeView = '${scene.view || 'sessions'}' })()`)
              await settle(400)
              await scene.open(c)
              await settle(scene.wait ?? 500)
              await shoot(name)
            } catch (error) {
              problems.push(`${name}: ${error.message.split('\n')[0]}`)
            }
            try {
              if (scene.close) await scene.close(c)
            } catch (error) {
              problems.push(`${name} (close): ${error.message.split('\n')[0]}`)
            }
            await resetUi()
          }
        }
      }
      if (terminalReady) await cleanupTerminal(c).catch((error) => problems.push(`cleanup: ${error.message}`))
    }
    ws.close()
  } finally {
    child.kill()
    await Promise.race([exited, sleep(10000)])
    const guardLines = fs.existsSync(guardLog) ? fs.readFileSync(guardLog, 'utf8').trim().split('\n') : []
    const blocked = guardLines.filter((line) => line.includes('BLOCKED'))
    const mocked = guardLines.filter((line) => line.includes('MOCK'))
    if (!guardLines.some((line) => line.includes('guard installed'))) problems.push('主进程保护未生效（appearance-main-guard.cjs 没有加载）')
    console.log(`主进程保护：拦截网络 ${blocked.length} 次，模拟连接 ${mocked.length} 次`)
    blocked.slice(0, 20).forEach((line) => console.log(`  ${line}`))
    for (let i = 0; i < 10; i++) {
      try {
        fs.rmSync(userData, { recursive: true, force: true })
        break
      } catch {
        await sleep(1000)
      }
    }
  }
  console.log(`已截图 ${count} 张 → ${args.out}`)
  if (problems.length) {
    console.log(`未能截图 ${problems.length} 项：`)
    problems.forEach((problem) => console.log(`  ${problem}`))
  }
}

function compare() {
  if (!args.baseline) return
  // 任一颜色通道差值超过阈值（默认 4）的像素计为变化；同一构建两次截图的渲染噪声最大为 1-2
  const script = `
import sys, os
from functools import reduce
from PIL import Image, ImageChops
base, out, threshold = sys.argv[1], sys.argv[2], int(sys.argv[3])
rows = []
for name in sorted(os.listdir(out)):
    if not name.endswith('.png') or name.endswith('.diff.png'): continue
    b = os.path.join(base, name)
    if not os.path.exists(b): rows.append((name, 'no-baseline', False)); continue
    x, y = Image.open(b).convert('RGB'), Image.open(os.path.join(out, name)).convert('RGB')
    if x.size != y.size: rows.append((name, 'size-changed', False)); continue
    d = reduce(ImageChops.lighter, ImageChops.difference(x, y).split())
    peak = d.getextrema()[1]
    mask = d.point(lambda v: 255 if v > threshold else 0)
    changed = mask.histogram()[255]
    if changed:
        overlay = y.copy(); overlay.paste((255, 0, 255), mask=mask); Image.blend(y, overlay, 0.6).save(os.path.join(out, name[:-4] + '.diff.png'))
        rows.append((name, f'{changed / (x.size[0] * x.size[1]) * 100:.2f}% ({changed}px, max {peak})', False))
    else:
        rows.append((name, '0.00%' + (f' (max {peak})' if peak else ''), True))
for name, value, same in rows: print(f'{value:>28}  {name}')
same = sum(1 for row in rows if row[2])
print(f'共 {len(rows)} 张，{same} 张为 0.00%，{len(rows) - same} 张有差异或没有基准（阈值 {threshold}）')
`
  const result = spawnSync('python', ['-c', script, path.resolve(args.baseline), path.resolve(args.out), String(Number(args.threshold ?? 4))], {
    encoding: 'utf8',
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
  })
  process.stdout.write(result.stdout || '')
  process.stderr.write(result.stderr || '')
}

capture()
  .then(compare)
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
