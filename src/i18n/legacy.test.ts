import { afterEach, describe, expect, it } from 'vitest'
import i18n from './index'
import { translateLegacy } from './legacy'
import translations from './template-translations.json'

describe('legacy template translation', () => {
  afterEach(() => {
    i18n.global.locale.value = 'zh-CN'
  })

  it('follows the global composition locale when translating static UI text', () => {
    i18n.global.locale.value = 'en-US'
    expect(translateLegacy('保存设置')).toBe('Save settings')
    expect(translateLegacy('设置')).toBe('Settings')
    expect(translateLegacy('关于')).toBe('About')
    expect(translateLegacy('自定义非商用许可')).toBe('Custom non-commercial license')

    i18n.global.locale.value = 'zh-CN'
    expect(translateLegacy('Save settings')).toBe('保存设置')
    expect(translateLegacy('Settings')).toBe('设置')
    expect(translateLegacy('About')).toBe('关于')
    expect(translateLegacy('Custom non-commercial license')).toBe('自定义非商用许可')
  })

  it('translates runtime status text with changing numbers', () => {
    i18n.global.locale.value = 'en-US'
    expect(translateLegacy('已选择 3 个项目')).toBe('Selected 3 items')
    expect(translateLegacy('每 7 分钟')).toBe('Every 7 minutes')
    expect(translateLegacy('正在重连... (1/3)')).toBe('Reconnecting... (1/3)')
    expect(translateLegacy('执行历史 - Backup')).toBe('Execution History - Backup')
  })

  it('does not leave Chinese in common dynamic tool messages', () => {
    i18n.global.locale.value = 'en-US'
    const samples = [
      '即将导入 3 个密钥文件，密钥名称将自动从文件名识别。是否继续？',
      '成功导入 2 个密钥',
      '导入完成：成功 2 个，失败 1 个',
      'IPMI 连接失败：timeout',
      '已添加 4 个变量',
      '将压缩 2 个项目',
      '正在重连... (1/3)',
      '检测失败或连接已变化，请重新检测后操作。',
      '执行历史 - Daily backup',
      '每 15 分钟',
      '1 小时',
      '已跳过 3 个无法安全保存到本地的文件',
      '有 2 个未完成的传输，可以在传输队列中恢复',
      '读取 IPMI 状态失败',
      '模型获取成功',
      '设置失败: invalid value',
      '确认删除本地数据',
      '数据已从云端下载并应用'
    ]
    for (const sample of samples) expect(translateLegacy(sample)).not.toMatch(/[\u4e00-\u9fff]/)
  })

  it('produces stable translations that do not change when applied again', () => {
    // 代码表达式形式的词条（含 ? :）不会作为文本出现在界面上，跳过
    const values = Object.entries(translations)
      .flat()
      .filter((value) => !/\?.*:/.test(value))
    for (const locale of ['zh-CN', 'en-US'] as const) {
      i18n.global.locale.value = locale
      const unstable = values.filter((value) => {
        const once = translateLegacy(value)
        return translateLegacy(once) !== once
      })
      expect(unstable, locale).toEqual([])
    }
  })

  it('replaces English words only as whole words in Chinese mode', () => {
    i18n.global.locale.value = 'zh-CN'
    expect(translateLegacy('isExpanded')).not.toContain('和')
    expect(translateLegacy('瑞典 (Sweden)')).toBe('瑞典 (Sweden)')
  })
})
