import type { PluginManifestInput } from '@/schemas/plugin'
import type { DefinedPlugin } from '@/plugins/runtime'

/** 内置（Tier A）代码插件登记项：清单 + `definePlugin` 定义，由 `PluginRuntime` 统一 apply/回滚/重放。 */
export interface BundledPlugin {
  manifest: PluginManifestInput
  plugin: DefinedPlugin
}
