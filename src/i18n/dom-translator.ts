import { translateLegacy } from './legacy'

const SKIP_SELECTOR =
  '[translate="no"], input, textarea, [contenteditable="true"], pre, code, .xterm, .terminal-view, .terminal-panel'

const TRANSLATED_ATTRIBUTES = [
  'title',
  'content',
  'label',
  'placeholder',
  'aria-label',
  'start-placeholder',
  'end-placeholder',
  'range-separator',
  'confirm-button-text',
  'cancel-button-text',
  'empty-text',
  'loading-text',
  'no-match-text',
  'no-data-text'
]
const ATTRIBUTE_SELECTOR = TRANSLATED_ATTRIBUTES.map((name) => `[${name}]`).join(',')

function preserveWhitespace(original: string, translated: string): string {
  const leading = original.match(/^\s*/)?.[0] || ''
  const trailing = original.match(/\s*$/)?.[0] || ''
  return `${leading}${translated.trim()}${trailing}`
}

// 记录翻译器自己写入的值：再次看到同一值时不再翻译，
// 即使某条翻译结果再翻译一次还会变化，也不会形成“写入 → 变更 → 再翻译”的死循环
const writtenText = new WeakMap<Text, string>()
const writtenAttributes = new WeakMap<Element, Map<string, string>>()

function translateElementAttributes(el: Element, names: readonly string[] = TRANSLATED_ATTRIBUTES) {
  if (el.closest('[translate="no"]')) return
  for (const name of names) {
    const value = el.getAttribute(name)
    if (!value || writtenAttributes.get(el)?.get(name) === value) continue
    const translated = translateLegacy(value)
    if (translated === value) continue
    let written = writtenAttributes.get(el)
    if (!written) writtenAttributes.set(el, (written = new Map()))
    written.set(name, translated)
    el.setAttribute(name, translated)
  }
}

function translateAttributes(root: Element) {
  if (root.matches(ATTRIBUTE_SELECTOR)) translateElementAttributes(root)
  root.querySelectorAll(ATTRIBUTE_SELECTOR).forEach((el) => translateElementAttributes(el))
}

function translateTextNode(node: Text) {
  const parent = node.parentElement
  if (!parent || parent.closest(SKIP_SELECTOR)) return
  const original = node.nodeValue || ''
  // 与原实现一致：只处理含中文的文本节点
  if (!/[\u4e00-\u9fff]/.test(original) || writtenText.get(node) === original) return
  const translated = translateLegacy(original.trim())
  if (translated === original.trim()) return
  const next = preserveWhitespace(original, translated)
  writtenText.set(node, next)
  node.nodeValue = next
}

function translateTextNodes(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) {
    translateTextNode(root as Text)
    return
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let current = walker.nextNode()
  while (current) {
    translateTextNode(current as Text)
    current = walker.nextNode()
  }
}

function translateSubtree(node: Node) {
  if (!node.isConnected) return
  translateTextNodes(node)
  if (node.nodeType === Node.ELEMENT_NODE) translateAttributes(node as Element)
}

/**
 * 把旧组件里写死的中文界面文案翻译为当前语言。
 * 只处理发生变化的节点：整页扫描在面板常驻挂载时代价很高，
 * 而计时器等每秒更新的文本会不断触发变更。
 */
export function installDomTranslator(root: HTMLElement) {
  const pendingNodes = new Set<Node>()
  const pendingAttributes = new Map<Element, Set<string>>()
  let scheduled = false
  let fullRun = false

  const flush = () => {
    scheduled = false
    if (fullRun) {
      fullRun = false
      pendingNodes.clear()
      pendingAttributes.clear()
      translateSubtree(root)
      return
    }
    const nodes = new Set(pendingNodes)
    pendingNodes.clear()
    for (const node of nodes) {
      // 祖先节点也在本轮待处理时，随祖先子树一起处理
      let ancestor = node.parentNode
      while (ancestor && ancestor !== root && !nodes.has(ancestor)) ancestor = ancestor.parentNode
      if (!ancestor || ancestor === root) translateSubtree(node)
    }
    const attributes = [...pendingAttributes]
    pendingAttributes.clear()
    for (const [el, names] of attributes) {
      if (el.isConnected) translateElementAttributes(el, [...names])
    }
  }

  const schedule = () => {
    if (scheduled) return
    scheduled = true
    queueMicrotask(flush)
  }

  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'childList') {
        record.addedNodes.forEach((node) => {
          if (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.TEXT_NODE) {
            pendingNodes.add(node)
          }
        })
      } else if (record.type === 'characterData') {
        pendingNodes.add(record.target)
      } else if (record.type === 'attributes' && record.attributeName) {
        const el = record.target as Element
        const names = pendingAttributes.get(el) || new Set<string>()
        names.add(record.attributeName)
        pendingAttributes.set(el, names)
      }
    }
    schedule()
  })
  observer.observe(root, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: TRANSLATED_ATTRIBUTES
  })

  const localeListener = () => {
    fullRun = true
    schedule()
  }
  window.addEventListener('mshell-locale-changed', localeListener)
  translateSubtree(root)
  return () => {
    observer.disconnect()
    window.removeEventListener('mshell-locale-changed', localeListener)
  }
}
