import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  promptTemplateOptions,
  promptTemplateRef,
  resolvePluginPromptTitle,
} from '@/components/plugins/prompt-template-options'
import { reportTemplateOptions } from '@/components/plugins/report-template-options'
import { resolveWidgetsForSlot } from '@/components/plugins/widget-options'
import { resetDb } from '@/db/db'
import type { PluginStorePort } from '@/plugins/ports'
import { BUNDLED_PLUGINS } from '@/plugins/bundled'
import { PluginRegistry } from '@/plugins/registry'
import { definePlugin } from '@/plugins/runtime'
import { ensurePluginsReady, getPluginRegistry, setPluginEnabled } from '@/services/plugins'

const emptyPorts: PluginStorePort = {
  install: {
    all: async () => [],
    get: async () => undefined,
    put: async () => {},
    delete: async () => {},
    count: async () => 0,
  },
  prefs: {
    all: async () => [],
    get: async () => undefined,
    put: async () => {},
    delete: async () => {},
  },
  data: {
    all: async () => [],
    byPlugin: async () => [],
    get: async () => undefined,
    put: async () => {},
    deleteKey: async () => {},
    deleteByPlugin: async () => {},
    clearAll: async () => {},
  },
}

beforeEach(async () => {
  await resetDb()
})

describe('插件贡献解析走快照（生产 seam）', () => {
  it('真实内置插件 evidence-coverage-widget 在项目总览槽位对 UI 可见', async () => {
    await ensurePluginsReady()
    const widgets = resolveWidgetsForSlot(getPluginRegistry().getSnapshot(), 'project.overview', 'zh-Hans')
    expect(widgets.map((widget) => widget.ref)).toEqual([
      'plugin:evidence-coverage-widget:evidence-coverage',
    ])
    expect(widgets[0]).toMatchObject({
      title: '证据覆盖率',
      pluginName: '证据覆盖率小组件',
      contribution: { id: 'evidence-coverage', slot: 'project.overview' },
    })
    expect(resolveWidgetsForSlot(getPluginRegistry().getSnapshot(), 'dashboard', 'zh-Hans')).toEqual([])
  })

  it('快照保留原始 $key，UI 按 locale 解析并支持 ref 往返', async () => {
    await ensurePluginsReady()
    const snapshot = getPluginRegistry().getSnapshot()
    const promptsPlugin = snapshot.plugins.find((plugin) => plugin.id === 'evidence-first-prompts')
    expect(promptsPlugin?.contributions.prompts[0]?.title).toBe('$redTeam.title')

    expect(
      promptTemplateOptions(snapshot, 'identify-assumptions', 'zh-Hans')
        .filter((option) => option.pluginId === 'evidence-first-prompts')
        .map((option) => option.title),
    ).toEqual(['反方审查', '行为信号导向'])
    expect(
      promptTemplateOptions(snapshot, 'identify-assumptions', 'en')
        .filter((option) => option.pluginId === 'evidence-first-prompts')
        .map((option) => option.title),
    ).toEqual(['Red-team review', 'Behavioral signals'])

    const ref = promptTemplateRef('evidence-first-prompts', 'red-team')
    expect(ref).toBe('plugin:evidence-first-prompts:red-team')
    expect(resolvePluginPromptTitle(snapshot, ref, 'zh-Hans')).toBe('反方审查')
    expect(resolvePluginPromptTitle(snapshot, ref, 'en')).toBe('Red-team review')
    expect(resolvePluginPromptTitle(snapshot, 'plugin:evidence-first-prompts:missing', 'zh-Hans')).toBeNull()
    expect(resolvePluginPromptTitle(snapshot, 'plugin:only-two', 'zh-Hans')).toBeNull()
    expect(resolvePluginPromptTitle(snapshot, 'plugin:evidence-first-prompts:', 'zh-Hans')).toBeNull()

    const templatePack = snapshot.plugins.find((plugin) => plugin.id === 'report-template-pack')
    expect(templatePack?.contributions.reportTemplates[0]?.title.startsWith('$')).toBe(true)
    const zhTemplates = reportTemplateOptions(snapshot, 'zh-Hans').filter((template) =>
      template.ref.startsWith('plugin:report-template-pack:'),
    )
    expect(zhTemplates[0]).toMatchObject({
      ref: 'plugin:report-template-pack:decision-review',
      title: '决策评审',
    })
    const enTemplates = reportTemplateOptions(snapshot, 'en').filter((template) =>
      template.ref.startsWith('plugin:report-template-pack:'),
    )
    expect(enTemplates[0]).toMatchObject({
      ref: 'plugin:report-template-pack:decision-review',
      title: 'Decision review',
    })
  })

  it('禁用后 UI 解析立即隐藏，重新启用恢复', async () => {
    await ensurePluginsReady()
    await setPluginEnabled('evidence-coverage-widget', false)
    expect(
      getPluginRegistry().getSnapshot().plugins.find((plugin) => plugin.id === 'evidence-coverage-widget')?.status,
    ).toBe('disabled')
    expect(resolveWidgetsForSlot(getPluginRegistry().getSnapshot(), 'project.overview', 'zh-Hans')).toEqual([])

    await setPluginEnabled('evidence-coverage-widget', true)
    expect(
      resolveWidgetsForSlot(getPluginRegistry().getSnapshot(), 'project.overview', 'zh-Hans').map((widget) => widget.ref),
    ).toEqual(['plugin:evidence-coverage-widget:evidence-coverage'])
  })

  it('apply 失败回滚代码贡献，不泄漏到快照或 UI', async () => {
    const manifest = {
      $schema: 'dc-plugin/1' as const,
      id: 'broken-widget',
      name: 'Broken widget',
      version: '1.0.0',
      apiVersion: 1,
      minAppVersion: '0.2.8',
      enabledByDefault: true,
      description: '',
      author: 'test',
      license: 'MIT',
      capabilities: ['ui.widget'],
      contributes: {},
      configSchema: {},
      settings: {},
    }
    const broken = definePlugin({
      manifest,
      apply(ctx) {
        ctx.contributeWidget({
          id: 'leaked-widget',
          title: '不应出现',
          description: '',
          slot: 'project.overview',
          order: 1,
          data: [{ key: 'coverage', query: 'evidence.coverage', params: {} }],
          view: { type: 'metric', label: '覆盖率', value: '{{coverage.ratio}}' },
        })
        throw new Error('boom from apply')
      },
    })
    const registry = new PluginRegistry({
      ports: emptyPorts,
      appVersion: '0.2.9',
      getLocale: () => 'zh-Hans',
      bundled: [...BUNDLED_PLUGINS, { manifest, plugin: broken }],
    })
    await registry.hydrate()
    const snapshot = registry.getSnapshot()
    const brokenPlugin = snapshot.plugins.find((plugin) => plugin.id === 'broken-widget')
    expect(brokenPlugin).toMatchObject({ id: 'broken-widget', status: 'disabled' })
    expect(brokenPlugin?.contributions.panelWidgets).toEqual([])
    expect(brokenPlugin?.contributionCounts.panelWidgets).toBe(0)
    expect(snapshot.problems.map((problem) => problem.code)).toEqual(['apply-failed'])
    expect(
      resolveWidgetsForSlot(snapshot, 'project.overview', 'zh-Hans').map((widget) => widget.ref),
    ).toEqual(['plugin:evidence-coverage-widget:evidence-coverage'])
  })
})
