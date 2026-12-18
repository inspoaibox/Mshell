#!/usr/bin/env node
/**
 * 外观回归截图：启动已构建的应用，对 4 种外观 × 浅色/深色 × 各页面截图，并可与基准目录逐像素对比。
 *
 * 用法（先执行 `npx vite build`）：
 *   node scripts/appearance-screenshots.cjs --data <userData 副本目录> --out <输出目录> [--baseline <基准目录>] [--views sessions,settings]
 *
 * --data   建议使用真实数据的副本（含会话、片段等），不要直接指向正在使用的 userData。
 *          脚本不会修改数据，但应用启动时会写入缓存文件。
 * --baseline 指定后，输出每张截图与基准的差异像素占比，并生成高亮差异的 *.diff.png（需要 Python + Pillow）。
 */
const { spawn, spawnSync } = require('child_process')
const http = require('http')
const fs = require('fs')
const path = require('path')
const WebSocket = require('ws')

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .reduce((pairs, value, index, list) => (value.startsWith('--') ? [...pairs, [value.slice(2), list[index + 1]]] : pairs), [])
)
if (!args.data || !args.out) {
  console.error('用法: node scripts/appearance-screenshots.cjs --data <dir> --out <dir> [--baseline <dir>] [--views a,b]')
  process.exit(1)
}

const ROOT = path.resolve(__dirname, '..')
const APPEARANCES = ['modern', 'terminal', 'minimal', 'aurora']
const MODES = ['dark', 'light']
const VIEWS = (args.views || 'sessions,settings,sftp,snippets,lazy-scripts,statistics,port-forward,logs').split(',')
const PORT = Number(args.port || 9341)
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

async function capture() {
  fs.mkdirSync(args.out, { recursive: true })
  const electron = require('electron')
  const child = spawn(electron, [ROOT, `--user-data-dir=${path.resolve(args.data)}`, `--remote-debugging-port=${PORT}`], {
    stdio: 'ignore'
  })
  try {
    let target
    for (let i = 0; i < 120 && !target; i++) {
      await sleep(500)
      try {
        target = (await getTargets()).find((item) => item.type === 'page')
      } catch {}
    }
    if (!target) throw new Error('应用没有启动或未开启调试端口')

    const ws = new WebSocket(target.webSocketDebuggerUrl, { maxPayload: 512 * 1024 * 1024 })
    await new Promise((resolve) => ws.once('open', resolve))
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
    const evaluate = async (expression) =>
      (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value

    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    for (let i = 0; i < 120; i++) {
      await sleep(500)
      if ((await evaluate("!!document.querySelector('.app-layout') && !document.querySelector('.app-boot-screen')")) === true) break
    }
    await sleep(2500)

    for (const view of VIEWS) {
      for (const appearance of APPEARANCES) {
        for (const mode of MODES) {
          await evaluate(`(() => {
            const root = document.documentElement
            root.classList.remove(${APPEARANCES.map((a) => `'app-appearance-${a}'`).join(',')}, 'dark', 'light-theme')
            root.classList.add('app-appearance-${appearance}', '${mode === 'dark' ? 'dark' : 'light-theme'}')
            document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('app').activeView = '${view}'
          })()`)
          await sleep(900)
          const shot = await send('Page.captureScreenshot', { format: 'png' })
          fs.writeFileSync(path.join(args.out, `${view}-${appearance}-${mode}.png`), Buffer.from(shot.result.data, 'base64'))
        }
      }
    }
    ws.close()
  } finally {
    child.kill()
  }
  console.log(`已截图 ${VIEWS.length * APPEARANCES.length * MODES.length} 张 → ${args.out}`)
}

function compare() {
  if (!args.baseline) return
  const script = `
import sys, os
from PIL import Image, ImageChops
base, out = sys.argv[1], sys.argv[2]
rows = []
for name in sorted(os.listdir(out)):
    if not name.endswith('.png') or name.endswith('.diff.png'): continue
    b = os.path.join(base, name)
    if not os.path.exists(b): rows.append((name, 'no-baseline')); continue
    x, y = Image.open(b).convert('RGB'), Image.open(os.path.join(out, name)).convert('RGB')
    if x.size != y.size: rows.append((name, 'size-changed')); continue
    d = ImageChops.difference(x, y).convert('L').point(lambda v: 255 if v > 24 else 0)
    changed = d.histogram()[255]
    ratio = changed / (x.size[0] * x.size[1])
    if changed:
        overlay = y.copy(); overlay.paste((255, 0, 255), mask=d); Image.blend(y, overlay, 0.6).save(os.path.join(out, name[:-4] + '.diff.png'))
    rows.append((name, f'{ratio * 100:.2f}%'))
for name, value in rows: print(f'{value:>12}  {name}')
`
  const result = spawnSync('python', ['-c', script, path.resolve(args.baseline), path.resolve(args.out)], { encoding: 'utf8' })
  process.stdout.write(result.stdout || '')
  process.stderr.write(result.stderr || '')
}

capture()
  .then(compare)
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
