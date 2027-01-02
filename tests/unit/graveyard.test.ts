import { describe, expect, it } from 'vitest'
import {
  ALL_GRAVEYARD_TYPES,
  SNIPPET_MAX,
  filterGraveyard,
  invalidatedSummaryByType,
  truncateSnippet,
} from '@/lib/graveyard'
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
    status: partial.status ?? 'invalidated',
    sources: partial.sources ?? [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: partial.updatedAt ?? '2026-12-01T00:00:00.000Z',
  }
}

const rows: Assumption[] = [
  row({ id: 'g1', statement: '用户愿意为自动对账付费', type: 'value', updatedAt: '2026-12-01T00:00:00.000Z' }),
  row({ id: 'g2', statement: '渠道成本可控', type: 'viability', updatedAt: '2026-12-05T00:00:00.000Z' }),
  row({ id: 'g3', statement: '自动催款能减少坏账', type: 'value', updatedAt: '2026-12-10T00:00:00.000Z' }),
  row({ id: 'live', statement: '还在验证的价值假设', type: 'value', status: 'open' }),
  row({ id: 'ok', statement: '已验证的可行性假设', type: 'feasibility', status: 'validated' }),
]

describe('filterGraveyard', () => {
  it('全部类型 → 返回输入的全部条目', () => {
    expect(filterGraveyard(rows, ALL_GRAVEYARD_TYPES).map((a) => a.id)).toEqual([
      'g1',
      'g2',
      'g3',
      'live',
      'ok',
    ])
  })

  it('按类型过滤，保持原有顺序', () => {
    expect(filterGraveyard(rows, 'value').map((a) => a.id)).toEqual(['g1', 'g3', 'live'])
  })

  it('该类型没有条目 → 空数组', () => {
    expect(filterGraveyard(rows, 'legal')).toEqual([])
  })

  it('不改动入参', () => {
    const snapshot = rows.map((a) => a.id)
    filterGraveyard(rows, 'viability')
    expect(rows.map((a) => a.id)).toEqual(snapshot)
  })
})

describe('invalidatedSummaryByType', () => {
  it('只数同类型且已证伪的条目，并给出最近一条', () => {
    const summary = invalidatedSummaryByType(rows, 'value')
    expect(summary.count).toBe(2)
    expect(summary.latest?.id).toBe('g3')
  })

  it('同类型只有一条时也按更新时间选中', () => {
    const summary = invalidatedSummaryByType(rows, 'viability')
    expect(summary.count).toBe(1)
    expect(summary.latest?.id).toBe('g2')
  })

  it('没有已证伪的同类型假设 → count 0 / latest null', () => {
    // feasibility 只有 validated 的一条，不算被推翻
    expect(invalidatedSummaryByType(rows, 'feasibility')).toEqual({ count: 0, latest: null })
    expect(invalidatedSummaryByType(rows, 'legal')).toEqual({ count: 0, latest: null })
  })

  it('更新时间相同 → 稳定取第一条', () => {
    const sameTime = [
      row({ id: 'first', statement: '甲', type: 'value', updatedAt: '2026-12-02T00:00:00.000Z' }),
      row({ id: 'second', statement: '乙', type: 'value', updatedAt: '2026-12-02T00:00:00.000Z' }),
    ]
    expect(invalidatedSummaryByType(sameTime, 'value').latest?.id).toBe('first')
  })
})

describe('truncateSnippet', () => {
  it('未超长时去掉首尾空白后原样返回', () => {
    expect(truncateSnippet('  短陈述  ')).toBe('短陈述')
  })

  it('等于上限时不截断', () => {
    const exact = '甲'.repeat(SNIPPET_MAX)
    expect(truncateSnippet(exact)).toBe(exact)
  })

  it('超过上限时截断并补省略号（max 含省略号，总长 ≤ max）', () => {
    const long = '甲'.repeat(SNIPPET_MAX) + '乙乙乙'
    expect(truncateSnippet(long)).toBe(`${'甲'.repeat(SNIPPET_MAX - 1)}…`)
    expect(truncateSnippet(long).length).toBe(SNIPPET_MAX)
    expect(truncateSnippet(long)).not.toContain('乙')
  })

  it('支持自定义上限', () => {
    expect(truncateSnippet('abcdef', 3)).toBe('ab…')
  })
})
