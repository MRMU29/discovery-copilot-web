import { resolvePluginText } from '@/plugins/text'
import type {
  PluginLocale,
  PluginRegistrySnapshot,
  ResolvedWidget,
  WidgetSlot,
} from '@/schemas/plugin'

/** 从快照解析槽位内的小组件（只取 active 插件；按 order 再按插件声明顺序）。 */
export function resolveWidgetsForSlot(
  snapshot: PluginRegistrySnapshot,
  slot: WidgetSlot,
  locale: PluginLocale,
): ResolvedWidget[] {
  const ranked: { widget: ResolvedWidget; order: number; pluginRank: number; index: number }[] = []
  snapshot.plugins.forEach((plugin, pluginRank) => {
    if (plugin.status !== 'active') return
    const dict = plugin.manifest.contributes.i18n
    const pluginName = resolvePluginText(plugin.id, plugin.name, dict, locale)
    ;(plugin.manifest.contributes.panelWidgets ?? []).forEach((widget, index) => {
      if (widget.slot !== slot) return
      ranked.push({
        order: widget.order,
        pluginRank,
        index,
        widget: {
          ref: `plugin:${plugin.id}:${widget.id}`,
          pluginId: plugin.id,
          pluginName,
          contribution: widget,
          title: resolvePluginText(plugin.id, widget.title, dict, locale),
          description: resolvePluginText(plugin.id, widget.description, dict, locale),
        },
      })
    })
  })
  ranked.sort((a, b) => a.order - b.order || a.pluginRank - b.pluginRank || a.index - b.index)
  return ranked.map((entry) => entry.widget)
}
