import {
  PLUGIN_LIMITS,
  type PluginCommandContribution,
  type PluginConfigField,
  type PluginConfigValues,
  type PluginContributionCounts,
  type PluginInstallRow,
  type PluginLocale,
  type PluginManifest,
  type PluginPrefRow,
  type PluginProblem,
  type PluginPromptContribution,
  type PluginPromptTemplate,
  type PluginRegistrySnapshot,
  type PluginReportTemplateContribution,
  type PluginRuntimeInfo,
  type PluginRuntimeStatus,
  type PluginTier,
  type PluginWidgetContribution,
  type PromptTask,
  type ResolvedPluginCommand,
  type ResolvedReportTemplate,
  type ResolvedWidget,
  type WidgetSlot,
} from '@/schemas/plugin'
import { createPluginHost, type BundledPlugin, type PluginHost, type PluginHostSink } from '@/plugins/host'
import { PluginRuntime, type DefinedPlugin, type PluginStoragePort, type RuntimeSink } from '@/plugins/runtime'
import {
  PluginHookBus,
  runHookChain,
  type PluginHookMap,
  type PluginHookName,
} from '@/plugins/hooks'
import type { PluginStorePort } from '@/plugins/ports'
import { satisfiesMinApp } from '@/plugins/semver'
import { canonicalJson, resolvePluginText } from '@/plugins/text'
import { validatePluginPackage, type ValidatePluginResult } from '@/plugins/validate'

export type {
  PluginContributionCounts,
  PluginRegistrySnapshot,
  PluginRuntimeInfo,
  PluginRuntimeStatus,
  PluginTier,
  ResolvedPluginCommand,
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

interface Contributions {
  prompts: PluginPromptContribution[]
  commands: PluginCommandContribution[]
  reportTemplates: PluginReportTemplateContribution[]
  panelWidgets: PluginWidgetContribution[]
}

interface ActiveEntry {
  manifest: PluginManifest
  tier: PluginTier
  rank: number
  contributions: Contributions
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

export function contributionRef(pluginId: string, itemId: string): string {
  return `plugin:${pluginId}:${itemId}`
}

export function parseContributionRef(ref: string): { pluginId: string; itemId: string } | null {
  const parts = ref.split(':')
  if (parts.length !== 3 || parts[0] !== 'plugin' || !parts[1] || !parts[2]) return null
  return { pluginId: parts[1], itemId: parts[2] }
}

function stripBom(text: string): string {
  return text.startsWith('\uFEFF') ? text.slice(1) : text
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

function makeProblem(
  pluginId: string,
  code: PluginProblem['code'],
  message: string,
  severity: PluginProblem['severity'] = 'error',
  path?: string,
): PluginProblem {
  return path === undefined
    ? { pluginId, code, message, severity }
    : { pluginId, code, message, severity, path }
}

function validateConfigValue(
  pluginId: string,
  key: string,
  field: PluginConfigField,
  value: unknown,
): string | number | boolean {
  switch (field.type) {
    case 'string':
      if (typeof value !== 'string') throw new Error(`插件 ${pluginId} 配置项 ${key} 必须是字符串`)
      if (value.length > (field.maxLength ?? 2000)) {
        throw new Error(`插件 ${pluginId} 配置项 ${key} 超过长度上限 ${field.maxLength ?? 2000}`)
      }
      return value
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error(`插件 ${pluginId} 配置项 ${key} 必须是数字`)
      }
      if (field.min !== undefined && value < field.min) {
        throw new Error(`插件 ${pluginId} 配置项 ${key} 不能小于 ${field.min}`)
      }
      if (field.max !== undefined && value > field.max) {
        throw new Error(`插件 ${pluginId} 配置项 ${key} 不能大于 ${field.max}`)
      }
      return value
    case 'boolean':
      if (typeof value !== 'boolean') throw new Error(`插件 ${pluginId} 配置项 ${key} 必须是布尔值`)
      return value
    case 'enum':
      if (typeof value !== 'string' || !field.options.some((option) => option.value === value)) {
        throw new Error(`插件 ${pluginId} 配置项 ${key} 不在可选值范围内`)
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
  private runtime: PluginRuntime | null = null
  private runtimeStates = new Map<string, 'active' | 'disabled' | 'failed'>()
  private runtimeProblems: PluginProblem[] = []
  private installs = new Map<string, PluginInstallRow>()
  private prefs = new Map<string, PluginPrefRow>()
  private initialized = false
  private snapshotCache: PluginRegistrySnapshot = { initialized: false, plugins: [], problems: [] }

  private readonly sink: PluginHostSink = {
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
    getConfig: (pluginId) => {
      const manifest = this.manifestOf(pluginId)
      return manifest ? this.configOf(pluginId, manifest) : {}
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
    const allIds = defs.map((def) => String((def.manifest as { id?: unknown }).id ?? ''))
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
      const id = String((def.manifest as { id?: unknown }).id ?? '')
      const result = validatePluginPackage(JSON.stringify(def.manifest), {
        appVersion: this.appVersion,
        bundledIds: allIds.filter((other) => other !== id),
        installed: [],
        source: 'bundled',
        tier: 'bundled',
      })
      if (!result.ok || !result.manifest) {
        const detail = result.problems.map((problem) => `${problem.code}: ${problem.message}`).join('; ')
        throw new Error(`内置插件 ${id || '(unknown)'} 清单无效：${detail}`)
      }
      const manifest = result.manifest
      this.bundledManifests.set(manifest.id, manifest)
      this.codeContribs.set(manifest.id, emptyContributions())
      if (def.plugin) {
        runtimeDefs.push(def.plugin)
        enabledInput[manifest.id] = this.isEnabled(manifest)
        configsInput[manifest.id] = this.configOf(manifest.id, manifest)
        incompatibleInput[manifest.id] = !this.isCompatible(manifest)
      } else if (def.activate) {
        const host: PluginHost = createPluginHost({
          pluginId: manifest.id,
          sink: this.sink,
          hooks: this.hooks,
          getLocale: this.getLocale,
        })
        try {
          def.activate(host)
        } catch (error) {
          this.onError(manifest.id, 'activate', error)
        }
      }
    }
    if (runtimeDefs.length > 0) {
      const runtimeSink: RuntimeSink = {
        ...this.sink,
        unregisterPlugin: (pluginId) => {
          this.hooks.clearPlugin(pluginId)
          this.codeContribs.set(pluginId, emptyContributions())
        },
      }
      this.runtime = new PluginRuntime({
        sink: runtimeSink,
        hooks: this.hooks,
        getLocale: this.getLocale,
        storage: this.runtimeStoragePort(),
        onError: (pluginId, context, error) => this.onError(pluginId, context, error),
      })
      const result = this.runtime.sync(runtimeDefs, {
        enabled: enabledInput,
        configs: configsInput,
        incompatible: incompatibleInput,
      })
      this.runtimeStates = new Map(Object.entries(result.status))
      this.runtimeProblems = [...result.problems]
    } else {
      this.runtime = null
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
        const previousKeys = new Set(rows.map((row) => row.key))
        for (const row of rows) {
          if (!(row.key in next)) await data.deleteKey(pluginId, row.key)
        }
        const now = new Date().toISOString()
        for (const [key, value] of Object.entries(next)) {
          if (!previousKeys.has(key) || JSON.stringify(rows.find((row) => row.key === key)?.value) !== JSON.stringify(value)) {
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
    let rank = 0
    for (const id of this.bundledManifests.keys()) {
      const manifest = this.bundledManifests.get(id)!
      if (this.runtimeStates.get(id) === 'failed') {
        rank += 1
        continue
      }
      if (this.isEnabled(manifest) && this.isCompatible(manifest)) {
        entries.push({
          manifest,
          tier: 'builtin',
          rank,
          contributions: this.contributionsOf(manifest, 'builtin'),
        })
      }
      rank += 1
    }
    for (const id of [...this.installs.keys()].sort()) {
      const manifest = this.installs.get(id)!.manifest
      if (this.isEnabled(manifest) && this.isCompatible(manifest)) {
        entries.push({
          manifest,
          tier: 'declarative',
          rank,
          contributions: this.contributionsOf(manifest, 'declarative'),
        })
      }
      rank += 1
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
      out.push({
        id,
        version: manifest.version,
        name: manifest.name,
        description: manifest.description,
        author: manifest.author,
        license: manifest.license,
        ...(manifest.homepage ? { homepage: manifest.homepage } : {}),
        tier: 'builtin',
        enabled,
        compatible,
        status: compatible ? (enabled && !failed ? 'active' : 'disabled') : 'incompatible',
        manifest,
        integrity: 'builtin',
        ...(pref?.updatedAt ? { updatedAt: pref.updatedAt } : {}),
        contributionCounts: this.countContributions(contributions, manifest),
      })
    }
    for (const id of [...this.installs.keys()].sort()) {
      const row = this.installs.get(id)!
      const manifest = row.manifest
      const enabled = this.isEnabled(manifest)
      const compatible = this.isCompatible(manifest)
      const contributions = this.contributionsOf(manifest, 'declarative')
      out.push({
        id,
        version: manifest.version,
        name: manifest.name,
        description: manifest.description,
        author: manifest.author,
        license: manifest.license,
        ...(manifest.homepage ? { homepage: manifest.homepage } : {}),
        tier: 'declarative',
        enabled,
        compatible,
        status: compatible ? (enabled ? 'active' : 'disabled') : 'incompatible',
        manifest,
        integrity: row.integrity,
        ...(row.sourceFileName ? { sourceFileName: row.sourceFileName } : {}),
        installedAt: row.installedAt,
        updatedAt: row.updatedAt,
        contributionCounts: this.countContributions(contributions, manifest),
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

  private pluginText(pluginId: string, raw: string): string {
    const manifest = this.manifestOf(pluginId)
    if (!manifest) return raw
    return resolvePluginText(pluginId, raw, manifest.contributes.i18n, this.getLocale())
  }

  private pluginDisplayName(manifest: PluginManifest): string {
    return resolvePluginText(manifest.id, manifest.name, manifest.contributes.i18n, this.getLocale())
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
        makeProblem(
          manifest.id,
          'limit-exceeded',
          `最多安装 ${PLUGIN_LIMITS.installedPluginsMax} 个外部插件`,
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
        problems: [makeProblem(parsed, 'manifest-invalid', `未安装插件 ${parsed || '(unknown)'}，无法升级`, 'error')],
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
    if (!manifest) throw new Error(`未知插件：${id}`)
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
    if (!manifest) throw new Error(`未知插件：${id}`)
    const current = this.configOf(id, manifest)
    const next: PluginConfigValues = { ...current }
    for (const [key, value] of Object.entries(patch)) {
      const field = manifest.configSchema[key]
      if (!field) throw new Error(`插件 ${id} 未声明配置项：${key}`)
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

  // ---- 贡献解析（只返回 active 插件的贡献）----

  resolvePrompt(task: PromptTask): PluginPromptTemplate[] {
    const out: PluginPromptTemplate[] = []
    for (const entry of this.activeEntries()) {
      for (const prompt of entry.contributions.prompts) {
        if (prompt.task !== task) continue
        out.push({
          pluginId: entry.manifest.id,
          tplId: prompt.id,
          version: prompt.version,
          task: prompt.task,
          title: this.pluginText(entry.manifest.id, prompt.title),
          description: this.pluginText(entry.manifest.id, prompt.description),
          instruction: prompt.instruction,
        })
      }
    }
    return out
  }

  resolvePromptTemplate(ref: string): PluginPromptTemplate | undefined {
    const parsed = parseContributionRef(ref)
    if (!parsed) return undefined
    for (const entry of this.activeEntries()) {
      if (entry.manifest.id !== parsed.pluginId) continue
      const prompt = entry.contributions.prompts.find((item) => item.id === parsed.itemId)
      if (!prompt) continue
      return {
        pluginId: entry.manifest.id,
        tplId: prompt.id,
        version: prompt.version,
        task: prompt.task,
        title: this.pluginText(entry.manifest.id, prompt.title),
        description: this.pluginText(entry.manifest.id, prompt.description),
        instruction: prompt.instruction,
      }
    }
    return undefined
  }

  resolveCommands(): ResolvedPluginCommand[] {
    const out: ResolvedPluginCommand[] = []
    for (const entry of this.activeEntries()) {
      const pluginName = this.pluginDisplayName(entry.manifest)
      for (const command of entry.contributions.commands) {
        out.push({
          ref: contributionRef(entry.manifest.id, command.id),
          pluginId: entry.manifest.id,
          pluginName,
          contribution: command,
          title: this.pluginText(entry.manifest.id, command.title),
          description: this.pluginText(entry.manifest.id, command.description),
        })
      }
    }
    return out
  }

  resolveCommand(ref: string): ResolvedPluginCommand | undefined {
    const parsed = parseContributionRef(ref)
    if (!parsed) return undefined
    return this.resolveCommands().find(
      (item) => item.pluginId === parsed.pluginId && item.contribution.id === parsed.itemId,
    )
  }

  resolveReportTemplates(): ResolvedReportTemplate[] {
    const out: ResolvedReportTemplate[] = []
    for (const entry of this.activeEntries()) {
      const pluginName = this.pluginDisplayName(entry.manifest)
      for (const template of entry.contributions.reportTemplates) {
        out.push({
          ref: contributionRef(entry.manifest.id, template.id),
          pluginId: entry.manifest.id,
          pluginName,
          title: this.pluginText(entry.manifest.id, template.title),
          description: this.pluginText(entry.manifest.id, template.description),
          sections: template.sections.map((section) => ({
            heading: this.pluginText(entry.manifest.id, section.heading),
            ...(section.hint !== undefined
              ? { hint: this.pluginText(entry.manifest.id, section.hint) }
              : {}),
          })),
        })
      }
    }
    return out
  }

  resolveReportTemplate(ref: string): ResolvedReportTemplate | undefined {
    return this.resolveReportTemplates().find((template) => template.ref === ref)
  }

  resolveWidgets(slot: WidgetSlot): ResolvedWidget[] {
    const ranked: { widget: ResolvedWidget; order: number; rank: number; index: number }[] = []
    for (const entry of this.activeEntries()) {
      const pluginName = this.pluginDisplayName(entry.manifest)
      entry.contributions.panelWidgets.forEach((widget, index) => {
        if (widget.slot !== slot) return
        ranked.push({
          widget: {
            ref: contributionRef(entry.manifest.id, widget.id),
            pluginId: entry.manifest.id,
            pluginName,
            contribution: widget,
            title: this.pluginText(entry.manifest.id, widget.title),
            description: this.pluginText(entry.manifest.id, widget.description),
          },
          order: widget.order,
          rank: entry.rank,
          index,
        })
      })
    }
    ranked.sort((a, b) => a.order - b.order || a.rank - b.rank || a.index - b.index)
    return ranked.map((item) => item.widget)
  }

  resolveWidget(ref: string): ResolvedWidget | undefined {
    for (const slot of ['dashboard', 'project.overview'] as const) {
      const found = this.resolveWidgets(slot).find((widget) => widget.ref === ref)
      if (found) return found
    }
    return undefined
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