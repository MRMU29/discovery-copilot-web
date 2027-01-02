import { describe, expect, it } from 'vitest'
import {
  buildExperimentPrompt,
  buildIdentifyPrompt,
  buildReportPrompt,
  buildSourceSummaryPrompt,
} from '@/ai/prompts/builders'
import { HOST_OUTPUT_CONTRACTS } from '@/ai/prompts/output-contract'
import { evidenceFirstPromptsPlugin } from '@/plugins/bundled/evidence-first-prompts'
import { reportTemplatePackPlugin } from '@/plugins/bundled/report-template-pack'
import { composeWritingRules, writingStyleRulesPlugin } from '@/plugins/bundled/writing-style-rules'
import { validatePluginPackage } from '@/plugins/validate'
import { APP_VERSION } from './helpers'

describe('writing-style-rules：纯函数 composeWritingRules', () => {
  it('两项为空或只有空白时返回空串', () => {
    expect(composeWritingRules({})).toBe('')
    expect(composeWritingRules({ terms: '   ', style: '\n\t' })).toBe('')
    expect(composeWritingRules({ terms: undefined, style: undefined })).toBe('')
  })

  it('仅 terms：包含说明与术语清单，不出现文风清单', () => {
    const out = composeWritingRules({ terms: '统一用「用户」 / 避免用「客户」' })
    expect(out).toContain('术语与文风规则')
    expect(out).toContain('术语清单：')
    expect(out).toContain('统一用「用户」 / 避免用「客户」')
    expect(out).not.toContain('文风清单：')
  })

  it('仅 style：包含说明与文风清单，不出现术语清单', () => {
    const out = composeWritingRules({ style: '短句优先，不使用营销套话' })
    expect(out).toContain('术语与文风规则')
    expect(out).toContain('文风清单：')
    expect(out).toContain('短句优先，不使用营销套话')
    expect(out).not.toContain('术语清单：')
  })

  it('两者都有：按术语 -> 文风顺序都包含，并去除首尾空白', () => {
    const out = composeWritingRules({ terms: '  A / B  ', style: '  口语化  ' })
    expect(out).toContain('术语清单：\nA / B')
    expect(out).toContain('文风清单：\n口语化')
    expect(out.indexOf('术语清单：')).toBeLessThan(out.indexOf('文风清单：'))
  })
})

describe('writing-style-rules：bundled manifest', () => {
  it('通过 bundled 校验（允许 configSchema/settings，默认配置为空）', () => {
    const manifest = writingStyleRulesPlugin.manifest
    expect(manifest.id).toBe('writing-style-rules')
    expect(manifest.enabledByDefault).toBe(true)
    expect(manifest.capabilities).toEqual([])
    expect(manifest.contributes).toEqual({})
    expect(manifest.configSchema?.terms).toMatchObject({ type: 'string', maxLength: 500, default: '' })
    expect(manifest.configSchema?.style).toMatchObject({ type: 'string', maxLength: 500, default: '' })
    const result = validatePluginPackage(JSON.stringify(manifest), {
      appVersion: APP_VERSION,
      bundledIds: [],
      installed: [],
      tier: 'bundled',
    })
    expect(result.problems).toEqual([])
    expect(result.ok).toBe(true)
  })
})

describe('report-template-pack：bundled manifest', () => {
  const ctx = {
    appVersion: APP_VERSION,
    bundledIds: [],
    installed: [],
    tier: 'bundled' as const,
  }

  it('通过 bundled 校验，3 个模板各 4–5 节且全部使用 $key', () => {
    const manifest = reportTemplatePackPlugin.manifest
    expect(manifest.id).toBe('report-template-pack')
    expect(manifest.capabilities).toEqual(['report.template', 'i18n'])
    const templates = manifest.contributes?.reportTemplates ?? []
    expect(templates.map((tpl) => tpl.id)).toEqual(['decision-review', 'experiment-retro', 'one-page-brief'])
    for (const tpl of templates) {
      expect(tpl.sections.length).toBeGreaterThanOrEqual(4)
      expect(tpl.sections.length).toBeLessThanOrEqual(5)
      expect(tpl.title.startsWith('$')).toBe(true)
      expect((tpl.description ?? '').startsWith('$')).toBe(true)
      for (const section of tpl.sections) {
        expect(section.heading.startsWith('$')).toBe(true)
        expect(section.hint?.startsWith('$')).toBe(true)
      }
    }
    const result = validatePluginPackage(JSON.stringify(manifest), ctx)
    expect(result.problems).toEqual([])
    expect(result.ok).toBe(true)
  })

  it('所有 $key 在 zh-Hans 与 en 中都有词条', () => {
    const manifest = reportTemplatePackPlugin.manifest
    const contributes = manifest.contributes ?? {}
    const i18n = contributes.i18n ?? {}
    const dicts = [i18n['zh-Hans'] ?? {}, i18n.en ?? {}]
    const refs = new Set<string>()
    for (const tpl of contributes.reportTemplates ?? []) {
      refs.add(tpl.title.slice(1))
      refs.add((tpl.description ?? '').slice(1))
      for (const section of tpl.sections) {
        refs.add(section.heading.slice(1))
        if (section.hint) refs.add(section.hint.slice(1))
      }
    }
    for (const ref of refs) {
      for (const dict of dicts) expect(dict[ref]).toBeTruthy()
    }
  })
})

describe('evidence-first-prompts：bundled manifest 与四个 builder', () => {
  const ctx = {
    appVersion: APP_VERSION,
    bundledIds: [],
    installed: [],
    tier: 'bundled' as const,
  }

  it('通过 bundled 校验，5 个模板映射任务且只含三个合法占位符，$key 在双语中齐全', () => {
    const manifest = evidenceFirstPromptsPlugin.manifest
    expect(manifest.id).toBe('evidence-first-prompts')
    expect(manifest.capabilities).toEqual(['ai.prompt', 'i18n'])
    const prompts = manifest.contributes?.prompts ?? []
    expect(prompts.map((p) => `${p.task}:${p.id}`)).toEqual([
      'identify-assumptions:red-team',
      'identify-assumptions:behavioral-signals',
      'design-experiments:cheapest-evidence',
      'generate-report:evidence-ledger',
      'summarize-source:quote-grounded',
    ])
    for (const prompt of prompts) {
      expect(prompt.version).toBe('1.0.0')
      const placeholders = prompt.instruction.match(/\{\{[^}]+\}\}/g) ?? []
      expect(new Set(placeholders)).toEqual(new Set(['{{language}}', '{{tone}}', '{{detail}}']))
      const expectedCount = prompt.instruction.split('{{language}}').length - 1
      expect(prompt.instruction.split('{{tone}}').length - 1).toBe(expectedCount)
      expect(prompt.instruction.split('{{detail}}').length - 1).toBe(expectedCount)
    }
    const result = validatePluginPackage(JSON.stringify(manifest), ctx)
    expect(result.problems).toEqual([])
    expect(result.ok).toBe(true)

    const i18n = manifest.contributes?.i18n ?? {}
    const dicts = [i18n['zh-Hans'] ?? {}, i18n.en ?? {}]
    for (const prompt of prompts) {
      expect(prompt.title.startsWith('$')).toBe(true)
      expect((prompt.description ?? '').startsWith('$')).toBe(true)
      for (const ref of [prompt.title.slice(1), (prompt.description ?? '').slice(1)]) {
        for (const dict of dicts) expect(dict[ref]).toBeTruthy()
      }
    }
  })

  it('4 个 builder 的插件路径带宿主契约，id/version 指向 plugin 命名空间', () => {
    const prompts = evidenceFirstPromptsPlugin.manifest.contributes?.prompts ?? []
    const templates = prompts.map((prompt) => ({
      pluginId: 'evidence-first-prompts',
      tplId: prompt.id,
      version: prompt.version,
      task: prompt.task,
      title: prompt.title,
      description: prompt.description ?? '',
      instruction: prompt.instruction,
    }))
    const identify = templates.filter((t) => t.task === 'identify-assumptions')
    const experiment = templates.find((t) => t.task === 'design-experiments')!
    const report = templates.find((t) => t.task === 'generate-report')!
    const summary = templates.find((t) => t.task === 'summarize-source')!
    const assumption = { statement: '测试假设', type: 'value', impact: 4, risk: 4, confidence: null }

    for (const template of identify) {
      const built = buildIdentifyPrompt({ context: '上下文' }, undefined, template)
      expect(built.id).toBe(`plugin:evidence-first-prompts:${template.tplId}`)
      expect(built.version).toBe('1.0.0')
      expect(built.instruction).toContain(HOST_OUTPUT_CONTRACTS['identify-assumptions'])
    }
    const expBuilt = buildExperimentPrompt({ projectName: 'P', assumption, context: '上下文' }, undefined, experiment)
    expect(expBuilt.id).toBe('plugin:evidence-first-prompts:cheapest-evidence')
    expect(expBuilt.version).toBe('1.0.0')
    expect(expBuilt.instruction).toContain(HOST_OUTPUT_CONTRACTS['design-experiments'])

    const repBuilt = buildReportPrompt({ projectName: 'P', context: '上下文' }, undefined, report)
    expect(repBuilt.id).toBe('plugin:evidence-first-prompts:evidence-ledger')
    expect(repBuilt.version).toBe('1.0.0')
    expect(repBuilt.instruction).toContain(HOST_OUTPUT_CONTRACTS['generate-report'])

    const sumBuilt = buildSourceSummaryPrompt({ title: 'T', excerpt: '原文' }, undefined, summary)
    expect(sumBuilt.id).toBe('plugin:evidence-first-prompts:quote-grounded')
    expect(sumBuilt.version).toBe('1.0.0')
    expect(sumBuilt.instruction).toContain(HOST_OUTPUT_CONTRACTS['summarize-source'])
  })
})
