import { describe, expect, it } from 'vitest'
import { PluginHookBus } from '@/plugins/hooks'
import {
  PluginContributionError,
  PluginRuntime,
  definePlugin,
  type PluginContext,
  type PluginStoragePort,
  type RuntimeSink,
} from '@/plugins/runtime'
import type { PluginManifestInput, PluginWidgetContribution } from '@/schemas/plugin'

interface FakeSink extends RuntimeSink {
  contribs: Map<string, PluginWidgetContribution[]>
  unregistered: string[]
}

function makeSink(): FakeSink {
  const contribs = new Map<string, PluginWidgetContribution[]>()
  const unregistered: string[] = []
  const push = (id: string, widget: PluginWidgetContribution) => {
    const list = contribs.get(id) ?? []
    list.push(widget)
    contribs.set(id, list)
  }
  return {
    contribs,
    unregistered,
    registerPrompt: () => {},
    registerCommand: () => {},
    registerReportTemplate: () => {},
    registerWidget: (id, widget) => push(id, widget),
    unregisterPlugin: (id) => {
      contribs.set(id, [])
      unregistered.push(id)
    },
  }
}

function makeStorage(): PluginStoragePort & { data: Map<string, Record<string, unknown>> } {
  const data = new Map<string, Record<string, unknown>>()
  return {
    data,
    read: async (pluginId) => ({ ...(data.get(pluginId) ?? {}) }),
    write: async (pluginId, next) => {
      data.set(pluginId, { ...next })
    },
  }
}

function manifest(id: string, overrides: Partial<PluginManifestInput> = {}): PluginManifestInput {
  return {
    id,
    name: id,
    version: '1.0.0',
    apiVersion: 1,
    minAppVersion: '0.2.8',
    enabledByDefault: true,
    capabilities: [],
    contributes: {},
    ...overrides,
  }
}

const WIDGET: PluginWidgetContribution = {
  id: 'w',
  title: 'W',
  description: '',
  slot: 'dashboard',
  order: 100,
  data: [{ key: 'counts', query: 'project.counts', params: {} }],
  view: { type: 'metric', label: 'L', value: '{{counts.assumptions}}' },
}

function setup() {
  const sink = makeSink()
  const hooks = new PluginHookBus()
  const storage = makeStorage()
  const errors: { id: string; context: string; error: unknown }[] = []
  const runtime = new PluginRuntime({
    sink,
    hooks,
    getLocale: () => 'zh-Hans',
    storage,
    onError: (id, context, error) => errors.push({ id, context, error }),
  })
  return { sink, hooks, storage, errors, runtime }
}

describe('PluginRuntime Tier A 运行时（P5）', () => {
  it('apply 抛错：逆序回滚已注册 effect、摘除贡献并记为 failed + apply-failed 问题', () => {
    const { sink, hooks, runtime } = setup()
    const order: string[] = []
    const bad = definePlugin({
      manifest: manifest('bad-plugin', { capabilities: ['ui.widget'] }),
      apply(ctx) {
        ctx.effect(() => {
          order.push('effect-1')
          return () => order.push('dispose-1')
        })
        ctx.effect(() => {
          order.push('effect-2')
          return () => order.push('dispose-2')
        })
        ctx.contributeWidget(WIDGET)
        ctx.on('report:before-export', () => ({ content: 'x', title: 't' }))
        throw new Error('boom')
      },
    })
    const result = runtime.sync([bad])
    expect(result.status['bad-plugin']).toBe('failed')
    expect(result.problems[0]).toMatchObject({ pluginId: 'bad-plugin', code: 'apply-failed', severity: 'error' })
    expect(order).toEqual(['effect-1', 'effect-2', 'dispose-2', 'dispose-1'])
    expect(sink.contribs.get('bad-plugin')).toEqual([])
    expect(hooks.handlersFor('bad-plugin', 'report:before-export')).toHaveLength(0)
    expect(runtime.statusOf('bad-plugin')).toBe('failed')
  })

  it('禁用逆序执行 disposer；同一配置重复 sync 幂等；配置变更重放并拿到新配置', () => {
    const { runtime, sink, hooks } = setup()
    const log: string[] = []
    let applyCount = 0
    let seenConfig: unknown
    const plugin = definePlugin({
      manifest: manifest('cfg-plugin', {
        capabilities: ['ui.widget'],
        configSchema: {
          prefix: { type: 'string', label: 'P', default: 'a' },
        },
        settings: { prefix: 'a' },
      }),
      inject: ['config', 'events'],
      apply(ctx) {
        applyCount += 1
        seenConfig = ctx.getConfig()
        ctx.contributeWidget(WIDGET)
        ctx.on('report:before-export', () => ({ content: 'hook', title: 't' }))
        ctx.effect(() => {
          log.push('e1')
          return () => log.push('d1')
        })
        ctx.effect(() => {
          log.push('e2')
          return () => log.push('d2')
        })
      },
    })
    runtime.sync([plugin], { configs: { 'cfg-plugin': { prefix: 'a' } } })
    expect(applyCount).toBe(1)
    expect(seenConfig).toEqual({ prefix: 'a' })
    // 幂等：同配置不再 apply
    runtime.sync([plugin], { configs: { 'cfg-plugin': { prefix: 'a' } } })
    expect(applyCount).toBe(1)
    // 配置变更：先逆序 dispose 旧 effect、摘监听/贡献，再重新 apply
    const sync2 = runtime.sync([plugin], { configs: { 'cfg-plugin': { prefix: 'b' } } })
    expect(sync2.status['cfg-plugin']).toBe('active')
    expect(applyCount).toBe(2)
    expect(seenConfig).toEqual({ prefix: 'b' })
    expect(log).toEqual(['e1', 'e2', 'd2', 'd1', 'e1', 'e2'])
    expect(hooks.handlersFor('cfg-plugin', 'report:before-export')).toHaveLength(1)
    expect(sink.contribs.get('cfg-plugin')).toHaveLength(1)
    // 停用：逆序 dispose + 无残留监听/贡献
    runtime.sync([plugin], { enabled: { 'cfg-plugin': false } })
    expect(log).toEqual(['e1', 'e2', 'd2', 'd1', 'e1', 'e2', 'd2', 'd1'])
    expect(hooks.handlersFor('cfg-plugin', 'report:before-export')).toHaveLength(0)
    expect(sink.contribs.get('cfg-plugin')).toEqual([])
  })

  it('capability 缺失 / inject 缺失抛 PluginContributionError 并失败隔离', () => {
    const { runtime, errors } = setup()
    let caught: unknown
    const noCap = definePlugin({
      manifest: manifest('no-cap'),
      apply(ctx) {
        try {
          ctx.contributeWidget(WIDGET)
        } catch (error) {
          caught = error
          throw error
        }
      },
    })
    const noInject = definePlugin({
      manifest: manifest('no-inject', { capabilities: ['ui.widget'] }),
      inject: ['config'],
      apply(ctx) {
        ctx.on('report:before-export', () => ({ content: 'x', title: 't' }))
      },
    })
    const result = runtime.sync([noCap, noInject])
    expect(caught).toBeInstanceOf(PluginContributionError)
    expect((caught as PluginContributionError).code).toBe('capability-missing')
    expect(result.status['no-cap']).toBe('failed')
    expect(result.status['no-inject']).toBe('failed')
    expect(result.problems.map((p) => p.pluginId)).toEqual(['no-cap', 'no-inject'])
    expect(errors.some((e) => e.id === 'no-inject' && e.context === 'apply')).toBe(true)
  })

  it('storage：key 校验、单值 8KB / 插件总量 256KB 配额，读写删均落到端口', async () => {
    const { runtime, storage } = setup()
    let ctxRef: PluginContext | null = null
    const withStorage = definePlugin({
      manifest: manifest('storage-plugin', { capabilities: ['storage'] }),
      inject: ['storage'],
      apply(ctx) {
        ctxRef = ctx
      },
    })
    const noInjectStorage = definePlugin({
      manifest: manifest('no-storage-inject', { capabilities: ['storage'] }),
      inject: [],
      apply(ctx) {
        ctxRef = ctx
      },
    })
    runtime.sync([withStorage])
    const storageApi = ctxRef!.storage
    await storageApi.set('k1', { a: 1 })
    await storageApi.set('k2', 'v')
    expect(await storageApi.get('k1')).toEqual({ a: 1 })
    expect((await storageApi.keys()).sort()).toEqual(['k1', 'k2'])
    expect(await storageApi.list()).toHaveLength(2)
    expect(storage.data.get('storage-plugin')).toEqual({ k1: { a: 1 }, k2: 'v' })
    await storageApi.remove('k1')
    expect(await storageApi.get('k1')).toBeUndefined()

    // 单值 8KB / 插件总量 256KB / key 规则与 schema.PLUGIN_DATA_KEY_RE 一致（冒号不允许）
    await expect(storageApi.set('bad key', 1)).rejects.toMatchObject({ code: 'invalid-storage-key' })
    await expect(storageApi.set('a:b', 1)).rejects.toMatchObject({ code: 'invalid-storage-key' })
    await expect(storageApi.set('too-big', 'x'.repeat(8 * 1024 + 1))).rejects.toMatchObject({
      code: 'storage-quota',
    })
    // 总量 256 KB：用多个 8KB 值撑满
    for (let i = 0; i < 32; i += 1) await storageApi.set(`chunk-${i}`, 'x'.repeat(8150))
    await expect(storageApi.set('overflow', 'y'.repeat(1000))).rejects.toMatchObject({ code: 'storage-quota' })

    // 缺 inject 抛 inject-missing（与指南一致）
    runtime.sync([noInjectStorage])
    await expect(ctxRef!.storage.get('k')).rejects.toMatchObject({ code: 'inject-missing' })

    // 声明了 inject 但 capabilities 没有 storage → capability-missing
    const noCapStorage = definePlugin({
      manifest: manifest('no-cap-storage', { capabilities: [] }),
      inject: ['storage'],
      apply(ctx) {
        ctxRef = ctx
      },
    })
    runtime.sync([noCapStorage])
    await expect(ctxRef!.storage.get('k')).rejects.toMatchObject({ code: 'capability-missing' })
  })

  it('同一失败指纹重复 sync 仍回报 apply-failed 问题，且不会重复 apply', () => {
    const { runtime, errors } = setup()
    let applyCount = 0
    const bad = definePlugin({
      manifest: manifest('bad-repeat'),
      apply() {
        applyCount += 1
        throw new Error('boom')
      },
    })
    const first = runtime.sync([bad])
    const second = runtime.sync([bad])
    expect(applyCount).toBe(1)
    expect(first.status['bad-repeat']).toBe('failed')
    expect(second.status['bad-repeat']).toBe('failed')
    expect(second.problems.map((p) => p.code)).toEqual(['apply-failed'])
    expect(errors.some((e) => e.id === 'bad-repeat' && e.context === 'apply')).toBe(true)
  })

  it('事件总线：emit 监听异常隔离、waterfall 跨 active 插件顺序执行且异常隔离', async () => {
    const { runtime, errors } = setup()
    const pluginA = definePlugin({
      manifest: manifest('plugin-a', { capabilities: ['ui.widget'] }),
      apply(ctx) {
        ctx.on('report:before-export', (payload) => ({ ...payload, content: `${payload.content}|A` }))
      },
    })
    const pluginB = definePlugin({
      manifest: manifest('plugin-b'),
      apply(ctx) {
        ctx.on('report:before-export', () => {
          throw new Error('handler boom')
        })
      },
    })
    const pluginC = definePlugin({
      manifest: manifest('plugin-c', { capabilities: ['ui.widget'] }),
      apply(ctx) {
        ctx.on('report:before-export', (payload) => ({ ...payload, content: `${payload.content}|C` }))
      },
    })
    runtime.sync([pluginA, pluginB, pluginC])
    const out = await runtime.waterfall('report:before-export', { content: 'base', title: 'T' })
    expect(out.content).toBe('base|A|C')
    expect(errors.some((e) => e.context.includes('waterfall'))).toBe(true)

    const received: unknown[] = []
    runtime.onEvent('plugin:changed', () => {
      throw new Error('listener boom')
    })
    const off = runtime.onEvent('plugin:changed', (payload) => received.push(payload))
    runtime.emit('plugin:changed', { id: 'x' })
    expect(received).toEqual([{ id: 'x' }])
    expect(errors.some((e) => e.context.includes('emit'))).toBe(true)
    off()
    runtime.emit('plugin:changed', { id: 'y' })
    expect(received).toHaveLength(1)
  })

  it('minAppVersion 不满足 / 不在 defs 中的旧插件：不 apply 或清理残留', () => {
    const { runtime, hooks, sink } = setup()
    const plugin = definePlugin({
      manifest: manifest('temp-plugin', { capabilities: ['ui.widget'] }),
      apply(ctx) {
        ctx.contributeWidget(WIDGET)
        ctx.on('report:before-export', () => ({ content: 'x', title: 't' }))
      },
    })
    expect(runtime.sync([plugin], { incompatible: { 'temp-plugin': true } }).status['temp-plugin']).toBe(
      'disabled',
    )
    expect(sink.contribs.get('temp-plugin') ?? []).toHaveLength(0)
    runtime.sync([plugin])
    expect(hooks.handlersFor('temp-plugin', 'report:before-export')).toHaveLength(1)
    runtime.sync([])
    expect(hooks.handlersFor('temp-plugin', 'report:before-export')).toHaveLength(0)
    expect(runtime.statusOf('temp-plugin')).toBeUndefined()
  })
})
