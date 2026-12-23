import type {
  PluginConfigValues,
  PluginManifest,
  PluginManifestInput,
  PluginLocale,
  PluginProblem,
  PluginPromptContribution,
  PluginCommandContribution,
  PluginReportTemplateContribution,
  PluginWidgetContribution,
} from '@/schemas/plugin'
import {
  PLUGIN_DATA_KEY_RE,
  PLUGIN_LIMITS,
  pluginManifestSchema,
} from '@/schemas/plugin'
import type { PluginHookBus, PluginHookHandler, PluginHookMap, PluginHookName } from '@/plugins/hooks'
import { runHookChain } from '@/plugins/hooks'
import { canonicalJson, resolvePluginText } from '@/plugins/text'

/**
 * Tier A（内置代码插件）运行时：`definePlugin` 声明 → `PluginRuntime.sync()` 应用。
 * - 内核无 React/Dexie/网络：所有副作用经 sink / hooks / storage 端口注入；
 * - 幂等：同一版本 + 同一配置指纹重复 sync 不会重复 apply；
 * - 失败隔离：apply 抛错时逆序回滚已注册的 effect，写入 `apply-failed` 并标记 failed；
 * - 停用/配置变更：先逆序执行 disposer，再摘掉 hooks 与贡献，需要时用新配置重放。
 */

export type PluginInject = 'config' | 'events' | 'storage'

export interface DefinedPlugin {
  manifest: PluginManifestInput
  inject?: readonly PluginInject[]
  apply(ctx: PluginContext): void
}

/** 仅用于类型收窄与统一缩进；返回原对象。 */
export function definePlugin(def: DefinedPlugin): DefinedPlugin {
  return def
}

export type PluginContributionErrorCode =
  | 'capability-missing'
  | 'inject-missing'
  | 'storage-quota'
  | 'invalid-storage-key'

export class PluginContributionError extends Error {
  readonly code: PluginContributionErrorCode
  readonly pluginId: string

  constructor(pluginId: string, code: PluginContributionErrorCode, message: string) {
    super(message)
    this.name = 'PluginContributionError'
    this.code = code
    this.pluginId = pluginId
  }
}

export interface PluginStorage {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
  remove(key: string): Promise<void>
  keys(): Promise<string[]>
  list(): Promise<{ key: string; value: unknown }[]>
}

export interface PluginStoragePort {
  read(pluginId: string): Promise<Record<string, unknown>>
  write(pluginId: string, data: Record<string, unknown>): Promise<void>
}

// 配额与 key 规则直接复用 schema 常量：插件数据 key 的唯一契约是 PLUGIN_DATA_KEY_RE。
export const PLUGIN_STORAGE_LIMITS = {
  valueBytes: PLUGIN_LIMITS.pluginDataValueMaxBytes,
  pluginBytes: PLUGIN_LIMITS.pluginDataPerPluginMaxBytes,
  keyPattern: PLUGIN_DATA_KEY_RE,
} as const

export interface PluginContext {
  readonly pluginId: string
  readonly manifest: PluginManifest
  readonly locale: PluginLocale
  /** 解析 `$key` 文本（当前 locale → zh-Hans → en → 原 key）。 */
  t(raw: string): string
  getConfig(): PluginConfigValues
  effect(fn: () => void | (() => void)): void
  on<N extends PluginHookName>(event: N, handler: PluginHookHandler<N>): void
  contributePrompt(prompt: PluginPromptContribution): void
  contributeCommand(command: PluginCommandContribution): void
  contributeReportTemplate(template: PluginReportTemplateContribution): void
  contributeWidget(widget: PluginWidgetContribution): void
  emit(event: string, payload?: unknown): void
  readonly storage: PluginStorage
}

export interface RuntimeSink {
  registerPrompt(pluginId: string, prompt: PluginPromptContribution): void
  registerCommand(pluginId: string, command: PluginCommandContribution): void
  registerReportTemplate(pluginId: string, template: PluginReportTemplateContribution): void
  registerWidget(pluginId: string, widget: PluginWidgetContribution): void
  /** 摘除该插件的全部代码贡献（停用 / 重放 / 失败回滚）。 */
  unregisterPlugin(pluginId: string): void
}

export interface RuntimeDeps {
  sink: RuntimeSink
  hooks: PluginHookBus
  getLocale: () => PluginLocale
  storage?: PluginStoragePort
  onError?: (pluginId: string, context: string, error: unknown) => void
  onProblem?: (problem: PluginProblem) => void
}

export interface RuntimeSyncInput {
  /** 未出现的插件取清单 enabledByDefault。 */
  enabled?: Record<string, boolean>
  /** 已解析的生效配置（含默认值）。 */
  configs?: Record<string, PluginConfigValues>
  /** 不可兼容（minAppVersion 不满足）的插件 id：不 apply。 */
  incompatible?: Record<string, boolean>
}

export type RuntimePluginStatus = 'active' | 'disabled' | 'failed'

export interface RuntimeSyncResult {
  status: Record<string, RuntimePluginStatus>
  problems: PluginProblem[]
}

interface RuntimeState {
  status: RuntimePluginStatus
  fingerprint: string
  disposers: (() => void)[]
  /** 最近一次 `apply-failed` 问题：同指纹重复 sync 时仍要回报，不能只在失败那一轮返回。 */
  problem?: PluginProblem
}

const CAPABILITY_FOR_CONTRIBUTION = {
  prompt: 'ai.prompt',
  command: 'ui.palette',
  reportTemplate: 'report.template',
  widget: 'ui.widget',
} as const

function jsonBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length
}

export class PluginRuntime {
  private readonly deps: RuntimeDeps
  private readonly states = new Map<string, RuntimeState>()
  private readonly eventListeners = new Map<string, ((payload: unknown) => void)[]>()
  private readonly storages = new Map<string, Record<string, unknown>>()

  constructor(deps: RuntimeDeps) {
    this.deps = deps
  }

  private dispose(pluginId: string): void {
    const state = this.states.get(pluginId)
    if (state) {
      for (const disposer of [...state.disposers].reverse()) {
        try {
          disposer()
        } catch (error) {
          this.deps.onError?.(pluginId, 'dispose', error)
        }
      }
      state.disposers = []
    }
    this.deps.hooks.clearPlugin(pluginId)
    this.deps.sink.unregisterPlugin(pluginId)
  }

  private makeStorage(pluginId: string, inject: readonly PluginInject[], manifest: PluginManifest): PluginStorage {
    const guard = (): void => {
      if (!manifest.capabilities.includes('storage')) {
        throw new PluginContributionError(pluginId, 'capability-missing', '缺少能力 storage：插件私有 KV')
      }
      if (!inject.includes('storage')) {
        throw new PluginContributionError(pluginId, 'inject-missing', '未注入 storage：插件私有 KV')
      }
      if (!this.deps.storage) {
        throw new PluginContributionError(pluginId, 'capability-missing', '宿主未提供 storage 端口')
      }
    }
    const load = async (): Promise<Record<string, unknown>> => {
      guard()
      let data = this.storages.get(pluginId)
      if (!data) {
        data = { ...(await this.deps.storage!.read(pluginId)) }
        this.storages.set(pluginId, data)
      }
      return data
    }
    const persist = async (data: Record<string, unknown>): Promise<void> => {
      this.storages.set(pluginId, data)
      await this.deps.storage!.write(pluginId, data)
    }
    const assertKey = (key: string): void => {
      if (!PLUGIN_STORAGE_LIMITS.keyPattern.test(key)) {
        throw new PluginContributionError(pluginId, 'invalid-storage-key', `非法存储 key：${key}`)
      }
    }
    const totalBytes = (data: Record<string, unknown>): number =>
      Object.entries(data).reduce((sum, [key, value]) => sum + jsonBytes(key) + jsonBytes(value), 0)
    return {
      get: async (key) => {
        assertKey(key)
        return (await load())[key]
      },
      set: async (key, value) => {
        assertKey(key)
        const data = await load()
        const serialized = JSON.stringify(value)
        if (serialized === undefined) {
          throw new PluginContributionError(pluginId, 'storage-quota', '存储值必须可 JSON 序列化')
        }
        const bytes = new TextEncoder().encode(serialized).length
        if (bytes > PLUGIN_STORAGE_LIMITS.valueBytes) {
          throw new PluginContributionError(pluginId, 'storage-quota', '单个存储值超过 8 KB')
        }
        const next = { ...data, [key]: JSON.parse(serialized) as unknown }
        if (totalBytes(next) > PLUGIN_STORAGE_LIMITS.pluginBytes) {
          throw new PluginContributionError(pluginId, 'storage-quota', '插件私有数据总量超过 256 KB')
        }
        await persist(next)
      },
      remove: async (key) => {
        assertKey(key)
        const data = await load()
        if (!(key in data)) return
        const next = { ...data }
        delete next[key]
        await persist(next)
      },
      keys: async () => Object.keys(await load()),
      list: async () =>
        Object.entries(await load()).map(([key, value]) => ({ key, value })),
    }
  }

  private createContext(
    manifest: PluginManifest,
    inject: readonly PluginInject[],
    state: RuntimeState,
    config: PluginConfigValues,
  ): PluginContext {
    const pluginId = manifest.id
    const needCapability = (cap: string, what: string): void => {
      if (!manifest.capabilities.includes(cap)) {
        throw new PluginContributionError(pluginId, 'capability-missing', `缺少能力 ${cap}：${what}`)
      }
    }
    const needInject = (name: PluginInject, what: string): void => {
      if (!inject.includes(name)) {
        throw new PluginContributionError(pluginId, 'inject-missing', `未注入 ${name}：${what}`)
      }
    }
    const storage = this.makeStorage(pluginId, inject, manifest)
    const getLocale = this.deps.getLocale
    const ctx: PluginContext = {
      pluginId,
      manifest,
      get locale(): PluginLocale {
        return getLocale()
      },
      t: (raw) => resolvePluginText(pluginId, raw, manifest.contributes.i18n, this.deps.getLocale()),
      getConfig: () => {
        needInject('config', 'getConfig')
        return { ...config }
      },
      effect: (fn) => {
        const disposer = fn()
        if (typeof disposer === 'function') state.disposers.push(disposer)
      },
      on: (event, handler) => {
        needInject('events', `on(${event})`)
        this.deps.hooks.register(pluginId, event, handler)
      },
      contributePrompt: (prompt) => {
        needCapability(CAPABILITY_FOR_CONTRIBUTION.prompt, 'contributePrompt')
        this.deps.sink.registerPrompt(pluginId, prompt)
      },
      contributeCommand: (command) => {
        needCapability(CAPABILITY_FOR_CONTRIBUTION.command, 'contributeCommand')
        this.deps.sink.registerCommand(pluginId, command)
      },
      contributeReportTemplate: (template) => {
        needCapability(CAPABILITY_FOR_CONTRIBUTION.reportTemplate, 'contributeReportTemplate')
        this.deps.sink.registerReportTemplate(pluginId, template)
      },
      contributeWidget: (widget) => {
        needCapability(CAPABILITY_FOR_CONTRIBUTION.widget, 'contributeWidget')
        this.deps.sink.registerWidget(pluginId, widget)
      },
      emit: (event, payload) => {
        needInject('events', `emit(${event})`)
        this.emit(event, payload)
      },
      storage,
    }
    return ctx
  }

  sync(defs: readonly DefinedPlugin[], input: RuntimeSyncInput = {}): RuntimeSyncResult {
    const status: Record<string, RuntimePluginStatus> = {}
    const problems: PluginProblem[] = []
    const seen = new Set<string>()
    for (const def of defs) {
      const parsed = pluginManifestSchema.safeParse(def.manifest)
      if (!parsed.success) {
        const id = String((def.manifest as { id?: unknown }).id ?? 'unknown')
        this.deps.onError?.(id, 'manifest', parsed.error)
        continue
      }
      const manifest = parsed.data
      const id = manifest.id
      seen.add(id)
      const enabled = input.enabled?.[id] ?? manifest.enabledByDefault
      const incompatible = input.incompatible?.[id] ?? false
      if (!enabled || incompatible) {
        if (this.states.get(id)?.status === 'active') this.dispose(id)
        this.states.set(id, { status: 'disabled', fingerprint: '', disposers: [] })
        status[id] = 'disabled'
        continue
      }
      const config = input.configs?.[id] ?? { ...manifest.settings }
      const fingerprint = canonicalJson({ version: manifest.version, config })
      const previous = this.states.get(id)
      if (previous && previous.status === 'active' && previous.fingerprint === fingerprint) {
        status[id] = 'active'
        continue
      }
      if (previous && previous.status === 'failed' && previous.fingerprint === fingerprint) {
        if (previous.problem) problems.push(previous.problem)
        status[id] = 'failed'
        continue
      }
      this.dispose(id)
      const state: RuntimeState = { status: 'active', fingerprint, disposers: [] }
      this.states.set(id, state)
      try {
        const ctx = this.createContext(manifest, def.inject ?? ['config', 'events'], state, config)
        def.apply(ctx)
        status[id] = 'active'
      } catch (error) {
        this.dispose(id)
        const problem: PluginProblem = {
          pluginId: id,
          code: 'apply-failed',
          message: error instanceof Error ? error.message : String(error),
          severity: 'error',
        }
        this.states.set(id, { status: 'failed', fingerprint, disposers: [], problem })
        status[id] = 'failed'
        this.deps.onError?.(id, 'apply', error)
        problems.push(problem)
        this.deps.onProblem?.(problem)
      }
    }
    // 已不在 defs 中的旧插件：清理残留监听与贡献
    for (const id of [...this.states.keys()]) {
      if (!seen.has(id)) {
        this.dispose(id)
        this.states.delete(id)
      }
    }
    return { status, problems }
  }

  statusOf(pluginId: string): RuntimePluginStatus | undefined {
    return this.states.get(pluginId)?.status
  }

  /** 宿主侧事件订阅（相当于 `HostEvents.on`），返回取消函数。 */
  onEvent(event: string, listener: (payload: unknown) => void): () => void {
    const list = this.eventListeners.get(event) ?? []
    list.push(listener)
    this.eventListeners.set(event, list)
    return () => {
      const current = this.eventListeners.get(event)
      if (!current) return
      const index = current.indexOf(listener)
      if (index >= 0) current.splice(index, 1)
    }
  }

  /** 同步广播事件；任一监听器抛错只上报，不影响其它监听器。 */
  emit(event: string, payload?: unknown): void {
    for (const listener of [...(this.eventListeners.get(event) ?? [])]) {
      try {
        listener(payload)
      } catch (error) {
        this.deps.onError?.('host', `emit(${event})`, error)
      }
    }
  }

  /** 跨 active 插件按注册顺序执行一条 hook 链（异常隔离）。 */
  async waterfall<N extends PluginHookName>(
    event: N,
    payload: PluginHookMap[N],
  ): Promise<PluginHookMap[N]> {
    const handlers: unknown[] = []
    for (const [id, state] of this.states) {
      if (state.status !== 'active') continue
      handlers.push(...this.deps.hooks.handlersFor(id, event))
    }
    return runHookChain<N>(handlers as never[], payload, (error) => {
      this.deps.onError?.('host', `waterfall(${event})`, error)
    })
  }
}
