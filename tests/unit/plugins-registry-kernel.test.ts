import { describe, expect, it, vi } from 'vitest'
import type {
  PluginDataRow,
  PluginInstallRow,
  PluginLocale,
  PluginPrefRow,
} from '@/schemas/plugin'
import type { PluginStorePort } from '@/plugins/ports'
import type { BundledPlugin } from '@/plugins/host'
import { PluginRegistry, contributionRef, parseContributionRef } from '@/plugins/registry'
import { definePlugin } from '@/plugins/runtime'

function memoryPorts(): PluginStorePort & { rows: { installs: Map<string, PluginInstallRow>; prefs: Map<string, PluginPrefRow>; data: Map<string, PluginDataRow> } } {
  const installs = new Map<string, PluginInstallRow>()
  const prefs = new Map<string, PluginPrefRow>()
  const data = new Map<string, PluginDataRow>()
  const dataKey = (pluginId: string, key: string) => `${pluginId}\u0000${key}`
  return {
    rows: { installs, prefs, data },
    install: {
      all: async () => [...installs.values()],
      get: async (id) => installs.get(id),
      put: async (row) => {
        installs.set(row.id, row)
      },
      delete: async (id) => {
        installs.delete(id)
      },
      count: async () => installs.size,
    },
    prefs: {
      all: async () => [...prefs.values()],
      get: async (pluginId) => prefs.get(pluginId),
      put: async (row) => {
        prefs.set(row.pluginId, row)
      },
      delete: async (pluginId) => {
        prefs.delete(pluginId)
      },
    },
    data: {
      all: async () => [...data.values()],
      byPlugin: async (pluginId) => [...data.values()].filter((row) => row.pluginId === pluginId),
      get: async (pluginId, key) => data.get(dataKey(pluginId, key)),
      put: async (row) => {
        data.set(dataKey(row.pluginId, row.key), row)
      },
      deleteKey: async (pluginId, key) => {
        data.delete(dataKey(pluginId, key))
      },
      deleteByPlugin: async (pluginId) => {
        for (const [key, row] of data) if (row.pluginId === pluginId) data.delete(key)
      },
      clearAll: async () => {
        data.clear()
      },
    },
  }
}

const bundledDemo: BundledPlugin = {
  manifest: {
    id: 'demo-bundled',
    name: '演示内置插件',
    version: '1.0.0',
    apiVersion: 1,
    capabilities: ['report.template', 'ui.widget', 'i18n'],
    configSchema: {
      footer: { type: 'string', label: '页脚', default: '默认页脚', maxLength: 10 },
      ratio: { type: 'number', label: '比例', default: 0.5, min: 0, max: 1 },
      loud: { type: 'boolean', label: '响亮', default: true },
      mode: {
        type: 'enum',
        label: '模式',
        default: 'a',
        options: [
          { value: 'a', label: 'A' },
          { value: 'b', label: 'B' },
        ],
      },
    },
    contributes: {
      i18n: { 'zh-Hans': { greeting: '你好' }, en: { greeting: 'Hello' } },
    },
  },
  activate(host) {
    host.registerReportTemplate({
      id: 'tpl',
      title: '$greeting',
      description: '',
      sections: [{ heading: '第一节' }],
    })
    host.registerWidget({
      id: 'w',
      title: '小组件',
      description: '',
      slot: 'dashboard',
      order: 50,
      data: [{ key: 's', query: 'dashboard.summary', params: {} }],
      view: { type: 'metric', label: '项目数', value: '{{s.projects}}' },
    })
    host.on('report:before-export', (payload) => ({
      ...payload,
      content: `${payload.content}\n${String(host.getConfig().footer)}`,
    }))
    host.on('report:before-export', () => {
      throw new Error('handler exploded')
    })
    host.on('report:before-export', (payload) => ({
      ...payload,
      title: `[${host.getLocale()}] ${payload.title}`,
    }))
  },
}

function setup(locale: { value: PluginLocale } = { value: 'zh-Hans' }) {
  const ports = memoryPorts()
  const errors = vi.fn()
  const registry = new PluginRegistry({
    ports,
    appVersion: '0.2.8',
    getLocale: () => locale.value,
    bundled: [bundledDemo],
    onError: errors,
  })
  return { ports, registry, errors, locale }
}

function minimalPackage(id: string, version = '1.0.0'): string {
  return JSON.stringify({ id, name: `Pack ${id}`, version, apiVersion: 1 })
}

describe('PluginRegistry — Tier A 内置代码插件', () => {
  it('registers bundled contributions through host, localizes $key titles and filters by slot', async () => {
    const { registry, locale } = setup()
    await registry.hydrate()
    const snapshot = registry.getSnapshot()
    expect(snapshot.initialized).toBe(true)
    expect(snapshot.plugins.map((plugin) => plugin.id)).toEqual(['demo-bundled'])
    expect(snapshot.plugins[0]).toMatchObject({ tier: 'builtin', status: 'active', integrity: 'builtin' })
    expect(snapshot.plugins[0]?.contributionCounts).toMatchObject({
      reportTemplates: 1,
      panelWidgets: 1,
      prompts: 0,
      commands: 0,
    })

    const templates = registry.resolveReportTemplates()
    expect(templates).toHaveLength(1)
    expect(templates[0]).toMatchObject({
      ref: contributionRef('demo-bundled', 'tpl'),
      title: '你好',
      pluginId: 'demo-bundled',
    })
    expect(templates[0]?.sections).toEqual([{ heading: '第一节' }])

    locale.value = 'en'
    expect(registry.resolveReportTemplates()[0]?.title).toBe('Hello')

    const widgets = registry.resolveWidgets('dashboard')
    expect(widgets).toHaveLength(1)
    expect(widgets[0]?.contribution.id).toBe('w')
    expect(registry.resolveWidgets('project.overview')).toEqual([])
    expect(registry.resolveWidget(contributionRef('demo-bundled', 'w'))?.pluginId).toBe('demo-bundled')
  })

  it('parses contribution refs safely', () => {
    expect(parseContributionRef('plugin:demo-bundled:tpl')).toEqual({ pluginId: 'demo-bundled', itemId: 'tpl' })
    expect(parseContributionRef('demo-bundled:tpl')).toBeNull()
    expect(parseContributionRef('plugin:only-two')).toBeNull()
    expect(parseContributionRef('other:a:b')).toBeNull()
  })

  it('validates and persists Tier A config values, rejecting bad keys/types/ranges', async () => {
    const { registry, ports } = setup()
    await registry.hydrate()
    expect(registry.getConfig('demo-bundled')).toEqual({
      footer: '默认页脚',
      ratio: 0.5,
      loud: true,
      mode: 'a',
    })

    await registry.setConfig('demo-bundled', { footer: '短页脚', ratio: 0.25, loud: false, mode: 'b' })
    expect(registry.getConfig('demo-bundled')).toMatchObject({
      footer: '短页脚',
      ratio: 0.25,
      loud: false,
      mode: 'b',
    })
    expect(ports.rows.prefs.get('demo-bundled')?.config.footer).toBe('短页脚')

    await expect(registry.setConfig('demo-bundled', { nope: 1 })).rejects.toThrow(/未声明/)
    await expect(registry.setConfig('demo-bundled', { footer: '超过十个字符的页脚文字' })).rejects.toThrow(/长度/)
    await expect(registry.setConfig('demo-bundled', { footer: 123 })).rejects.toThrow(/字符串/)
    await expect(registry.setConfig('demo-bundled', { ratio: 2 })).rejects.toThrow(/不能大于/)
    await expect(registry.setConfig('demo-bundled', { loud: 'yes' })).rejects.toThrow(/布尔/)
    await expect(registry.setConfig('demo-bundled', { mode: 'z' })).rejects.toThrow(/可选值/)
    await expect(registry.setConfig('missing-plugin', { a: 1 })).rejects.toThrow(/未知插件/)
    expect(registry.getConfig('demo-bundled').footer).toBe('短页脚')
  })

  it('runs hooks in order, isolates handler errors, and skips disabled plugins', async () => {
    const { registry, errors } = setup()
    await registry.hydrate()
    const payload = { content: '正文', title: '报告' }
    const result = await registry.runHook('report:before-export', payload)
    expect(result).toEqual({ content: '正文\n默认页脚', title: '[zh-Hans] 报告' })
    expect(errors).toHaveBeenCalledTimes(1)
    expect(errors.mock.calls[0]?.[0]).toBe('demo-bundled')

    await registry.setConfig('demo-bundled', { footer: '新页脚' })
    expect((await registry.runHook('report:before-export', payload)).content).toBe('正文\n新页脚')

    await registry.setEnabled('demo-bundled', false)
    expect(registry.getSnapshot().plugins[0]?.status).toBe('disabled')
    expect(await registry.runHook('report:before-export', payload)).toEqual(payload)
    expect(registry.resolveReportTemplates()).toEqual([])
    expect(registry.resolveWidgets('dashboard')).toEqual([])

    await registry.setEnabled('demo-bundled', true)
    expect(registry.getSnapshot().plugins[0]?.status).toBe('active')
    expect(registry.resolveReportTemplates()).toHaveLength(1)
  })

  it('bundled plugins cannot be uninstalled and have no pref until toggled', async () => {
    const { registry, ports } = setup()
    await registry.hydrate()
    expect(await registry.uninstall('demo-bundled')).toBe(false)
    expect(await registry.uninstall('not-installed')).toBe(false)
    expect(ports.rows.installs.size).toBe(0)
    expect(ports.rows.prefs.size).toBe(0)
  })
})

describe('PluginRegistry — 安装上限与未知插件', () => {
  it('blocks the 31st installed plugin with limit-exceeded', async () => {
    const { registry } = setup()
    await registry.hydrate()
    for (let i = 0; i < 30; i += 1) {
      const result = await registry.install(minimalPackage(`pack-${i}`))
      expect(result.ok).toBe(true)
    }
    const over = await registry.install(minimalPackage('pack-over'))
    expect(over.ok).toBe(false)
    expect(over.problems.map((problem) => problem.code)).toContain('limit-exceeded')
    expect(registry.getSnapshot().plugins).toHaveLength(31) // 30 个外部 + 1 个内置
  })

  it('upgrade requires the id to be installed and keeps contributions in sync', async () => {
    const { registry } = setup()
    await registry.hydrate()
    const missing = await registry.upgrade(minimalPackage('ghost-pack'))
    expect(missing.ok).toBe(false)
    expect(missing.problems[0]?.code).toBe('manifest-invalid')

    const first = await registry.install(minimalPackage('ghost-pack', '1.0.0'))
    expect(first.ok).toBe(true)
    const newer = await registry.upgrade(
      JSON.stringify({
        id: 'ghost-pack',
        name: 'Pack ghost-pack',
        version: '2.0.0',
        apiVersion: 1,
        capabilities: ['ui.palette'],
        contributes: {
          commands: [
            { id: 'cmd-1', title: '命令一', description: '', when: 'always', action: { kind: 'builtin', name: 'toggle-theme' } },
          ],
        },
      }),
    )
    expect(newer.ok).toBe(true)
    expect(registry.resolveCommands().map((command) => command.contribution.id)).toEqual(['cmd-1'])
    expect(registry.resolveCommand(contributionRef('ghost-pack', 'cmd-1'))?.title).toBe('命令一')
    expect(registry.resolveCommand('plugin:ghost-pack:nope')).toBeUndefined()
    expect(registry.resolveReportTemplate('plugin:ghost-pack:none')).toBeUndefined()
    expect(registry.resolvePromptTemplate('plugin:ghost-pack:none')).toBeUndefined()
  })

  it('rejects an invalid bundled manifest at hydrate time', async () => {
    const ports = memoryPorts()
    const bad: BundledPlugin = {
      manifest: { id: 'dc-bad', name: 'Bad', version: '1.0.0', apiVersion: 1 },
    }
    const registry = new PluginRegistry({
      ports,
      appVersion: '0.2.8',
      getLocale: () => 'zh-Hans',
      bundled: [bad],
    })
    await expect(registry.hydrate()).rejects.toThrow(/内置插件 dc-bad/)
  })

  it('exposes runtime apply-failed problems in the snapshot until the failed plugin is disabled', async () => {
    const ports = memoryPorts()
    const errors = vi.fn()
    const manifest = { id: 'broken-bundled', name: 'Broken', version: '1.0.0', apiVersion: 1 }
    const broken = definePlugin({
      manifest,
      apply() {
        throw new Error('boom from apply')
      },
    })
    const registry = new PluginRegistry({
      ports,
      appVersion: '0.2.8',
      getLocale: () => 'zh-Hans',
      bundled: [{ manifest, plugin: broken }],
      onError: errors,
    })
    await registry.hydrate()
    const first = registry.getSnapshot()
    expect(first.plugins[0]).toMatchObject({ id: 'broken-bundled', status: 'disabled', enabled: true })
    expect(first.problems).toHaveLength(1)
    expect(first.problems[0]).toMatchObject({
      pluginId: 'broken-bundled',
      code: 'apply-failed',
      message: 'boom from apply',
      severity: 'error',
    })
    expect(errors).toHaveBeenCalledWith('broken-bundled', 'apply', expect.any(Error))

    // 重新水合（同指纹不重放）问题仍在，插件页不会因为一次重载就「静默恢复」
    await registry.reload()
    expect(registry.getSnapshot().problems.map((problem) => problem.code)).toEqual(['apply-failed'])

    // 显式停用后问题清除
    await registry.setEnabled('broken-bundled', false)
    expect(registry.getSnapshot().problems).toEqual([])
  })

  it('notifies subscribers on state changes', async () => {
    const { registry } = setup()
    await registry.hydrate()
    const listener = vi.fn()
    const unsubscribe = registry.subscribe(listener)
    await registry.install(minimalPackage('notify-pack'))
    expect(listener).toHaveBeenCalled()
    const first = registry.getSnapshot()
    expect(registry.getSnapshot()).toBe(first) // snapshot reference is stable between notifies
    await registry.setEnabled('notify-pack', false)
    expect(registry.getSnapshot()).not.toBe(first)
    unsubscribe()
  })
})
