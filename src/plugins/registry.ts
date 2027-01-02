import { translate } from '@/lib/i18n'
import {
  PLUGIN_LIMITS,
  PluginConfigError,
  type PluginConfigField,
  type PluginConfigValues,
  type PluginContributionCounts,
  type PluginContributions,
  type PluginInstallRow,
  type PluginLocale,
  type PluginManifest,
  type PluginPrefRow,
  type PluginProblem,
  type PluginRegistrySnapshot,
  type PluginRuntimeInfo,
  type PluginRuntimeStatus,
  type PluginTier,
  type ResolvedReportTemplate,
  type ResolvedWidget,
} from '@/schemas/plugin'
import type { BundledPlugin } from '@/plugins/host'
import {
  PluginRuntime,
  type DefinedPlugin,
  type PluginStoragePort,
  type RuntimePluginStatus,
  type RuntimeSink,
} from '@/plugins/runtime'
import {
  PluginHookBus,
  runHookChain,
  type PluginHookMap,
  type PluginHookName,
} from '@/plugins/hooks'
import type { PluginStorePort } from '@/plugins/ports'
import { satisfiesMinApp } from '@/plugins/semver'
import { canonicalJson } from '@/plugins/text'
import { buildProblem, validatePluginPackage, type ValidatePluginResult } from '@/plugins/validate'

export type {
  PluginContributionCounts,
  PluginRegistrySnapshot,
  PluginRuntimeInfo,
  PluginRuntimeStatus,
  PluginTier,
  ResolvedReportTemplate,
  ResolvedWidget,
}

export interface PluginRegistryDeps {
  ports: PluginStorePort
  appVersion: string
  getLocale: () => PluginLocale
  bundled?: readonly BundledPlugin[]
  onError?: (pluginId: string, context: string, error: unknown) => void
}

type Contributions = PluginContributions

interface ActiveEntry {
  manifest: PluginManifest
  tier: PluginTier
}

function emptyContributions(): Contributions {
  return { prompts: [], commands: [], reportTemplates: [], panelWidgets: [] }
}

function manifestContributions(manifest: PluginManifest): Contributions {
  const c = manifest.contributes
  return {
    prompts: [...(c.prompts ?? [])],
    commands: [...(c.commands ?? [])],
    reportTemplates: [...(c.reportTemplates ?? [])],
    panelWidgets: [...(c.panelWidgets ?? [])],
  }
}

function mergeContributions(base: Contributions, extra: Contributions): Contributions {
  return {
    prompts: [...base.prompts, ...extra.prompts],
    commands: [...base.commands, ...extra.commands],
    reportTemplates: [...base.reportTemplates, ...extra.reportTemplates],
    panelWidgets: [...base.panelWidgets, ...extra.panelWidgets],
  }
}

function stripBom(text: string): string {
  return text.startsWith('\uFEFF') ? text.slice(1) : text
}

function rawManifestId(manifest: unknown): string | null {
  if (typeof manifest !== 'object' || manifest === null) return null
  const id = (manifest as { id?: unknown }).id
  return typeof id === 'string' ? id : null
}

async function sha256Hex(text: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) return 'sha256:unavailable'
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(text))
  const hex = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
  return `sha256:${hex}`
}

/** 两个来源（内置 / 已安装）共用的清单摘要字段。 */
function manifestSummary(manifest: PluginManifest) {
  return {
    id: manifest.id,
    version: manifest.version,
    name: manifest.name,
    description: manifest.description,
    author: manifest.author,
    license: manifest.license,
    ...(manifest.homepage ? { homepage: manifest.homepage } : {}),
    manifest,
  }
}

function runtimeStatus(enabled: boolean, compatible: boolean, failed = false): PluginRuntimeStatus {
  if (!compatible) return 'incompatible'
  return enabled && !failed ? 'active' : 'disabled'
}

function validateConfigValue(
  pluginId: string,
  key: string,
  field: PluginConfigField,
  value: unknown,
): string | number | boolean {
  switch (field.type) {
    case 'string':
      if (typeof value !== 'string') {
        throw new PluginConfigError(
          'stringType',
          translate('errors.plugins.registry.configStringType', { pluginId, key }),
          {
            key,
            params: { key },
          },
        )
      }
      if (value.length > (field.maxLength ?? 2000)) {
        const max = field.maxLength ?? 2000
        throw new PluginConfigError(
          'stringTooLong',
          translate('errors.plugins.registry.configStringTooLong', { pluginId, key, max }),
          {
            key,
            params: { key, max },
          },
        )
      }
      return value
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new PluginConfigError(
          'numberType',
          translate('errors.plugins.registry.configNumberType', { pluginId, key }),
          {
            key,
            params: { key },
          },
        )
      }
      if (field.min !== undefined && value < field.min) {
        throw new PluginConfigError(
          'numberMin',
          translate('errors.plugins.registry.configNumberMin', { pluginId, key, min: field.min }),
          {
            key,
            params: { key, min: field.min },
          },
        )
      }
      if (field.max !== undefined && value > field.max) {
        throw new PluginConfigError(
          'numberMax',
          translate('errors.plugins.registry.configNumberMax', { pluginId, key, max: field.max }),
          {
            key,
            params: { key, max: field.max },
          },
        )
      }
      return value
    case 'boolean':
      if (typeof value !== 'boolean') {
        throw new PluginConfigError(
          'booleanType',
          translate('errors.plugins.registry.configBooleanType', { pluginId, key }),
          {
            key,
            params: { key },
          },
        )
      }
      return value
    case 'enum':
      if (typeof value !== 'string' || !field.options.some((option) => option.value === value)) {
        throw new PluginConfigError(
          'enumValue',
          translate('errors.plugins.registry.configEnumValue', { pluginId, key }),
          {
            key,
            params: { key },
          },
        )
      }
      return value
  }
}

export class PluginRegistry {
  private readonly ports: PluginStorePort
  private readonly appVersion: string
  private readonly getLocale: () => PluginLocale
  private readonly bundledDefs: readonly BundledPlugin[]
  private readonly onError: (pluginId: string, context: string, error: unknown) => void
  private readonly hooks = new PluginHookBus()
  private readonly listeners = new Set<() => void>()

  private bundledManifests = new Map<string, PluginManifest>()
  private codeContribs = new Map<string, Contributions>()
  private runtimeStates = new Map<string, RuntimePluginStatus>()
  private runtimeProblems: PluginProblem[] = []
  private installs = new Map<string, PluginInstallRow>()
  private prefs = new Map<string, PluginPrefRow>()
  private initialized = false
  private snapshotCache: PluginRegistrySnapshot = { initialized: false, plugins: [], problems: [] }

  private readonly sink: RuntimeSink = {
    registerPrompt: (pluginId, prompt) => {
      const contribs = this.ensureCodeContribs(pluginId)
      contribs.prompts.push(prompt)
    },
    registerCommand: (pluginId, command) => {
      const contribs = this.ensureCodeContribs(pluginId)
      contribs.commands.push(command)
    },
    registerReportTemplate: (pluginId, template) => {
      const contribs = this.ensureCodeContribs(pluginId)
      contribs.reportTemplates.push(template)
    },
    registerWidget: (pluginId, widget) => {
      const contribs = this.ensureCodeContribs(pluginId)
      contribs.panelWidgets.push(widget)
    },
    unregisterPlugin: (pluginId) => {
      this.hooks.clearPlugin(pluginId)
      this.codeContribs.set(pluginId, emptyContributions())
    },
  }

  constructor(deps: PluginRegistryDeps) {
    this.ports = deps.ports
    this.appVersion = deps.appVersion
    this.getLocale = deps.getLocale
    this.bundledDefs = deps.bundled ?? []
    this.onError = deps.onError ?? (() => {})
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): PluginRegistrySnapshot => this.snapshotCache

  private ensureCodeContribs(pluginId: string): Contributions {
    let contribs = this.codeContribs.get(pluginId)
    if (!contribs) {
      contribs = emptyContributions()
      this.codeContribs.set(pluginId, contribs)
    }
    return contribs
  }

  private loadBundled(): void {
    const defs = this.bundledDefs
    const allIds = defs.map((def) => rawManifestId(def.manifest) ?? '')
    this.bundledManifests = new Map()
    this.codeContribs = new Map()
    this.hooks.clear()
    this.runtimeStates = new Map()
    this.runtimeProblems = []
    const runtimeDefs: DefinedPlugin[] = []
    const enabledInput: Record<string, boolean> = {}
    const configsInput: Record<string, PluginConfigValues> = {}
    const incompatibleInput: Record<string, boolean> = {}
    for (const def of defs) {
      const id = rawManifestId(def.manifest) ?? ''
      const result = validatePluginPackage(JSON.stringify(def.manifest), {
        appVersion: this.appVersion,
        bundledIds: allIds.filter((other) => other !== id),
        installed: [],
        source: 'bundled',
        tier: 'bundled',
      })
      if (!result.ok || !result.manifest) {
        const detail = result.problems.map((problem) => `${problem.code}: ${problem.message}`).join('; ')
        throw new Error(
          translate('errors.plugins.registry.bundledInvalid', { id: id || '(unknown)', detail }),
        )
      }
      const manifest = result.manifest
      this.bundledManifests.set(manifest.id, manifest)
      this.codeContribs.set(manifest.id, emptyContributions())
      runtimeDefs.push(def.plugin)
      enabledInput[manifest.id] = this.isEnabled(manifest)
      configsInput[manifest.id] = this.configOf(manifest.id, manifest)
      incompatibleInput[manifest.id] = !this.isCompatible(manifest)
    }
    if (runtimeDefs.length > 0) {
      const runtime = new PluginRuntime({
        sink: this.sink,
        hooks: this.hooks,
        getLocale: this.getLocale,
        storage: this.runtimeStoragePort(),
        onError: (pluginId, context, error) => this.onError(pluginId, context, error),
      })
      const result = runtime.sync(runtimeDefs, {
        enabled: enabledInput,
        configs: configsInput,
        incompatible: incompatibleInput,
      })
      this.runtimeStates = new Map(Object.entries(result.status))
      this.runtimeProblems = [...result.problems]
    }
  }

  /** 把 Dexie 的 plugin_data 端口适配成 runtime 的按插件读写 KV 视图。 */
  private runtimeStoragePort(): PluginStoragePort {
    const data = this.ports.data
    return {
      read: async (pluginId) => {
        const rows = await data.byPlugin(pluginId)
        return Object.fromEntries(rows.map((row) => [row.key, row.value]))
      },
      write: async (pluginId, next) => {
        const rows = await data.byPlugin(pluginId)
        const previous = new Map(rows.map((row) => [row.key, row.value]))
        for (const row of rows) {
          if (!(row.key in next)) await data.deleteKey(pluginId, row.key)
        }
        const now = new Date().toISOString()
        for (const [key, value] of Object.entries(next)) {
          if (!previous.has(key) || JSON.stringify(previous.get(key)) !== JSON.stringify(value)) {
            await data.put({ pluginId, key, value, updatedAt: now })
          }
        }
      },
    }
  }

  async hydrate(): Promise<void> {
    const [installs, prefs] = await Promise.all([this.ports.install.all(), this.ports.prefs.all()])
    this.installs = new Map(installs.map((row) => [row.id, row]))
    this.prefs = new Map(prefs.map((row) => [row.pluginId, row]))
    this.loadBundled()
    this.initialized = true
    this.notify()
  }

  /** 重新读取存储并重挂内置插件（维护操作清表后调用）。 */
  async reload(): Promise<void> {
    await this.hydrate()
  }

  private notify(): void {
    this.snapshotCache = {
      initialized: this.initialized,
      plugins: this.buildPlugins(),
      problems: [...this.runtimeProblems],
    }
    for (const listener of this.listeners) listener()
  }

  private manifestOf(pluginId: string): PluginManifest | undefined {
    return this.installs.get(pluginId)?.manifest ?? this.bundledManifests.get(pluginId)
  }

  private isEnabled(manifest: PluginManifest): boolean {
    const pref = this.prefs.get(manifest.id)
    return pref?.enabled ?? manifest.enabledByDefault
  }

  private isCompatible(manifest: PluginManifest): boolean {
    return satisfiesMinApp(manifest.minAppVersion, this.appVersion)
  }

  private configOf(pluginId: string, manifest: PluginManifest): PluginConfigValues {
    const values: PluginConfigValues = { ...manifest.settings }
    for (const [key, field] of Object.entries(manifest.configSchema)) {
      if (field.default !== undefined) values[key] = field.default
    }
    const pref = this.prefs.get(pluginId)
    if (pref) {
      for (const [key, value] of Object.entries(pref.config)) values[key] = value
    }
    return values
  }

  private contributionsOf(manifest: PluginManifest, tier: PluginTier): Contributions {
    const base = manifestContributions(manifest)
    if (tier !== 'builtin') return base
    const code = this.codeContribs.get(manifest.id)
    return code ? mergeContributions(base, code) : base
  }

  private activeEntries(): ActiveEntry[] {
    const entries: ActiveEntry[] = []
    for (const id of this.bundledManifests.keys()) {
      const manifest = this.bundledManifests.get(id)!
      if (this.runtimeStates.get(id) === 'failed') continue
      if (this.isEnabled(manifest) && this.isCompatible(manifest)) {
        entries.push({ manifest, tier: 'builtin' })
      }
    }
    for (const id of [...this.installs.keys()].sort()) {
      const manifest = this.installs.get(id)!.manifest
      if (this.isEnabled(manifest) && this.isCompatible(manifest)) {
        entries.push({ manifest, tier: 'declarative' })
      }
    }
    return entries
  }

  private buildPlugins(): PluginRuntimeInfo[] {
    const out: PluginRuntimeInfo[] = []
    for (const [id, manifest] of this.bundledManifests) {
      const pref = this.prefs.get(id)
      const enabled = this.isEnabled(manifest)
      const compatible = this.isCompatible(manifest)
      const failed = this.runtimeStates.get(id) === 'failed'
      const contributions = failed ? emptyContributions() : this.contributionsOf(manifest, 'builtin')
      const status = runtimeStatus(enabled, compatible, failed)
      out.push({
        ...manifestSummary(manifest),
        tier: 'builtin',
        enabled,
        compatible,
        status,
        integrity: 'builtin',
        ...(pref?.updatedAt ? { updatedAt: pref.updatedAt } : {}),
        contributionCounts: this.countContributions(contributions, manifest),
        contributions,
        activeContributions: status === 'active' ? contributions : emptyContributions(),
      })
    }
    for (const id of [...this.installs.keys()].sort()) {
      const row = this.installs.get(id)!
      const manifest = row.manifest
      const enabled = this.isEnabled(manifest)
      const compatible = this.isCompatible(manifest)
      const contributions = this.contributionsOf(manifest, 'declarative')
      const status = runtimeStatus(enabled, compatible)
      out.push({
        ...manifestSummary(manifest),
        tier: 'declarative',
        enabled,
        compatible,
        status,
        integrity: row.integrity,
        ...(row.sourceFileName ? { sourceFileName: row.sourceFileName } : {}),
        installedAt: row.installedAt,
        updatedAt: row.updatedAt,
        contributionCounts: this.countContributions(contributions, manifest),
        contributions,
        activeContributions: status === 'active' ? contributions : emptyContributions(),
      })
    }
    return out
  }

  private countContributions(contributions: Contributions, manifest: PluginManifest): PluginContributionCounts {
    const i18n = manifest.contributes.i18n
    const i18nKeys = new Set<string>()
    if (i18n) {
      for (const entries of Object.values(i18n)) {
        if (!entries) continue
        for (const key of Object.keys(entries)) i18nKeys.add(key)
      }
    }
    return {
      prompts: contributions.prompts.length,
      commands: contributions.commands.length,
      reportTemplates: contributions.reportTemplates.length,
      panelWidgets: contributions.panelWidgets.length,
      i18nKeys: i18nKeys.size,
    }
  }

  // ---- 校验 / 安装 / 升级 / 卸载 / 启停 / 配置 ----

  validatePackage(text: string, source = 'file'): ValidatePluginResult {
    return validatePluginPackage(text, {
      appVersion: this.appVersion,
      bundledIds: [...this.bundledManifests.keys()],
      installed: [...this.installs.values()].map((row) => ({ id: row.id, version: row.version })),
      source,
    })
  }

  async install(
    text: string,
    opts: { sourceFileName?: string; source?: string } = {},
  ): Promise<ValidatePluginResult> {
    const result = this.validatePackage(text, opts.source ?? 'file')
    if (!result.ok || !result.manifest) return result
    const manifest = result.manifest
    const problems = [...result.problems]
    if (!this.installs.has(manifest.id) && this.installs.size >= PLUGIN_LIMITS.installedPluginsMax) {
      problems.push(
        buildProblem(
          manifest.id,
          'limit-exceeded',
          translate('errors.plugins.registry.installLimit', { max: PLUGIN_LIMITS.installedPluginsMax }),
          'error',
        ),
      )
      return { ok: false, problems }
    }
    const now = new Date().toISOString()
    const existing = this.installs.get(manifest.id)
    const integrity = await sha256Hex(canonicalJson(manifest))
    const row: PluginInstallRow = {
      id: manifest.id,
      version: manifest.version,
      manifest,
      integrity,
      ...(opts.sourceFileName ? { sourceFileName: opts.sourceFileName } : {}),
      installedAt: existing?.installedAt ?? now,
      updatedAt: now,
    }
    await this.ports.install.put(row)
    this.installs.set(row.id, row)
    this.initialized = true
    this.notify()
    return { ok: true, manifest, problems }
  }

  async upgrade(
    text: string,
    opts: { sourceFileName?: string; source?: string } = {},
  ): Promise<ValidatePluginResult> {
    const parsed = (() => {
      try {
        const raw = JSON.parse(stripBom(text)) as { id?: unknown }
        return typeof raw?.id === 'string' ? raw.id : ''
      } catch {
        return ''
      }
    })()
    if (!parsed || !this.installs.has(parsed)) {
      return {
        ok: false,
        problems: [
          buildProblem(
            parsed,
            'manifest-invalid',
            translate('errors.plugins.registry.upgradeNotInstalled', { id: parsed || '(unknown)' }),
            'error',
          ),
        ],
      }
    }
    return this.install(text, { ...opts, source: opts.source ?? 'upgrade' })
  }

  async uninstall(id: string): Promise<boolean> {
    if (this.bundledManifests.has(id) || !this.installs.has(id)) return false
    await this.ports.install.delete(id)
    await this.ports.prefs.delete(id)
    await this.ports.data.deleteByPlugin(id)
    this.installs.delete(id)
    this.prefs.delete(id)
    this.notify()
    return true
  }

  async setEnabled(id: string, enabled: boolean): Promise<void> {
    const manifest = this.manifestOf(id)
    if (!manifest) throw new Error(translate('errors.plugins.registry.unknownPlugin', { id }))
    const existing = this.prefs.get(id)
    const row: PluginPrefRow = {
      pluginId: id,
      enabled,
      config: existing?.config ?? {},
      updatedAt: new Date().toISOString(),
    }
    await this.ports.prefs.put(row)
    this.prefs.set(id, row)
    if (this.bundledManifests.has(id)) this.loadBundled()
    this.notify()
  }

  async setConfig(id: string, patch: Record<string, unknown>): Promise<void> {
    const manifest = this.manifestOf(id)
    if (!manifest) {
      throw new PluginConfigError('unknownPlugin', translate('errors.plugins.registry.unknownPlugin', { id }), {
        params: { pluginId: id },
      })
    }
    const current = this.configOf(id, manifest)
    const next: PluginConfigValues = { ...current }
    for (const [key, value] of Object.entries(patch)) {
      const field = manifest.configSchema[key]
      if (!field) {
        throw new PluginConfigError(
          'unknownKey',
          translate('errors.plugins.registry.unknownConfigKey', { id, key }),
          {
            key,
            params: { key },
          },
        )
      }
      next[key] = validateConfigValue(id, key, field, value)
    }
    const existing = this.prefs.get(id)
    const row: PluginPrefRow = {
      pluginId: id,
      enabled: existing?.enabled ?? manifest.enabledByDefault,
      config: next,
      updatedAt: new Date().toISOString(),
    }
    await this.ports.prefs.put(row)
    this.prefs.set(id, row)
    if (this.bundledManifests.has(id)) this.loadBundled()
    this.notify()
  }

  getConfig(id: string): PluginConfigValues {
    const manifest = this.manifestOf(id)
    return manifest ? this.configOf(id, manifest) : {}
  }

  /** 导出声明式插件清单（canonical JSON，不含 prefs/config/data）；内置插件返回 null。 */
  exportPackage(id: string): string | null {
    if (this.bundledManifests.has(id)) return null
    const row = this.installs.get(id)
    if (!row) return null
    return canonicalJson(row.manifest)
  }

  // ---- Tier A hooks ----

  hasHookHandlers(event: PluginHookName): boolean {
    for (const entry of this.activeEntries()) {
      if (entry.tier !== 'builtin') continue
      if (this.hooks.handlersFor(entry.manifest.id, event).length > 0) return true
    }
    return false
  }

  async runHook<N extends PluginHookName>(event: N, payload: PluginHookMap[N]): Promise<PluginHookMap[N]> {
    let current = payload
    for (const entry of this.activeEntries()) {
      if (entry.tier !== 'builtin') continue
      const handlers: AnyHandler[] = this.hooks.handlersFor(entry.manifest.id, event)
      if (handlers.length === 0) continue
      current = await runHookChain<N>(handlers, current, (error) => {
        this.onError(entry.manifest.id, event, error)
      })
    }
    return current
  }
}

type AnyHandler = (payload: never) => unknown
