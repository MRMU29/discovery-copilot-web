import { describe, expect, it } from 'vitest'
import {
  buildReportTemplateContent,
  reportTemplateOptions,
} from '@/components/plugins/report-template-options'
import { resolveWidgetsForSlot } from '@/components/plugins/widget-options'
import { promptTemplateOptions } from '@/components/plugins/prompt-template-options'
import type { PluginManifest, PluginRegistrySnapshot, PluginRuntimeInfo } from '@/schemas/plugin'

function manifest(overrides: Partial<PluginManifest> = {}): PluginManifest {
  return {
    id: 'demo-pack',
    name: '$plugin.name',
    version: '1.0.0',
    apiVersion: 1,
    minAppVersion: '0.2.8',
    enabledByDefault: true,
    description: '',
    author: '',
    license: '',
    capabilities: ['ai.prompt', 'ui.widget', 'report.template', 'i18n'],
    contributes: {
      prompts: [
        {
          task: 'identify-assumptions',
          id: 'p1',
          version: '1.0.0',
          title: '$prompt.title',
          description: '',
          instruction: '模板 {{language}}',
        },
      ],
      reportTemplates: [
        {
          id: 'rt1',
          title: '$rt.title',
          description: '骨架',
          sections: [
            { heading: '$rt.s1', hint: '写背景' },
            { heading: '结论' },
          ],
        },
      ],
      panelWidgets: [
        {
          id: 'w1',
          title: '$w.title',
          description: '',
          slot: 'project.overview',
          order: 100,
          data: [{ key: 'counts', query: 'project.counts', params: {} }],
          view: { type: 'metric', label: '假设', value: '{{counts.assumptions}}' },
        },
      ],
      i18n: {
        'zh-Hans': {
          'plugin.name': '演示扩展包',
          'prompt.title': '中文标题',
          'rt.title': '中文报告模板',
          'rt.s1': '背景',
          'w.title': '中文小组件',
        },
        en: {
          'plugin.name': 'Demo Pack',
          'prompt.title': 'EN Title',
          'rt.title': 'EN Template',
          'rt.s1': 'Background',
          'w.title': 'EN Widget',
        },
      },
    },
    configSchema: {},
    settings: {},
    ...overrides,
  }
}

function snapshotWith(plugins: PluginRuntimeInfo[]): PluginRegistrySnapshot {
  return { initialized: true, plugins, problems: [] }
}

function runtime(overrides: Partial<PluginRuntimeInfo> = {}): PluginRuntimeInfo {
  const m = manifest()
  return {
    id: m.id,
    version: m.version,
    name: m.name,
    description: '',
    author: '',
    license: '',
    homepage: undefined,
    tier: 'declarative',
    source: 'local',
    status: 'active',
    enabled: true,
    manifest: m,
    integrity: 'sha256:x',
    installedAt: '2026-12-22T00:00:00.000Z',
    updatedAt: '2026-12-22T00:00:00.000Z',
    contributions: { prompts: 1, commands: 0, reportTemplates: 1, panelWidgets: 1, i18nKeys: 5 },
    ...overrides,
  } as PluginRuntimeInfo
}

describe('插件报告模板 / 小组件 / 提示词模板解析（P3）', () => {
  it('reportTemplateOptions 解析 $key（当前 locale）并忽略非 active 插件', () => {
    const active = runtime()
    const disabled = runtime({ id: 'off', status: 'disabled' } as Partial<PluginRuntimeInfo>, )
    const opts = reportTemplateOptions(snapshotWith([active, disabled]), 'en')
    expect(opts).toHaveLength(1)
    expect(opts[0]).toMatchObject({
      ref: 'plugin:demo-pack:rt1',
      title: 'EN Template',
      pluginName: 'Demo Pack',
      description: '骨架',
      sections: [{ heading: 'Background', hint: '写背景' }, { heading: '结论' }],
    })
    expect(buildReportTemplateContent(opts[0]!)).toBe('## Background\n\n## 结论\n\n')
  })

  it('resolveWidgetsForSlot 只取匹配槽位，按 order 排序', () => {
    const widgets = resolveWidgetsForSlot(snapshotWith([runtime()]), 'project.overview', 'zh-Hans')
    expect(widgets).toHaveLength(1)
    expect(widgets[0]).toMatchObject({
      ref: 'plugin:demo-pack:w1',
      title: '中文小组件',
      pluginName: '演示扩展包',
    })
    expect(resolveWidgetsForSlot(snapshotWith([runtime()]), 'dashboard', 'zh-Hans')).toEqual([])
  })

  it('promptTemplateOptions 只返回对应 task 的模板并解析标题', () => {
    const opts = promptTemplateOptions(snapshotWith([runtime()]), 'identify-assumptions', 'zh-Hans')
    expect(opts).toHaveLength(1)
    expect(opts[0]).toMatchObject({
      ref: 'plugin:demo-pack:p1',
      title: '中文标题',
      pluginName: '演示扩展包',
      instruction: '模板 {{language}}',
    })
    expect(opts[0]!.template).toMatchObject({
      pluginId: 'demo-pack',
      tplId: 'p1',
      version: '1.0.0',
      instruction: '模板 {{language}}',
    })
    expect(promptTemplateOptions(snapshotWith([runtime()]), 'generate-report', 'zh-Hans')).toEqual([])
  })
})
