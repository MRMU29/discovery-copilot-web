const EMPTY = '—'
const MAX_PATH_DEPTH = 3

export function resolveWidgetPath(data: Record<string, unknown>, expr: string): unknown {
  const parts = expr.split('.')
  if (parts.length === 0 || parts.length > MAX_PATH_DEPTH) return undefined
  let current: unknown = data
  for (const part of parts) {
    if (current === null || typeof current !== 'object' || Array.isArray(current)) return undefined
    current = (current as Record<string, unknown>)[part]
  }
  return current
}

export function formatWidgetValue(value: unknown): string {
  if (value === null || value === undefined) return EMPTY
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : EMPTY
  if (typeof value === 'string') return value
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return EMPTY
}

const PATH_EXPR = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*){0,2}$/

/** 只做 `{{dataKey}}` / `{{dataKey.field}}` 路径取数；未知字段与非法表达式渲染 `—`，不执行表达式。 */
export function interpolateWidgetText(text: string, data: Record<string, unknown>): string {
  return text.replace(/\{\{([^{}]*)\}\}/g, (_match, raw: string) => {
    const expr = raw.trim()
    if (!PATH_EXPR.test(expr)) return EMPTY
    return formatWidgetValue(resolveWidgetPath(data, expr))
  })
}

export function interpolateWidgetRow(text: string, row: unknown): string {
  return text.replace(/\{\{([^{}]*)\}\}/g, (_match, raw: string) => {
    const expr = raw.trim()
    if (!/^row\.[a-zA-Z][a-zA-Z0-9_]*$/.test(expr)) return EMPTY
    if (row === null || typeof row !== 'object') return EMPTY
    return formatWidgetValue((row as Record<string, unknown>)[expr.slice(4)])
  })
}

export function resolveWidgetRows(expr: string, data: Record<string, unknown>): unknown[] {
  const match = /^\{\{([a-zA-Z][a-zA-Z0-9_.]*)\}\}$/.exec(expr.trim())
  if (!match) return []
  const value = resolveWidgetPath(data, match[1]!)
  return Array.isArray(value) ? value : []
}

export function widgetRowFallbackText(row: unknown): string {
  if (row === null || typeof row !== 'object') return EMPTY
  const record = row as Record<string, unknown>
  for (const key of ['statement', 'title', 'name', 'id']) {
    const value = record[key]
    if (typeof value === 'string' && value) return value
  }
  return EMPTY
}

export function resolveWidgetNumeric(expr: string, data: Record<string, unknown>): number | null {
  const match = /^\{\{([a-zA-Z][a-zA-Z0-9_.]*)\}\}$/.exec(expr.trim())
  const raw = match ? resolveWidgetPath(data, match[1]!) : Number(expr)
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null
}
