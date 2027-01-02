import type { AssumptionType } from '@/lib/assumption-meta'
import type { Assumption } from '@/schemas/entities'
import { truncate } from '@/lib/text'

/**
 * 已排除假设（墓地）的检索辅助：按风险类别筛选 + 新建同类型假设时的温和提示。
 *
 * 纯函数，不碰 DOM / db：UI 只负责把状态与数据塞进来，规则在这里被单测钉住。
 */

/** 「全部类型」哨兵：与 8 个风险类别区分开。 */
export type GraveyardTypeFilter = AssumptionType | 'all'

export const ALL_GRAVEYARD_TYPES: GraveyardTypeFilter = 'all'

/**
 * 只作用于墓地列表：上方 live 列表的筛选（`assumption-filter`）与这里互不影响。
 */
export function filterGraveyard(items: Assumption[], typeFilter: GraveyardTypeFilter): Assumption[] {
  if (typeFilter === ALL_GRAVEYARD_TYPES) return items
  return items.filter((a) => a.type === typeFilter)
}

export interface InvalidatedTypeSummary {
  /** 同类型里 status === 'invalidated' 的条数。 */
  count: number
  /** 最近更新的一条（updatedAt 降序）；没有时为 null。 */
  latest: Assumption | null
}

/**
 * 新建假设表单的提示数据：这个项目里同类型的假设已经有多少条被推翻、
 * 最近一条是什么。只统计已证伪（invalidated）的条目，其余状态不算。
 */
export function invalidatedSummaryByType(items: Assumption[], type: AssumptionType): InvalidatedTypeSummary {
  const matches = items.filter((a) => a.type === type && a.status === 'invalidated')
  if (matches.length === 0) return { count: 0, latest: null }
  const latest = matches.reduce((best, cur) => (cur.updatedAt > best.updatedAt ? cur : best))
  return { count: matches.length, latest }
}

/** 提示里的陈述片段上限：全文在假设页底部的墓地里，这里只给一眼能认出的开头。 */
export const SNIPPET_MAX = 40

/** 截断长陈述并补省略号（`max` 含省略号）；未超长时原样返回（去掉首尾空白）。 */
export function truncateSnippet(text: string, max = SNIPPET_MAX): string {
  return truncate(text.trim(), max)
}
