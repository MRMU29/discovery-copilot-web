import { Component, type ReactNode } from 'react'
import { usePluginMetrics } from '@/app/hooks/usePluginMetrics'
import { DeclarativeView } from '@/components/plugins/DeclarativeView'
import type { PluginMetricScope } from '@/services/plugin-metrics'
import type { ResolvedWidget } from '@/schemas/plugin'

class WidgetErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}

function WidgetBody({ widget, scope }: { widget: ResolvedWidget; scope: PluginMetricScope }) {
  const data = usePluginMetrics(widget.contribution.data, scope)
  // 无数据 / 查询失败：卡片整体隐藏（不占位、不阻塞页面）。
  if (!data) return null
  return (
    <article
      aria-label={widget.title}
      className="space-y-2 rounded-lg border border-hairline bg-surface-1 p-4 shadow-card sm:p-5"
    >
      <header>
        <h3 className="text-subhead text-ink">{widget.title}</h3>
        {widget.description && <p className="mt-0.5 text-caption text-ink-muted">{widget.description}</p>}
      </header>
      <DeclarativeView view={widget.contribution.view} data={data} />
    </article>
  )
}

/** 单个声明式小组件：取数 → 渲染 → 卡片级错误隔离。 */
export function DeclarativeWidget({ widget, scope }: { widget: ResolvedWidget; scope: PluginMetricScope }) {
  return (
    <WidgetErrorBoundary>
      <WidgetBody widget={widget} scope={scope} />
    </WidgetErrorBoundary>
  )
}
