import { describe, expect, it } from 'vitest'
import { groupMatrixPoints, overlappingPointCount } from '@/lib/matrix-points'
import type { Assumption } from '@/schemas/entities'

function row(partial: Partial<Assumption> & { id: string }): Assumption {
  return {
    id: partial.id,
    projectId: 'p1',
    statement: partial.statement ?? `假设 ${partial.id}`,
    type: partial.type ?? 'value',
    impact: partial.impact ?? 4,
    risk: partial.risk ?? 4,
    confidence: partial.confidence ?? null,
    priorityScore: partial.priorityScore ?? 16,
    status: partial.status ?? 'open',
    sources: partial.sources ?? [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  }
}

describe('groupMatrixPoints（D1 圆点重叠）', () => {
  it('同坐标的假设合并成一个点，不再是像素级重合的多个圆', () => {
    const items = [
      row({ id: 'a', impact: 4, risk: 4 }),
      row({ id: 'b', impact: 4, risk: 4 }),
      row({ id: 'c', impact: 4, risk: 4 }),
    ]
    const points = groupMatrixPoints(items)
    expect(points).toHaveLength(1)
    expect(points[0]!.group).toHaveLength(3)
    expect(points[0]!.x).toBe(4)
    expect(points[0]!.y).toBe(4)
  })

  it('14 条里只有 5 个不同坐标时，点数从 14 降到 5', () => {
    const coords: Array<[number, number]> = [
      [4, 4], [4, 4], [4, 4], [4, 4], [4, 4],
      [3, 3], [3, 3], [3, 3],
      [5, 2], [5, 2],
      [2, 5],
      [1, 1], [1, 1], [1, 1],
    ]
    const items = coords.map(([impact, risk], i) => row({ id: `a${i}`, impact, risk }))
    const points = groupMatrixPoints(items)
    expect(points).toHaveLength(5)
    // 总数守恒：合并不等于丢数据
    expect(points.reduce((sum, p) => sum + p.group.length, 0)).toBe(14)
  })

  it('不同坐标各自成点', () => {
    const points = groupMatrixPoints([row({ id: 'a', impact: 1, risk: 5 }), row({ id: 'b', impact: 5, risk: 1 })])
    expect(points).toHaveLength(2)
  })

  it('代表点优先取「已证伪」——红点最该被看到', () => {
    const points = groupMatrixPoints([
      row({ id: 'ok', impact: 4, risk: 4, status: 'validated', priorityScore: 20 }),
      row({ id: 'dead', impact: 4, risk: 4, status: 'invalidated', priorityScore: 4 }),
    ])
    expect(points[0]!.assumption.id).toBe('dead')
  })

  it('同状态下代表点取优先分高的', () => {
    const points = groupMatrixPoints([
      row({ id: 'low', impact: 4, risk: 4, priorityScore: 4 }),
      row({ id: 'high', impact: 4, risk: 4, priorityScore: 16 }),
    ])
    expect(points[0]!.assumption.id).toBe('high')
  })

  it('面积取组内最大证据缺口（有一条没证据就该显眼）', () => {
    const points = groupMatrixPoints([
      row({ id: 'sure', impact: 4, risk: 4, confidence: 0.9 }),
      row({ id: 'blank', impact: 4, risk: 4, confidence: null }),
    ])
    expect(points[0]!.z).toBe(1)
  })

  it('confidence=0 与 null 在面积上等价（都是满缺口）', () => {
    const zero = groupMatrixPoints([row({ id: 'z', confidence: 0 })])[0]!
    const nul = groupMatrixPoints([row({ id: 'n', confidence: null })])[0]!
    expect(zero.z).toBe(nul.z)
  })

  it('空输入返回空数组', () => {
    expect(groupMatrixPoints([])).toEqual([])
  })

  it('不修改传入的数组顺序（纯函数）', () => {
    const items = [row({ id: 'a' }), row({ id: 'b' })]
    const snapshot = items.map((a) => a.id)
    groupMatrixPoints(items)
    expect(items.map((a) => a.id)).toEqual(snapshot)
  })
})

describe('overlappingPointCount', () => {
  it('只数真正叠了多条的点', () => {
    const points = groupMatrixPoints([
      row({ id: 'a', impact: 4, risk: 4 }),
      row({ id: 'b', impact: 4, risk: 4 }),
      row({ id: 'c', impact: 2, risk: 2 }),
    ])
    expect(overlappingPointCount(points)).toBe(1)
  })

  it('没有重叠时为 0（界面不显示这行说明）', () => {
    const points = groupMatrixPoints([row({ id: 'a', impact: 1, risk: 1 }), row({ id: 'b', impact: 5, risk: 5 })])
    expect(overlappingPointCount(points)).toBe(0)
  })
})
