import type { PluginLocale } from '@/schemas/plugin'

/**
 * 插件文本解析（UI 也允许直接引用本文件，见 arch-check `ui → src/plugins/text.ts`）：
 * - `$key` → 查 `plugin.<pluginId>.<key>` 对应词条，回退链：当前 locale → zh-Hans → en → 原 `$key`
 * - 其它 → 字面量原样返回
 * - 所有文本最终都以 React 文本节点渲染，不解析 HTML / Markdown。
 */

export type PluginTextDict = Partial<Record<PluginLocale, Record<string, string>>>

export function resolvePluginText(
  _pluginId: string,
  raw: string,
  dict: PluginTextDict | undefined,
  locale: PluginLocale,
): string {
  if (!raw.startsWith('$')) return raw
  const key = raw.slice(1)
  if (!key || !dict) return raw
  const current = dict[locale]?.[key]
  if (typeof current === 'string') return current
  const base = dict['zh-Hans']?.[key]
  if (typeof base === 'string') return base
  const english = dict.en?.[key]
  if (typeof english === 'string') return english
  return raw
}

/** 仅替换 `{{name}}` 形式的参数；未知参数保留原样（不抛错）。 */
export function interpolate(text: string, params: Record<string, string | number>): string {
  return text.replace(/\{\{([^{}]*)\}\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
  )
}

/** 键排序的规范 JSON（对象按键字典序、数组保序、省略 undefined 对象字段）。 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`
}
