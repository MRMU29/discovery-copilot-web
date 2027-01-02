// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { resetDb } from '@/db/db'
import { buildReportTemplateContent, reportTemplateOptions } from '@/components/plugins/report-template-options'
import { promptTemplateOptions } from '@/components/plugins/prompt-template-options'
import { resolveWidgetsForSlot } from '@/components/plugins/widget-options'
import type { PromptTask } from '@/schemas/plugin'
import type { Report } from '@/schemas/entities'
import {
  ensurePluginsReady,
  getPluginConfig,
  getPluginRegistry,
  runPluginHook,
  setPluginConfig,
  setPluginEnabled,
} from '@/services/plugins'
import {
  exportReportText,
  productionReportTextExportAdapters,
  type ReportTextExportTokens,
} from '@/services/report-export'

const pluginExportReport: Report = {
  id: 'report-1',
  projectId: 'project-1',
  title: '报告',
  content: '# 标题\n正文',
  generatedAt: '2026-10-04T08:00:00.000Z',
  generatedSections: [],
  createdAt: '2026-10-04T08:00:00.000Z',
  updatedAt: '2026-10-04T08:00:00.000Z',
}

const pluginExportTokens: ReportTextExportTokens = {
  redact: { email: '[EMAIL]', phone: '[PHONE]', url: '[URL]' },
  tocHeading: '目录',
  unnamedProject: '未命名项目',
}

async function exportWithPlugins(format: 'html' | 'md' | 'json') {
  const downloads: { filename: string; content: string; mime: string }[] = []
  await exportReportText(
    {
      report: pluginExportReport,
      projectName: '自动对账助手',
      format,
      switches: { watermark: false, redact: false, toc: false },
      tokens: pluginExportTokens,
    },
    {
      ...productionReportTextExportAdapters,
      loadLogo: async () => null,
      download: (filename, content, mime) => {
        downloads.push({ filename, content, mime })
      },
    },
  )
  const download = downloads[0]
  if (!download) throw new Error('text export did not download')
  return download
}

function markdownBody(content: string): string {
  const marker = '\n\n---\n\n'
  const index = content.indexOf(marker)
  return index >= 0 ? content.slice(index + marker.length) : content
}

beforeEach(async () => {
  await resetDb()
})

describe('内置 Tier A 试点（P5）', () => {
  it('插件快照列出 5 个内置插件（builtin、不可导出/卸载）且贡献计数正确', async () => {
    await ensurePluginsReady()
    const plugins = getPluginRegistry().getSnapshot().plugins
    expect(plugins.map((p) => p.id)).toEqual([
      'export-watermark',
      'evidence-coverage-widget',
      'writing-style-rules',
      'report-template-pack',
      'evidence-first-prompts',
    ])
    for (const plugin of plugins) {
      expect(plugin.tier).toBe('builtin')
      expect(plugin.status).toBe('active')
      expect(plugin.integrity).toBe('builtin')
    }
    expect(plugins[1]?.contributionCounts.panelWidgets).toBe(1)
    expect(plugins[3]?.contributionCounts.reportTemplates).toBe(3)
    expect(plugins[4]?.contributionCounts.prompts).toBe(5)
  })

  it('report:before-export 经 exportReportText：HTML/Markdown 追加页脚，JSON 不受影响；可配置；停用后无残留监听', async () => {
    const md = await exportWithPlugins('md')
    expect(markdownBody(md.content)).toBe('# 标题\n正文\n\n---\n\n由 Discovery Copilot 导出 · 本地优先\n')
    const html = await exportWithPlugins('html')
    expect(html.content).toContain('由 Discovery Copilot 导出 · 本地优先</p>')
    const json = await exportWithPlugins('json')
    expect((JSON.parse(json.content) as { report: { content: string } }).report.content).toBe(
      pluginExportReport.content,
    )

    await setPluginConfig('export-watermark', { footerText: '内部资料 · 请勿外传' })
    expect(await getPluginConfig('export-watermark')).toEqual({ footerText: '内部资料 · 请勿外传' })
    const custom = await exportWithPlugins('md')
    expect(custom.content).toContain('内部资料 · 请勿外传')
    expect(custom.content).not.toContain('本地优先')

    await setPluginConfig('export-watermark', { footerText: '' })
    const empty = await exportWithPlugins('md')
    expect(markdownBody(empty.content)).toBe('# 标题\n正文\n')
    expect(empty.content).not.toContain('本地优先')

    await setPluginConfig('export-watermark', { footerText: 'X' })
    await setPluginEnabled('export-watermark', false)
    const disabled = await exportWithPlugins('md')
    expect(markdownBody(disabled.content)).toBe('# 标题\n正文\n')
    expect(disabled.content).toBe(empty.content)
    await ensurePluginsReady()
    expect(getPluginRegistry().getSnapshot().plugins.find((p) => p.id === 'export-watermark')?.status).toBe('disabled')

    await setPluginEnabled('export-watermark', true)
    const enabled = await exportWithPlugins('md')
    expect(markdownBody(enabled.content).endsWith('X\n')).toBe(true)
  })

  it('每次 hydrae 重复启停不累积监听：一次调用只追加一次页脚', async () => {
    await ensurePluginsReady()
    await ensurePluginsReady()
    const out = await exportWithPlugins('md')
    expect(out.content.match(/本地优先/g)).toHaveLength(1)
  })

  it('evidence-coverage-widget：project.overview 槽位对 UI 可见，停用后消失', async () => {
    await ensurePluginsReady()
    const widgets = resolveWidgetsForSlot(getPluginRegistry().getSnapshot(), 'project.overview', 'zh-Hans')
    expect(widgets.map((w) => w.ref)).toEqual(['plugin:evidence-coverage-widget:evidence-coverage'])
    expect(widgets[0]?.title).toBe('证据覆盖率')
    await setPluginEnabled('evidence-coverage-widget', false)
    expect(resolveWidgetsForSlot(getPluginRegistry().getSnapshot(), 'project.overview', 'zh-Hans')).toEqual([])
  })

  it('writing-style-rules：默认启用但空配置零影响；规则前置且不改 task/options；清空/停用恢复原样', async () => {
    await ensurePluginsReady()
    const base = {
      task: 'identify-assumptions' as const,
      instruction: '原始指令 X',
      options: { tone: 'concise', detail: 'short' },
    }
    expect(await runPluginHook('ai:before-run', base)).toEqual(base)

    await setPluginConfig('writing-style-rules', { terms: '统一用「用户」 / 避免「客户」', style: '短句优先' })
    const withRules = await runPluginHook('ai:before-run', base)
    expect(withRules.instruction.endsWith('\n\n原始指令 X')).toBe(true)
    expect(withRules.instruction.startsWith('【术语与文风规则】')).toBe(true)
    expect(withRules.instruction.indexOf('术语清单：')).toBeLessThan(withRules.instruction.indexOf('文风清单：'))
    expect(withRules.instruction).toContain('统一用「用户」 / 避免「客户」')
    expect(withRules.instruction).toContain('短句优先')
    expect(withRules.task).toBe('identify-assumptions')
    expect(withRules.options).toEqual({ tone: 'concise', detail: 'short' })
    expect('inputBlock' in withRules).toBe(false)

    await setPluginConfig('writing-style-rules', { terms: '仅保留术语项', style: '' })
    const updated = await runPluginHook('ai:before-run', base)
    expect(updated.instruction).toContain('术语清单：\n仅保留术语项')
    expect(updated.instruction).not.toContain('文风清单：')
    expect(updated.instruction).not.toContain('短句优先')

    await setPluginConfig('writing-style-rules', { terms: '', style: '' })
    expect(await runPluginHook('ai:before-run', base)).toEqual(base)

    await setPluginConfig('writing-style-rules', { terms: '术语', style: '文风' })
    await setPluginEnabled('writing-style-rules', false)
    expect(await runPluginHook('ai:before-run', base)).toEqual(base)

    await setPluginEnabled('writing-style-rules', true)
    const restored = await runPluginHook('ai:before-run', base)
    expect(restored.instruction.startsWith('【术语与文风规则】')).toBe(true)
  })

  it('report-template-pack：3 个模板、zh-Hans/en 标题与小节、骨架 4–5 个 ##、停用后消失', async () => {
    await ensurePluginsReady()
    const zhTemplates = reportTemplateOptions(getPluginRegistry().getSnapshot(), 'zh-Hans').filter((tpl) =>
      tpl.ref.startsWith('plugin:report-template-pack:'),
    )
    expect(zhTemplates.map((tpl) => tpl.ref)).toEqual([
      'plugin:report-template-pack:decision-review',
      'plugin:report-template-pack:experiment-retro',
      'plugin:report-template-pack:one-page-brief',
    ])
    expect(zhTemplates.map((tpl) => tpl.title)).toEqual(['决策评审', '实验复盘', '一页纸摘要'])
    expect(zhTemplates[0]?.sections.map((section) => section.heading)).toEqual([
      '背景与决策问题',
      '备选方案与取舍',
      '证据与假设状态',
      '决策结论',
      '复审条件',
    ])
    expect(zhTemplates[1]?.sections.map((section) => section.heading)).toEqual([
      '实验目标与假设',
      '方法与样本',
      '结果与证据强度',
      '与预期偏差',
      '下一步决策',
    ])
    expect(zhTemplates[2]?.sections.map((section) => section.heading)).toEqual([
      '一句话结论',
      '关键证据',
      '仍然未知',
      '建议下一步',
    ])
    for (const tpl of zhTemplates) {
      expect(tpl.sections.length).toBeGreaterThanOrEqual(4)
      expect(tpl.sections.length).toBeLessThanOrEqual(5)
      const skeleton = buildReportTemplateContent({ sections: tpl.sections })
      const headings = skeleton.split('\n').filter((line) => line.startsWith('## '))
      expect(headings).toHaveLength(tpl.sections.length)
      for (const section of tpl.sections) {
        expect(skeleton).toContain(`## ${section.heading}\n\n`)
      }
    }

    const en = reportTemplateOptions(getPluginRegistry().getSnapshot(), 'en').filter((tpl) =>
      tpl.ref.startsWith('plugin:report-template-pack:'),
    )
    expect(en.map((tpl) => tpl.title)).toEqual(['Decision review', 'Experiment retro', 'One-page brief'])
    expect(en[0]?.sections[0]?.heading).toBe('Background and decision question')
    expect(en[2]?.sections.map((section) => section.heading)).toEqual([
      'One-line conclusion',
      'Key evidence',
      'Still unknown',
      'Recommended next step',
    ])

    expect(zhTemplates.find((tpl) => tpl.ref === 'plugin:report-template-pack:decision-review')).toMatchObject({
      title: '决策评审',
    })

    await setPluginEnabled('report-template-pack', false)
    const disabledTemplates = reportTemplateOptions(getPluginRegistry().getSnapshot(), 'zh-Hans').filter((tpl) =>
      tpl.ref.includes('report-template-pack'),
    )
    expect(disabledTemplates).toEqual([])

    await setPluginEnabled('report-template-pack', true)
    expect(
      reportTemplateOptions(getPluginRegistry().getSnapshot(), 'zh-Hans').filter((tpl) =>
        tpl.ref.includes('report-template-pack'),
      ),
    ).toHaveLength(3)
  })

  it('evidence-first-prompts：5 个模板映射 4 个任务，zh-Hans/en 标题可切换，停用后全部消失', async () => {
    await ensurePluginsReady()
    const byTask = (task: PromptTask, locale: 'zh-Hans' | 'en' = 'zh-Hans') =>
      promptTemplateOptions(getPluginRegistry().getSnapshot(), task, locale).filter(
        (prompt) => prompt.pluginId === 'evidence-first-prompts',
      )

    expect(byTask('identify-assumptions').map((p) => p.template.tplId)).toEqual([
      'red-team',
      'behavioral-signals',
    ])
    expect(byTask('design-experiments').map((p) => p.template.tplId)).toEqual(['cheapest-evidence'])
    expect(byTask('generate-report').map((p) => p.template.tplId)).toEqual(['evidence-ledger'])
    expect(byTask('summarize-source').map((p) => p.template.tplId)).toEqual(['quote-grounded'])

    const all = [
      ...byTask('identify-assumptions'),
      ...byTask('design-experiments'),
      ...byTask('generate-report'),
      ...byTask('summarize-source'),
    ]
    expect(all).toHaveLength(5)
    for (const prompt of all) {
      expect(prompt.template.version).toBe('1.0.0')
      expect(prompt.instruction).toContain('{{language}}')
      expect(prompt.instruction).toContain('{{tone}}')
      expect(prompt.instruction).toContain('{{detail}}')
      expect(prompt.instruction).not.toMatch(/\{\{(?!language\}\}|tone\}\}|detail\}\})/)
    }
    expect(byTask('identify-assumptions').map((p) => p.title)).toEqual(['反方审查', '行为信号导向'])
    expect(byTask('design-experiments')[0]?.title).toBe('最低成本证据实验')
    expect(byTask('generate-report')[0]?.title).toBe('证据台账式报告')
    expect(byTask('summarize-source')[0]?.title).toBe('逐字引用摘要')

    expect(byTask('identify-assumptions', 'en').map((p) => p.title)).toEqual([
      'Red-team review',
      'Behavioral signals',
    ])
    expect(byTask('design-experiments', 'en')[0]?.title).toBe('Cheapest evidence experiment')
    expect(byTask('generate-report', 'en')[0]?.title).toBe('Evidence-ledger report')
    expect(byTask('summarize-source', 'en')[0]?.title).toBe('Quote-grounded summary')

    await setPluginEnabled('evidence-first-prompts', false)
    for (const task of ['identify-assumptions', 'design-experiments', 'generate-report', 'summarize-source'] as const) {
      expect(byTask(task)).toEqual([])
    }

    await setPluginEnabled('evidence-first-prompts', true)
    expect(byTask('design-experiments')).toHaveLength(1)
  })
})
