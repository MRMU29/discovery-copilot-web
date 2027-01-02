import { describe, expect, it } from 'vitest'
import {
  EMPTY_FILTER,
  filterAssumptions,
  isFilterActive,
  matchesQuery,
  shouldExpandGraveyard,
  type AssumptionFilter,
} from '@/lib/assumption-filter'
import type { Assumption } from '@/schemas/entities'

function row(partial: Partial<Assumption> & { id: string; statement: string }): Assumption {
  return {
    id: partial.id,
    projectId: 'p1',
    statement: partial.statement,
    type: partial.type ?? 'value',
    impact: partial.impact ?? 3,
    risk: partial.risk ?? 3,
    confidence: partial.confidence ?? null,
    priorityScore: partial.priorityScore ?? 9,
    status: partial.status ?? 'open',
    sources: partial.sources ?? [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  }
}

const rows: Assumption[] = [
  row({ id: 'a1', statement: '用户愿意为自动催款每月付 30 元', type: 'value' }),
  row({ id: 'a2', statement: '发票能自动识别并归档', type: 'feasibility', status: 'validated' }),
  row({ id: 'a3', statement: '小工作室老板会每天打开这个工具', type: 'value', status: 'testing' }),
  row({ id: 'a4', statement: '报价单能一键生成 PDF', type: 'usability', status: 'archived' }),
]

const filter = (patch: Partial<AssumptionFilter> = {}): AssumptionFilter => ({
  ...EMPTY_FILTER,
  types: new Set(),
  ...patch,
})

describe('matchesQuery', () => {
  it('空白查询不筛', () => {
    expect(matchesQuery(rows[0]!, '')).toBe(true)
    expect(matchesQuery(rows[0]!, '   ')).toBe(true)
  })

  it('子串匹配，大小写不敏感', () => {
    expect(matchesQuery(rows[1]!, '发票')).toBe(true)
    expect(matchesQuery(rows[0]!, '催款')).toBe(true)
    expect(matchesQuery(rows[0]!, '不存在')).toBe(false)
  })
})

describe('filterAssumptions', () => {
  it('空筛选返回全部', () => {
    expect(filterAssumptions(rows, filter()).map((a) => a.id)).toEqual(['a1', 'a2', 'a3', 'a4'])
  })

  it('按查询串过滤', () => {
    expect(filterAssumptions(rows, filter({ query: '发票' })).map((a) => a.id)).toEqual(['a2'])
  })

  it('按类型多选过滤（集合内任一命中）', () => {
    const result = filterAssumptions(rows, filter({ types: new Set(['value', 'usability']) }))
    expect(result.map((a) => a.id)).toEqual(['a1', 'a3', 'a4'])
  })

  it('类型集合为空表示不限类型', () => {
    expect(filterAssumptions(rows, filter({ types: new Set() }))).toHaveLength(4)
  })

  it('状态=待验证只留 open/testing', () => {
    const result = filterAssumptions(rows, filter({ status: 'unverified' }))
    expect(result.map((a) => a.id)).toEqual(['a1', 'a3'])
  })

  it('状态=已验证只留 validated', () => {
    expect(filterAssumptions(rows, filter({ status: 'verified' })).map((a) => a.id)).toEqual(['a2'])
  })

  it('状态=已排除只留 invalidated', () => {
    const withGrave = [...rows, row({ id: 'a5', statement: '已推翻的猜测', status: 'invalidated' })]
    expect(filterAssumptions(withGrave, filter({ status: 'invalidated' })).map((a) => a.id)).toEqual(['a5'])
  })

  it('多个条件是与关系', () => {
    const result = filterAssumptions(
      rows,
      filter({ query: '工具', types: new Set(['value']), status: 'unverified' }),
    )
    expect(result.map((a) => a.id)).toEqual(['a3'])
  })

  it('全部不命中返回空数组', () => {
    expect(filterAssumptions(rows, filter({ query: '不存在的词' }))).toHaveLength(0)
  })
})

describe('isFilterActive', () => {
  it('默认状态不算激活', () => {
    expect(isFilterActive(filter())).toBe(false)
  })

  it('只有空白查询不算激活', () => {
    expect(isFilterActive(filter({ query: '  ' }))).toBe(false)
  })

  it('任一维度非默认即激活', () => {
    expect(isFilterActive(filter({ query: '发票' }))).toBe(true)
    expect(isFilterActive(filter({ types: new Set(['value']) }))).toBe(true)
    expect(isFilterActive(filter({ status: 'verified' }))).toBe(true)
  })
})

describe('shouldExpandGraveyard', () => {
  it('按已排除筛选且有内容时展开', () => {
    expect(shouldExpandGraveyard(filter({ status: 'invalidated' }), 2)).toBe(true)
  })

  it('墓地为空时不展开', () => {
    expect(shouldExpandGraveyard(filter({ status: 'invalidated' }), 0)).toBe(false)
  })

  it('其他筛选状态下不抢着展开', () => {
    expect(shouldExpandGraveyard(filter({ status: 'all' }), 3)).toBe(false)
    expect(shouldExpandGraveyard(filter({ query: '发票' }), 3)).toBe(false)
  })
})
