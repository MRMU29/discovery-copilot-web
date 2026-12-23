import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { resetDb } from '@/db/db'
import { buildReportTemplateContent } from '@/components/plugins/report-template-options'
import { setLocale } from '@/lib/i18n'
import {
  getPluginConfig,
  getPluginSnapshot,
  reloadPlugins,
  resolvePluginPrompts,
  resolvePluginReportTemplate,
  resolvePluginReportTemplates,
  resolvePluginWidgets,
  runPluginHook,
  setPluginConfig,
  setPluginEnabled,
} from '@/services/plugins'

beforeEach(async () => {
  await resetDb()
})

describe('内置 Tier A 试点（P5）', () => {
  it('插件快照列出 5 个内置插件（builtin、不可导出/卸载）且贡献计数正确', async () => {
    await reloadPlugins()
    const plugins = getPluginSnapshot().plugins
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

  it('report:before-export：HTML/Markdown 追加页脚，JSON 不受影响；可配置；停用后无残留监听', async () => {
    const base = { content: '# 标题\n正文', title: '报告' }
    const md = await runPluginHook('report:before-export', { ...base, format: 'md' })
    expect(md.content).toBe('# 标题\n正文\n\n---\n\n由 Discovery Copilot 导出 · 本地优先\n')
    const html = await runPluginHook('report:before-export', { ...base, format: 'html' })
    expect(html.content).toContain('由 Discovery Copilot 导出 · 本地优先')
    const json = await runPluginHook('report:before-export', { ...base, format: 'json' })
    expect(json.content).toBe(base.content)

    await setPluginConfig('export-watermark', { footerText: '内部资料 · 请勿外传' })
    expect(await getPluginConfig('export-watermark')).toEqual({ footerText: '内部资料 · 请勿外传' })
    const custom = await runPluginHook('report:before-export', { ...base, format: 'md' })
    expect(custom.content).toContain('内部资料 · 请勿外传')
    expect(custom.content).not.toContain('本地优先')

    await setPluginConfig('export-watermark', { footerText: '' })
    const empty = await runPluginHook('report:before-export', { ...base, format: 'md' })
    expect(empty.content).toBe(base.content)

    await setPluginConfig('export-watermark', { footerText: 'X' })
    await setPluginEnabled('export-watermark', false)
    const disabled = await runPluginHook('report:before-export', { ...base, format: 'md' })
    expect(disabled.content).toBe(base.content)
    expect(disabled).toEqual({ ...base, format: 'md' })

    await reloadPlugins()
    expect(getPluginSnapshot().plugins.find((p) => p.id === 'export-watermark')?.status).toBe('disabled')

    await setPluginEnabled('export-watermark', true)
    const enabled = await runPluginHook('report:before-export', { ...base, format: 'md' })
    expect(enabled.content.endsWith('X\n')).toBe(true)
  })

  it('每次 hydrae 重复启停不累积监听：一次调用只追加一次页脚', async () => {
    await reloadPlugins()
    await reloadPlugins()
    const out = await runPluginHook('report:before-export', { content: 'A', title: 'T', format: 'md' })
    expect(out.content.match(/本地优先/g)).toHaveLength(1)
  })

  it('evidence-coverage-widget：project.overview 槽位出现，停用后消失', async () => {
    const widgets = await resolvePluginWidgets('project.overview')
    expect(widgets.map((w) => w.ref)).toEqual(['plugin:evidence-coverage-widget:evidence-coverage'])
    expect(widgets[0]?.title).toBe('证据覆盖率')
    await setPluginEnabled('evidence-coverage-widget', false)
    expect(await resolvePluginWidgets('project.overview')).toEqual([])
  })

  it('writing-style-rules：默认启用但空配置零影响；规则前置且不改 task/options；清空/停用恢复原样', async () => {
    await reloadPlugins()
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
    await reloadPlugins()
    const templates = (await resolvePluginReportTemplates()).filter((tpl) =>
      tpl.ref.startsWith('plugin:report-template-pack:'),
    )
    expect(templates.map((tpl) => tpl.ref)).toEqual([
      'plugin:report-template-pack:decision-review',
      'plugin:report-template-pack:experiment-retro',
      'plugin:report-template-pack:one-page-brief',
    ])
    expect(templates.map((tpl) => tpl.title)).toEqual(['决策评审', '实验复盘', '一页纸摘要'])
    expect(templates[0]?.sections.map((section) => section.heading)).toEqual([
      '背景与决策问题',
      '备选方案与取舍',
      '证据与假设状态',
      '决策结论',
      '复审条件',
    ])
    expect(templates[1]?.sections.map((section) => section.heading)).toEqual([
      '实验目标与假设',
      '方法与样本',
      '结果与证据强度',
      '与预期偏差',
      '下一步决策',
    ])
    expect(templates[2]?.sections.map((section) => section.heading)).toEqual([
      '一句话结论',
      '关键证据',
      '仍然未知',
      '建议下一步',
    ])
    for (const tpl of templates) {
      expect(tpl.sections.length).toBeGreaterThanOrEqual(4)
      expect(tpl.sections.length).toBeLessThanOrEqual(5)
      const skeleton = buildReportTemplateContent({ sections: tpl.sections })
      const headings = skeleton.split('\n').filter((line) => line.startsWith('## '))
      expect(headings).toHaveLength(tpl.sections.length)
      for (const section of tpl.sections) {
        expect(skeleton).toContain(`## ${section.heading}\n\n`)
      }
    }

    try {
      await setLocale('en')
      const en = (await resolvePluginReportTemplates()).filter((tpl) =>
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
    } finally {
      await setLocale('zh-Hans')
    }

    expect(await resolvePluginReportTemplate('plugin:report-template-pack:decision-review')).toMatchObject({
      title: '决策评审',
    })

    await setPluginEnabled('report-template-pack', false)
    expect(
      (await resolvePluginReportTemplates()).filter((tpl) => tpl.ref.includes('report-template-pack')),
    ).toEqual([])
    expect(await resolvePluginReportTemplate('plugin:report-template-pack:decision-review')).toBeUndefined()

    await setPluginEnabled('report-template-pack', true)
    expect(
      (await resolvePluginReportTemplates()).filter((tpl) => tpl.ref.includes('report-template-pack')),
    ).toHaveLength(3)
  })

  it('evidence-first-prompts：5 个模板映射 4 个任务，zh-Hans/en 标题可切换，停用后全部消失', async () => {
    await reloadPlugins()
    const byTask = async (task: string) =>
      (await resolvePluginPrompts(task as never)).filter((p) => p.pluginId === 'evidence-first-prompts')

    try {
      expect((await byTask('identify-assumptions')).map((p) => p.tplId)).toEqual([
        'red-team',
        'behavioral-signals',
      ])
      expect((await byTask('design-experiments')).map((p) => p.tplId)).toEqual(['cheapest-evidence'])
      expect((await byTask('generate-report')).map((p) => p.tplId)).toEqual(['evidence-ledger'])
      expect((await byTask('summarize-source')).map((p) => p.tplId)).toEqual(['quote-grounded'])

      const all = [
        ...(await byTask('identify-assumptions')),
        ...(await byTask('design-experiments')),
        ...(await byTask('generate-report')),
        ...(await byTask('summarize-source')),
      ]
      expect(all).toHaveLength(5)
      for (const prompt of all) {
        expect(prompt.version).toBe('1.0.0')
        expect(prompt.instruction).toContain('{{language}}')
        expect(prompt.instruction).toContain('{{tone}}')
        expect(prompt.instruction).toContain('{{detail}}')
        expect(prompt.instruction).not.toMatch(/\{\{(?!language\}\}|tone\}\}|detail\}\})/)
      }
      expect((await byTask('identify-assumptions')).map((p) => p.title)).toEqual(['反方审查', '行为信号导向'])
      expect((await byTask('design-experiments'))[0]?.title).toBe('最低成本证据实验')
      expect((await byTask('generate-report'))[0]?.title).toBe('证据台账式报告')
      expect((await byTask('summarize-source'))[0]?.title).toBe('逐字引用摘要')

      await setLocale('en')
      expect((await byTask('identify-assumptions')).map((p) => p.title)).toEqual([
        'Red-team review',
        'Behavioral signals',
      ])
      expect((await byTask('design-experiments'))[0]?.title).toBe('Cheapest evidence experiment')
      expect((await byTask('generate-report'))[0]?.title).toBe('Evidence-ledger report')
      expect((await byTask('summarize-source'))[0]?.title).toBe('Quote-grounded summary')
    } finally {
      await setLocale('zh-Hans')
    }

    await setPluginEnabled('evidence-first-prompts', false)
    for (const task of ['identify-assumptions', 'design-experiments', 'generate-report', 'summarize-source']) {
      expect(await byTask(task)).toEqual([])
    }

    await setPluginEnabled('evidence-first-prompts', true)
    expect(await byTask('design-experiments')).toHaveLength(1)
  })
})
