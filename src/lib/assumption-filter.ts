import type { Assumption } from '@/schemas/entities'
import type { AssumptionType } from '@/lib/assumption-meta'

/**
 * 假设列表的筛选。真实项目里 30–50 条假设是常态，14 条就已经滚 4000+px；
 * 之前只能靠 Ctrl+K 找单条，不能「只看价值类且待验证的」。
 *
 * 纯函数，不碰 DOM：UI 只负责把状态塞进来，逻辑在这里被测。
 */

export type StatusFilter = 'all' | 'unverified' | 'verified' | 'invalidated'

export interface AssumptionFilter {
  query: string
  /** 空集合 = 不限类型。 */
  types: Set<AssumptionType>
  status: StatusFilter
}

export const EMPTY_FILTER: AssumptionFilter = {
  query: '',
  types: new Set(),
  status: 'all',
}

/** 「待验证」= 还没被任何实验定论（open / testing）。 */
const UNVERIFIED: ReadonlySet<Assumption['status']> = new Set(['open', 'testing'])

function matchesStatus(assumption: Assumption, status: StatusFilter): boolean {
  switch (status) {
    case 'all':
      return true
    case 'unverified':
      return UNVERIFIED.has(assumption.status)
    case 'verified':
      return assumption.status === 'validated'
    case 'invalidated':
      return assumption.status === 'invalidated'
  }
}

/** 大小写不敏感的子串匹配；空白查询视为「不筛」。 */
export function matchesQuery(assumption: Assumption, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return assumption.statement.toLowerCase().includes(needle)
}

export function filterAssumptions(
  items: Assumption[],
  filter: AssumptionFilter,
): Assumption[] {
  return items.filter(
    (a) =>
      matchesQuery(a, filter.query) &&
      (filter.types.size === 0 || filter.types.has(a.type)) &&
      matchesStatus(a, filter.status),
  )
}

/** 筛选是否处于「什么都没限制」的状态——用来决定要不要显示「清除筛选」。 */
export function isFilterActive(filter: AssumptionFilter): boolean {
  return filter.query.trim() !== '' || filter.types.size > 0 || filter.status !== 'all'
}

/**
 * 墓地默认折叠；一旦按「已排除」筛选，用户明确是在找这些条目，
 * 这时展开它——否则筛选完列表空了，墓地还收着，看起来像「没有结果」。
 */
export function shouldExpandGraveyard(filter: AssumptionFilter, invalidatedCount: number): boolean {
  return filter.status === 'invalidated' && invalidatedCount > 0
}
