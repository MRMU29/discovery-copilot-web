import type { ReactNode } from 'react'
import type { WidgetNode } from '@/schemas/plugin'
import {
  formatWidgetValue,
  interpolateWidgetRow,
  interpolateWidgetText,
  resolveWidgetNumeric,
  resolveWidgetRows,
  widgetRowFallbackText,
} from '@/components/plugins/widget-text'

const EMPTY = '—'

function renderNode(node: WidgetNode, data: Record<string, unknown>, key: number): ReactNode {
  switch (node.type) {
    case 'stack':
      return (
        <div key={key} className="space-y-2">
          {node.children.map((child, index) => renderNode(child, data, index))}
        </div>
      )
    case 'row':
      return (
        <div key={key} className="flex flex-wrap items-stretch gap-2">
          {node.children.map((child, index) => (
            <div key={index} className="min-w-0 flex-1">
              {renderNode(child, data, index)}
            </div>
          ))}
        </div>
      )
    case 'text':
      return (
        <p key={key} className="text-body-sm text-ink-secondary">
          {interpolateWidgetText(node.text, data)}
        </p>
      )
    case 'metric':
      return (
        <div key={key} className="rounded-lg border border-hairline bg-surface-2 px-3 py-2">
          <p className="text-caption text-ink-muted">{interpolateWidgetText(node.label, data)}</p>
          <p className="mt-0.5 text-subhead tabular-nums text-ink">{interpolateWidgetText(node.value, data)}</p>
          {node.hint && <p className="mt-0.5 text-caption text-ink-faint">{interpolateWidgetText(node.hint, data)}</p>}
        </div>
      )
    case 'badge':
      return (
        <span
          key={key}
          className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface-2 px-2 py-0.5 text-caption text-ink-secondary"
        >
          <span>{interpolateWidgetText(node.label, data)}</span>
          <span className="font-semibold text-ink">{interpolateWidgetText(node.value, data)}</span>
        </span>
      )
    case 'list': {
      const rows = resolveWidgetRows(node.items, data)
      if (rows.length === 0) {
        return (
          <p key={key} className="text-caption text-ink-faint">
            {node.empty ?? EMPTY}
          </p>
        )
      }
      return (
        <ul key={key} className="list-disc space-y-1 pl-5 text-body-sm text-ink-secondary">
          {rows.map((row, index) => (
            <li key={index}>
              {node.itemText ? interpolateWidgetRow(node.itemText, row) : widgetRowFallbackText(row)}
            </li>
          ))}
        </ul>
      )
    }
    case 'table': {
      const rows = resolveWidgetRows(node.rows, data)
      return (
        <div key={key} className="overflow-x-auto">
          <table className="w-full text-left text-caption">
            <thead>
              <tr className="border-b border-hairline text-ink-muted">
                {node.columns.map((column) => (
                  <th key={column.field} className="px-2 py-1 font-medium">
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index} className="border-b border-hairline/60 text-ink-secondary">
                  {node.columns.map((column) => (
                    <td key={column.field} className="px-2 py-1">
                      {row !== null && typeof row === 'object'
                        ? formatWidgetValue((row as Record<string, unknown>)[column.field])
                        : EMPTY}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    }
    case 'progress': {
      const numeric = resolveWidgetNumeric(node.value, data) ?? 0
      const max = node.max ?? 1
      const percent = max > 0 ? Math.max(0, Math.min(100, Math.round((numeric / max) * 100))) : 0
      return (
        <div key={key} className="space-y-1">
          <div className="flex items-center justify-between gap-2 text-caption text-ink-muted">
            <span>{interpolateWidgetText(node.label, data)}</span>
            <span className="tabular-nums">{percent}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-surface-3">
            <div className="h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
          </div>
        </div>
      )
    }
    case 'divider':
      return <hr key={key} className="border-hairline" />
  }
}

/** 声明式视图渲染器：9 个白名单组件，纯 React 节点，无 HTML/点击动作。 */
export function DeclarativeView({ view, data }: { view: WidgetNode; data: Record<string, unknown> }) {
  return <>{renderNode(view, data, 0)}</>
}
