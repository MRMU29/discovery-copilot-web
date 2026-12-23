import { useLiveQuery } from 'dexie-react-hooks'
import type { PluginWidgetData } from '@/schemas/plugin'
import { runWidgetQueries, type PluginMetricScope } from '@/services/plugin-metrics'

/**
 * 小组件取数 hook：单个小组件一次 liveQuery 批量执行其 1–3 个白名单查询。
 * 任一查询失败返回 null（卡片整体隐藏，不阻塞页面）。
 */
export function usePluginMetrics(
  entries: PluginWidgetData[],
  scope: PluginMetricScope,
): Record<string, unknown> | null | undefined {
  const scopeKey = scope.kind === 'dashboard' ? 'dashboard' : `project:${scope.projectId}`
  const entriesKey = JSON.stringify(entries)
  return useLiveQuery(async () => {
    const parsed = JSON.parse(entriesKey) as PluginWidgetData[]
    const target: PluginMetricScope =
      scope.kind === 'dashboard' ? { kind: 'dashboard' } : { kind: 'project', projectId: scope.projectId }
    return runWidgetQueries(parsed, target)
  }, [entriesKey, scopeKey])
}
