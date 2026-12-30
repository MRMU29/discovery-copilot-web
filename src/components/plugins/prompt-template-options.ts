import { resolvePluginText } from '@/plugins/text'
import type {
  PluginLocale,
  PluginPromptTemplate,
  PluginRegistrySnapshot,
  PromptTask,
} from '@/schemas/plugin'

export interface PromptTemplateOption {
  ref: string
  title: string
  pluginId: string
  pluginName: string
  description: string
  instruction: string
  template: PluginPromptTemplate
}

export function promptTemplateRef(pluginId: string, tplId: string): string {
  return `plugin:${pluginId}:${tplId}`
}

/** 从插件快照中取出某 task 的所有生效模板（快照的 activeContributions 已过滤启用状态）。 */
export function promptTemplateOptions(
  snapshot: PluginRegistrySnapshot,
  task: PromptTask,
  locale: PluginLocale,
): PromptTemplateOption[] {
  const out: PromptTemplateOption[] = []
  for (const plugin of snapshot.plugins) {
    const dict = plugin.manifest.contributes.i18n
    const pluginName = resolvePluginText(plugin.id, plugin.name, dict, locale)
    for (const prompt of plugin.activeContributions.prompts) {
      if (prompt.task !== task) continue
      const title = resolvePluginText(plugin.id, prompt.title, dict, locale)
      const description = resolvePluginText(plugin.id, prompt.description, dict, locale)
      out.push({
        ref: promptTemplateRef(plugin.id, prompt.id),
        title,
        pluginId: plugin.id,
        pluginName,
        description,
        instruction: prompt.instruction,
        template: {
          pluginId: plugin.id,
          tplId: prompt.id,
          version: prompt.version,
          task: prompt.task,
          title,
          description,
          instruction: prompt.instruction,
        },
      })
    }
  }
  return out
}

/** `plugin:<id>:<tpl>` → 模板标题；查不到返回 null（调用方回退原 id）。 */
export function resolvePluginPromptTitle(
  snapshot: PluginRegistrySnapshot,
  promptId: string,
  locale: PluginLocale,
): string | null {
  const match = /^plugin:([^:]+):([^:]+)$/.exec(promptId)
  if (!match) return null
  const [, pluginId, tplId] = match
  const plugin = snapshot.plugins.find((item) => item.id === pluginId)
  if (!plugin) return null
  const prompt = plugin.contributions.prompts.find((item) => item.id === tplId)
  if (!prompt) return null
  return resolvePluginText(pluginId, prompt.title, plugin.manifest.contributes.i18n, locale)
}
