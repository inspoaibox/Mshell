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

function replaceKnownSegments(value: string, entries: Array<[string, string]>): string {
  if (!value) return value
  const usable = entries.filter(([key]) => key.length >= 2)
  if (!usable.length) return value
  const pattern = new RegExp(usable.map(([key]) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g')
  return value.replace(pattern, (match) => usable.find(([key]) => key === match)?.[1] || match)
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
        ? replaceKnownSegments(captured, Object.entries(runtimeOverrides).concat(translationEntries))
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

export function translateLegacy(value: string): string {
  // `legacy: false` exposes the global locale as a WritableComputedRef.
  // Reading the ref object itself makes every locale comparison fail and
  // prevents legacy template text from following the selected language.
  const locale = i18n.global.locale.value
  if (locale === 'zh-CN') {
    if (runtimeReverseOverrides[value]) return runtimeReverseOverrides[value]
    if (reverseTranslations[value]) return reverseTranslations[value]
    const entry = reverseEntries.find(([en]) => value.startsWith(en))
    if (entry) {
      return replaceRuntimeUnits(
        replaceKnownSegments(joinTranslatedPrefix(entry[1], value.slice(entry[0].length)), Object.entries(runtimeOverrides).concat(translationEntries)),
        'en-US'
      )
    }
    return replaceKnownSegments(value, Object.entries(runtimeReverseOverrides).concat(reverseEntries))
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
      replaceKnownSegments(joinTranslatedPrefix(runtimeEntry[1], remainder), Object.entries(runtimeOverrides).concat(translationEntries)),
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
      replaceKnownSegments(joinTranslatedPrefix(entry[1], value.slice(entry[0].length)), Object.entries(runtimeOverrides).concat(translationEntries)),
      'en-US'
    )
  }
  return replaceRuntimeUnits(replaceKnownSegments(value, Object.entries(runtimeOverrides).concat(translationEntries)), 'en-US')
}
