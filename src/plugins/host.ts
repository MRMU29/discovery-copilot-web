import type {
  PluginCommandContribution,
  PluginConfigValues,
  PluginLocale,
  PluginManifestInput,
  PluginPromptContribution,
  PluginReportTemplateContribution,
  PluginWidgetContribution,
} from '@/schemas/plugin'
import type { PluginHookBus, PluginHookHandler, PluginHookName } from '@/plugins/hooks'
import type { DefinedPlugin } from '@/plugins/runtime'

/**
 * Tier A（内置代码插件）宿主 API：内置插件模块通过 `activate(host)` 拿到这个窄对象，
 * 不直接触碰注册表、数据库或 React。
 */
export interface PluginHostSink {
  registerPrompt(pluginId: string, prompt: PluginPromptContribution): void
  registerCommand(pluginId: string, command: PluginCommandContribution): void
  registerReportTemplate(pluginId: string, template: PluginReportTemplateContribution): void
  registerWidget(pluginId: string, widget: PluginWidgetContribution): void
  getConfig(pluginId: string): PluginConfigValues
}

export interface PluginHost {
  getLocale(): PluginLocale
  getConfig(): PluginConfigValues
  on<N extends PluginHookName>(event: N, handler: PluginHookHandler<N>): void
  registerPrompt(prompt: PluginPromptContribution): void
  registerCommand(command: PluginCommandContribution): void
  registerReportTemplate(template: PluginReportTemplateContribution): void
  registerWidget(widget: PluginWidgetContribution): void
}

export interface PluginHostDeps {
  pluginId: string
  sink: PluginHostSink
  hooks: PluginHookBus
  getLocale: () => PluginLocale
}

export interface BundledPlugin {
  manifest: PluginManifestInput
  /** 旧式直接激活（保留给极简内置插件）；新插件请用 `plugin: definePlugin(...)`。 */
  activate?: (host: PluginHost) => void
  /** Tier A `definePlugin` 定义，由 `PluginRuntime` 统一 apply/回滚/重放。 */
  plugin?: DefinedPlugin
}

export function createPluginHost({ pluginId, sink, hooks, getLocale }: PluginHostDeps): PluginHost {
  return {
    getLocale: () => getLocale(),
    getConfig: () => sink.getConfig(pluginId),
    on: (event, handler) => {
      hooks.register(pluginId, event, handler)
    },
    registerPrompt: (prompt) => {
      sink.registerPrompt(pluginId, prompt)
    },
    registerCommand: (command) => {
      sink.registerCommand(pluginId, command)
    },
    registerReportTemplate: (template) => {
      sink.registerReportTemplate(pluginId, template)
    },
    registerWidget: (widget) => {
      sink.registerWidget(pluginId, widget)
    },
  }
}
