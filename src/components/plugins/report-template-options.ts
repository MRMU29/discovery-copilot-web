import { resolvePluginText } from '@/plugins/text'
import type {
  PluginLocale,
  PluginRegistrySnapshot,
  ResolvedReportTemplate,
} from '@/schemas/plugin'

/** 从快照解析生效的报告模板（仅 active 插件）。 */
export function reportTemplateOptions(
  snapshot: PluginRegistrySnapshot,
  locale: PluginLocale,
): ResolvedReportTemplate[] {
  const out: ResolvedReportTemplate[] = []
  for (const plugin of snapshot.plugins) {
    if (plugin.status !== 'active') continue
    const dict = plugin.manifest.contributes.i18n
    const pluginName = resolvePluginText(plugin.id, plugin.name, dict, locale)
    for (const template of plugin.manifest.contributes.reportTemplates ?? []) {
      out.push({
        ref: `plugin:${plugin.id}:${template.id}`,
        pluginId: plugin.id,
        pluginName,
        title: resolvePluginText(plugin.id, template.title, dict, locale),
        description: resolvePluginText(plugin.id, template.description, dict, locale),
        sections: template.sections.map((section) => ({
          heading: resolvePluginText(plugin.id, section.heading, dict, locale),
          ...(section.hint !== undefined
            ? { hint: resolvePluginText(plugin.id, section.hint, dict, locale) }
            : {}),
        })),
      })
    }
  }
  return out
}

/** 模板 → 新建报告的初始正文（每节一个 `## heading` + 空行；hint 不写入正文）。 */
export function buildReportTemplateContent(template: Pick<ResolvedReportTemplate, 'sections'>): string {
  return template.sections.map((section) => `## ${section.heading}\n\n`).join('')
}
