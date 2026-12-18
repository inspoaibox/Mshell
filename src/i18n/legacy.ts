import i18n from './index'
import translations from './template-translations.json'

const reverseTranslations = Object.fromEntries(
  Object.entries(translations).map(([zh, en]) => [en, zh])
)
const translationEntries = Object.entries(translations)
  .filter(([zh]) => zh.length >= 2)
  .sort(([a], [b]) => b.length - a.length)
const reverseEntries = Object.entries(reverseTranslations).sort(([a], [b]) => b.length - a.length)
const templateEntries = Object.entries(translations)
  .filter(([zh]) => /\$\{[^}]+\}/.test(zh))
  .sort(([a], [b]) => b.length - a.length)
const spacedTemplateEntries = Object.entries(translations)
  .filter(([zh]) => /\s{2,}/.test(zh))
  .sort(([a], [b]) => b.length - a.length)

// A number of older panels build status text at runtime (for example
// "已选择 3 个项目" or "每 5 分钟"). Those strings cannot be listed as
// exact template entries because their numbers change. Keep the common units
// and runtime fragments here so the legacy DOM bridge can translate them too.
const runtimeOverrides: Record<string, string> = {
  秒: 'seconds',
  分钟: 'minutes',
  分钟前: 'minutes ago',
  小时: 'hours',
  小时前: 'hours ago',
  天前: 'days ago',
  天后到期: 'days until expiration',
  个月后到期: 'months until expiration',
  进行中: 'in progress',
  未完成: 'incomplete',
  未识别: 'Not identified',
  未配置: 'Not configured',
  检测中: 'Detecting',
  尚未检测: 'Not detected',
  副本: 'copy',
  项目: 'items',
  个项目: 'items',
  个变量: 'variables',
  每: 'Every',
  将压缩: 'Compress',
  正在压缩: 'Compressing',
  正在重连: 'Reconnecting',
  正在尝试重连: 'Attempting to reconnect',
  已选择: 'Selected',
  '已选择 ': 'Selected ',
  已添加: 'Added',
  '已添加 ': 'Added ',
  将删除: 'Delete',
  '将删除 ': 'Delete ',
  将按序号: 'Delete remote public key #',
  '将按序号 ': 'Delete remote public key #',
  请输入: 'Enter',
  '请输入 ': 'Enter ',
  统计分析: 'Statistics',
  主机地区分布: 'Hosts by region',
  服务商统计: 'Provider statistics',
  服务商费用占比: 'Provider cost share',
  最常用命令: 'Most used commands',
  连接时长统计: 'Connection duration',
  总流量: 'Total traffic',
  上传流量: 'Upload traffic',
  下载流量: 'Download traffic',
  导入完成: 'Import completed',
  '已跳过 ': 'Skipped ',
  无法安全保存到本地的: 'cannot safely save locally: ',
  文件: 'files',
  未分类: 'Uncategorised',
  未知地区: 'Unknown region',
  月度费用: 'Monthly cost',
  暂无数据: 'No data'
}

const runtimeReverseOverrides = Object.fromEntries(
  Object.entries(runtimeOverrides).map(([zh, en]) => [en, zh])
)

interface SegmentMatcher {
  pattern: RegExp | null
  lookup: Map<string, string>
}

// 分段替换的正则由数千个词条拼成，构造代价很高：只在模块加载时编译一次，
// 匹配到的词条用 Map 查找（与原来 find 取第一个同名词条的语义一致）。
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * wholeWords：英文词条只按整词替换，避免把 "Expanded" 里的 "and" 换成中文。
 */
function createSegmentMatcher(
  entries: Array<[string, string]>,
  options: { wholeWords?: boolean } = {}
): SegmentMatcher {
  // 译文里仍包含原词的词条（如 Sweden → 瑞典 (Sweden)）做分段替换会无限增长，只用于整句精确匹配
  const usable = entries.filter(([key, target]) => key.length >= 2 && !target.includes(key))
  const lookup = new Map<string, string>()
  for (const [key, target] of usable) if (!lookup.has(key)) lookup.set(key, target)
  const source = (key: string) => {
    const escaped = escapeRegExp(key)
    if (!options.wholeWords) return escaped
    const start = /^[A-Za-z0-9]/.test(key) ? '(?<![A-Za-z0-9])' : ''
    const end = /[A-Za-z0-9]$/.test(key) ? '(?![A-Za-z0-9])' : ''
    return `${start}${escaped}${end}`
  }
  return {
    pattern: usable.length ? new RegExp(usable.map(([key]) => source(key)).join('|'), 'g') : null,
    lookup
  }
}

const forwardSegments = createSegmentMatcher(Object.entries(runtimeOverrides).concat(translationEntries))
const reverseSegments = createSegmentMatcher(
  Object.entries(runtimeReverseOverrides).concat(reverseEntries),
  { wholeWords: true }
)

function replaceKnownSegments(value: string, matcher: SegmentMatcher): string {
  if (!value || !matcher.pattern) return value
  return value.replace(matcher.pattern, (match) => matcher.lookup.get(match) || match)
}

function replaceRuntimeUnits(value: string, locale: 'zh-CN' | 'en-US'): string {
  if (locale === 'en-US') {
    return value
      .replace(/(\d+)\s*个/g, '$1 ')
      .replace(/(\d+(?:\.\d+)?)\s*秒/g, '$1 seconds')
      .replace(/(\d+(?:\.\d+)?)\s*分(?!钟)/g, '$1 min')
      .replace(/(\d+(?:\.\d+)?)\s*分钟/g, '$1 minutes')
      .replace(/(\d+(?:\.\d+)?)\s*小时/g, '$1 hours')
      .replace(/(\d+(?:\.\d+)?)\s*天/g, '$1 days')
      .replace(/(\d+(?:\.\d+)?)\s*个月/g, '$1 months')
  }
  return value
}

function joinTranslatedPrefix(prefix: string, remainder: string): string {
  if (remainder.startsWith(' ') && !prefix.endsWith(' ')) return `${prefix} ${remainder.trimStart()}`
  if (prefix.endsWith('-') && remainder && !remainder.startsWith(' ')) return `${prefix} ${remainder}`
  return `${prefix}${remainder}`
}

function translateTemplate(value: string, entries: Array<[string, string]>): string | undefined {
  for (const [source, target] of entries) {
    const tokens = [...source.matchAll(/\$\{[^}]+\}/g)].map((match) => match[0])
    if (!tokens.length) continue
    if (source === tokens.join('')) continue
    let pattern = source
    for (const token of tokens) pattern = pattern.replace(token, '___MSHELL_TEMPLATE_TOKEN___')
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const tokenPattern = escaped.replace(/___MSHELL_TEMPLATE_TOKEN___/g, '([\\s\\S]*?)')
    const match = value.match(new RegExp(`^${tokenPattern}$`))
    if (!match) continue
    let translated = target
    const targetTokens = [...translated.matchAll(/\$\{[^}]+\}/g)].map((item) => item[0])
    targetTokens.forEach((token, index) => {
      const captured = match[index + 1] || ''
      const translatedCapture = /[\u4e00-\u9fff]/.test(captured)
        ? replaceKnownSegments(captured, forwardSegments)
        : captured
      translated = translated.replace(token, translatedCapture)
    })
    return translated
  }
  return undefined
}

function translateSpacedTemplate(value: string): string | undefined {
  for (const [source, target] of spacedTemplateEntries) {
    const parts = source.split(/\s{2,}/)
    if (parts.length < 2) continue
    const escaped = parts
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('([\\s\\S]*?)')
    const match = value.match(new RegExp(`^${escaped}$`))
    if (!match) continue
    let translated = target
    for (let index = 1; index < match.length; index += 1) {
      translated = translated.replace(/\s{2,}/, match[index])
    }
    return translated
  }
  return undefined
}

const CJK = /[\u4e00-\u9fff]/
const LATIN = /[A-Za-z]/
const CACHE_LIMIT = 20000
const translationCache: Record<string, Map<string, string>> = {}

/**
 * 界面文案翻译（DOM 翻译器对每个文本节点都会调用）。
 * 结果只取决于语言和输入文本，按语言缓存；没有可翻译字符的文本直接返回。
 */
export function translateLegacy(value: string): string {
  // `legacy: false` exposes the global locale as a WritableComputedRef.
  // Reading the ref object itself makes every locale comparison fail and
  // prevents legacy template text from following the selected language.
  const locale = i18n.global.locale.value
  // 中文界面：只翻译漏出来的纯英文文案；已含中文的文本是按中文写的，
  // 其中的英文（快捷键 Enter、API Key、${变量}、路径等）是有意保留的，不能替换。
  // 英文界面：只翻译含中文的文本。
  if (locale === 'zh-CN' ? !LATIN.test(value) || CJK.test(value) : !CJK.test(value)) return value
  const cache = (translationCache[locale] ||= new Map())
  const cached = cache.get(value)
  if (cached !== undefined) return cached
  // 前缀翻译后剩余部分可能还要再译一轮（如“已取消置顶”）；重复到结果稳定，
  // 保证同一文本再翻译一次不会变化（DOM 翻译器依赖这一点避免反复改写）
  let translated = translateUncached(value, locale)
  for (let round = 0; round < 3; round++) {
    const next = translateUncached(translated, locale)
    if (next === translated) break
    translated = next
  }
  if (cache.size >= CACHE_LIMIT) cache.clear()
  cache.set(value, translated)
  return translated
}

function translateUncached(value: string, locale: string): string {
  if (locale === 'zh-CN') {
    if (runtimeReverseOverrides[value]) return runtimeReverseOverrides[value]
    if (reverseTranslations[value]) return reverseTranslations[value]
    const entry = reverseEntries.find(([en]) => value.startsWith(en))
    if (entry) {
      return replaceRuntimeUnits(
        replaceKnownSegments(joinTranslatedPrefix(entry[1], value.slice(entry[0].length)), forwardSegments),
        'en-US'
      )
    }
    return replaceKnownSegments(value, reverseSegments)
  }
  const runtimeValue = runtimeOverrides[value]
  if (runtimeValue) return runtimeValue
  const templated = translateTemplate(value, templateEntries)
  if (templated) return templated
  const runtimeEntry = Object.entries(runtimeOverrides)
    .sort(([a], [b]) => b.length - a.length)
    .find(([zh]) => value.startsWith(zh))
  if (runtimeEntry) {
    const remainder = value.slice(runtimeEntry[0].length)
    return replaceRuntimeUnits(
      replaceKnownSegments(joinTranslatedPrefix(runtimeEntry[1], remainder), forwardSegments),
      'en-US'
    )
  }
  const spacedTemplated = translateSpacedTemplate(value)
  if (spacedTemplated) return spacedTemplated
  if (translations[value as keyof typeof translations]) {
    return translations[value as keyof typeof translations]
  }
  const entry = translationEntries.find(([zh]) => value.startsWith(zh))
  if (entry) {
    return replaceRuntimeUnits(
      replaceKnownSegments(joinTranslatedPrefix(entry[1], value.slice(entry[0].length)), forwardSegments),
      'en-US'
    )
  }
  return replaceRuntimeUnits(replaceKnownSegments(value, forwardSegments), 'en-US')
}
