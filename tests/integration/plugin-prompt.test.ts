import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import type { AIProvider, GenerateOptions } from '@/ai/types'
import { HOST_OUTPUT_CONTRACTS } from '@/ai/prompts/output-contract'
import { promptTemplateOptions } from '@/components/plugins/prompt-template-options'
import { db, resetDb } from '@/db/db'
import { getPluginRegistry, installPluginPackage } from '@/services/plugins'
import { suggestExperiments } from '@/services/experiment-ai'

const exampleText = readFileSync('public/plugins/samples/ux-research-pack.dcplugin', 'utf8')

function makeProvider(captured: { system?: string }): AIProvider {
  return {
    config: {
      id: 'prov-plugin',
      label: 'Fake',
      kind: 'openai-compatible',
      baseUrl: 'https://api.test/v1',
      model: 'fake-model',
      createdAt: '2026-12-22T00:00:00.000Z',
    },
    generateJSON: async (options: GenerateOptions) => {
      captured.system = options.systemPrompt ?? ''
      return {
        data: {
          experiments: [
            {
              hypothesis: '若提供模板入口，则 60% 用户会使用',
              method: '假门测试 7 天',
              successCriteria: '点击率 ≥ 25%',
              ifSupported: '继续灰度',
              ifRefuted: '撤下入口',
            },
          ],
        },
        usage: { inputTokens: 100, outputTokens: 50 },
        attempts: 1,
      }
    },
    generateText: async () => ({ text: '', usage: { inputTokens: 0, outputTokens: 0 }, attempts: 1 }),
  } as unknown as AIProvider
}

beforeEach(async () => {
  await resetDb()
})

describe('插件模板 → 服务 → 账本（P2）', () => {
  it('选插件模板后 systemPrompt 含模板与契约，账本记录 plugin:<id>:<tpl> 与模板版本', async () => {
    const installed = await installPluginPackage(exampleText, { source: 'paste' })
    expect(installed.ok).toBe(true)
    const template = promptTemplateOptions(getPluginRegistry().getSnapshot(), 'design-experiments', 'zh-Hans')
      .find((option) => option.ref === 'plugin:ux-research-pack:cheapest-first')?.template
    expect(template).toBeTruthy()
    expect(template!.title).toBe('最便宜先验证')

    const captured: { system?: string } = {}
    await suggestExperiments(makeProvider(captured), {
      projectName: '测试项目',
      assumption: { statement: '用户愿意付费', type: 'value', impact: 4, risk: 4, confidence: null },
      promptTemplate: template,
      promptOptions: { tone: 'direct', detail: 'brief' },
    })
    expect(captured.system).toContain('最便宜、最快拿到行为证据')
    expect(captured.system).toContain(HOST_OUTPUT_CONTRACTS['design-experiments'])
    expect(captured.system).toContain('Simplified Chinese')

    const rows = await db.ai_requests.toArray()
    const row = rows.find((item) => item.promptId.startsWith('plugin:'))
    expect(row).toBeTruthy()
    expect(row!.promptId).toBe('plugin:ux-research-pack:cheapest-first')
    expect(row!.promptVersion).toBe('1.0.0')
    expect(row!.promptOptions).toEqual({ tone: 'direct', detail: 'brief', language: 'zh-Hans' })
  })

  it('不传模板时账本仍记内置 promptId/version（行为不变）', async () => {
    const captured: { system?: string } = {}
    await suggestExperiments(makeProvider(captured), {
      assumption: { statement: '用户愿意付费', type: 'value', impact: 4, risk: 4, confidence: null },
    })
    expect(captured.system).not.toContain('## 宿主输出契约')
    const rows = await db.ai_requests.toArray()
    expect(rows.at(-1)?.promptId).toBe('design-experiments')
    expect(rows.at(-1)?.promptVersion).toBe('1.4.0')
  })
})
