import { describe, expect, it, vi } from 'vitest'
import type {
  PluginDataRow,
  PluginInstallRow,
  PluginLocale,
  PluginManifestInput,
  PluginPrefRow,
} from '@/schemas/plugin'
import { PluginConfigError } from '@/schemas/plugin'
import type { PluginStorePort } from '@/plugins/ports'
import type { BundledPlugin } from '@/plugins/host'
import { PluginRegistry } from '@/plugins/registry'
import { definePlugin } from '@/plugins/runtime'
import { APP_VERSION } from '../plugins/helpers'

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

const bundledDemoManifest: PluginManifestInput = {
  id: 'demo-bundled',
  name: '演示内置插件',
  version: '1.0.0',
  apiVersion: 1,
  capabilities: ['report.template', 'ui.widget', 'i18n'],
  configSchema: {
    footer: { type: 'string', label: '页脚', default: '默认页脚', maxLength: 10 },
    note: { type: 'string', label: '备注', default: '' },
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
}

const bundledDemo: BundledPlugin = {
  manifest: bundledDemoManifest,
  plugin: definePlugin({
    manifest: bundledDemoManifest,
    inject: ['config', 'events'],
    apply(ctx) {
      ctx.contributeReportTemplate({
        id: 'tpl',
        title: '$greeting',
        description: '',
        sections: [{ heading: '第一节' }],
      })
      ctx.contributeWidget({
        id: 'w',
        title: '小组件',
        description: '',
        slot: 'dashboard',
        order: 50,
        data: [{ key: 's', query: 'dashboard.summary', params: {} }],
        view: { type: 'metric', label: '项目数', value: '{{s.projects}}' },
      })
      ctx.on('report:before-export', (payload) => ({
        ...payload,
        content: `${payload.content}\n${String(ctx.getConfig().footer)}`,
      }))
      ctx.on('report:before-export', () => {
        throw new Error('handler exploded')
      })
      ctx.on('report:before-export', (payload) => ({
        ...payload,
        title: `[${ctx.locale}] ${payload.title}`,
      }))
    },
  }),
}

function setup(locale: { value: PluginLocale } = { value: 'zh-Hans' }) {
  const ports = memoryPorts()
  const errors = vi.fn()
  const registry = new PluginRegistry({
    ports,
    appVersion: APP_VERSION,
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
  it('registers bundled contributions into snapshot with raw $key and counts', async () => {
    const { registry } = setup()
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
    expect(snapshot.plugins[0]?.contributions).toEqual({
      prompts: [],
      commands: [],
      reportTemplates: [
        { id: 'tpl', title: '$greeting', description: '', sections: [{ heading: '第一节' }] },
      ],
      panelWidgets: [
        {
          id: 'w',
          title: '小组件',
          description: '',
          slot: 'dashboard',
          order: 50,
          data: [{ key: 's', query: 'dashboard.summary', params: {} }],
          view: { type: 'metric', label: '项目数', value: '{{s.projects}}' },
        },
      ],
    })
  })

  it('validates and persists Tier A config values, rejecting bad keys/types/ranges', async () => {
    const { registry, ports } = setup()
    await registry.hydrate()
    expect(registry.getConfig('demo-bundled')).toEqual({
      footer: '默认页脚',
      note: '',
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

    const expectConfigError = async (
      patch: Record<string, unknown>,
      expected: { code: string; key: string; params: Record<string, string | number>; message: RegExp },
    ) => {
      const caught = await registry.setConfig('demo-bundled', patch).catch((error: unknown) => error)
      expect(caught).toBeInstanceOf(PluginConfigError)
      if (!(caught instanceof PluginConfigError)) throw new Error('expected PluginConfigError')
      expect(caught.code).toBe(expected.code)
      expect(caught.key).toBe(expected.key)
      expect(caught.params).toEqual(expected.params)
      expect(caught.message).toMatch(expected.message)
    }

    await expectConfigError({ nope: 1 }, {
      code: 'unknownKey',
      key: 'nope',
      params: { key: 'nope' },
      message: /未声明/,
    })
    await expectConfigError({ footer: '超过十个字符的页脚文字' }, {
      code: 'stringTooLong',
      key: 'footer',
      params: { key: 'footer', max: 10 },
      message: /长度/,
    })
    await expectConfigError({ footer: 123 }, {
      code: 'stringType',
      key: 'footer',
      params: { key: 'footer' },
      message: /字符串/,
    })
    await expectConfigError({ ratio: 2 }, {
      code: 'numberMax',
      key: 'ratio',
      params: { key: 'ratio', max: 1 },
      message: /不能大于/,
    })
    await expectConfigError({ ratio: -1 }, {
      code: 'numberMin',
      key: 'ratio',
      params: { key: 'ratio', min: 0 },
      message: /不能小于/,
    })
    await expectConfigError({ ratio: '0.5' }, {
      code: 'numberType',
      key: 'ratio',
      params: { key: 'ratio' },
      message: /必须是数字/,
    })
    await expectConfigError({ loud: 'yes' }, {
      code: 'booleanType',
      key: 'loud',
      params: { key: 'loud' },
      message: /布尔/,
    })
    await expectConfigError({ mode: 'z' }, {
      code: 'enumValue',
      key: 'mode',
      params: { key: 'mode' },
      message: /可选值/,
    })
    const missing = await registry.setConfig('missing-plugin', { a: 1 }).catch((error: unknown) => error)
    expect(missing).toBeInstanceOf(PluginConfigError)
    if (missing instanceof PluginConfigError) {
      expect(missing.code).toBe('unknownPlugin')
      expect(missing.key).toBe('')
      expect(missing.params).toEqual({ pluginId: 'missing-plugin' })
      expect(missing.message).toMatch(/未知插件/)
    }
    expect(registry.getConfig('demo-bundled').footer).toBe('短页脚')

    const note2000 = 'x'.repeat(2000)
    await registry.setConfig('demo-bundled', { note: note2000 })
    expect(registry.getConfig('demo-bundled').note).toBe(note2000)
    await expectConfigError({ note: 'x'.repeat(2001) }, {
      code: 'stringTooLong',
      key: 'note',
      params: { key: 'note', max: 2000 },
      message: /长度/,
    })
    expect(registry.getConfig('demo-bundled').note).toBe(note2000)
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

    await registry.setEnabled('demo-bundled', true)
    expect(registry.getSnapshot().plugins[0]?.status).toBe('active')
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
    const ghost = registry.getSnapshot().plugins.find((plugin) => plugin.id === 'ghost-pack')
    expect(ghost?.contributions.commands.map((command) => command.id)).toEqual(['cmd-1'])
    expect(ghost?.contributions.commands[0]?.title).toBe('命令一')
  })

  it('rejects an invalid bundled manifest at hydrate time', async () => {
    const ports = memoryPorts()
    const badManifest: PluginManifestInput = { id: 'dc-bad', name: 'Bad', version: '1.0.0', apiVersion: 1 }
    const bad: BundledPlugin = {
      manifest: badManifest,
      plugin: definePlugin({ manifest: badManifest, apply() {} }),
    }
    const registry = new PluginRegistry({
      ports,
      appVersion: APP_VERSION,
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
      appVersion: APP_VERSION,
      getLocale: () => 'zh-Hans',
      bundled: [{ manifest, plugin: broken }],
      onError: errors,
    })
    await registry.hydrate()
    const first = registry.getSnapshot()
    expect(first.plugins[0]).toMatchObject({ id: 'broken-bundled', status: 'disabled', enabled: true })
    expect(first.plugins[0]?.contributions).toEqual({
      prompts: [],
      commands: [],
      reportTemplates: [],
      panelWidgets: [],
    })
    expect(first.plugins[0]?.contributionCounts).toEqual({
      prompts: 0,
      commands: 0,
      reportTemplates: 0,
      panelWidgets: 0,
      i18nKeys: 0,
    })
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
