import { useMemo } from 'react'
import { usePlugins } from '@/app/hooks/usePlugins'
import { getLocale } from '@/lib/i18n'
import type { PluginLocale, WidgetSlot } from '@/schemas/plugin'
import { DeclarativeWidget } from '@/components/plugins/DeclarativeWidget'
import { resolveWidgetsForSlot } from '@/components/plugins/widget-options'
import type { PluginMetricScope } from '@/services/plugin-metrics'

interface PluginWidgetsProps {
  slot: WidgetSlot
  /** project.overview 槽位必传。 */
  projectId?: string
}

/**
 * 槽位挂载组件：槽位内没有生效小组件时返回 null（零渲染/不占位，DOM 与无插件时一致）。
 */
export function PluginWidgets({ slot, projectId }: PluginWidgetsProps) {
  const snapshot = usePlugins()
  const locale = getLocale() as PluginLocale
  const widgets = useMemo(
    () => resolveWidgetsForSlot(snapshot, slot, locale),
    [snapshot, slot, locale],
  )
  if (widgets.length === 0) return null
  const scope: PluginMetricScope =
    slot === 'dashboard' ? { kind: 'dashboard' } : { kind: 'project', projectId: projectId ?? '' }
  if (slot === 'project.overview' && !projectId) return null
  return (
    <section aria-label={slot} className="space-y-3">
      {widgets.map((widget) => (
        <DeclarativeWidget key={widget.ref} widget={widget} scope={scope} />
      ))}
    </section>
  )
}
