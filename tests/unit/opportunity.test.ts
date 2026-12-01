import { describe, expect, it } from 'vitest'
import { opportunityScore } from '@/lib/opportunity'
import type { OstNode } from '@/schemas/entities'

function node(over: Partial<OstNode> & { type: OstNode['type'] }): OstNode {
  return {
    id: 'n1',
    projectId: 'p1',
    parentId: null,
    title: 'x',
    position: { x: 0, y: 0 },
    linkedAssumptionId: null,
    linkedExperimentId: null,
    importance: null,
    satisfaction: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    ...over,
  } as OstNode
}

describe('opportunityScore', () => {
  it('重要度 + 未被满足的部分，1–10 区间', () => {
    expect(opportunityScore(node({ type: 'opportunity', importance: 5, satisfaction: 1 }))).toBe(9)
    expect(opportunityScore(node({ type: 'opportunity', importance: 4, satisfaction: 4 }))).toBe(4)
    // 满足度高于重要度时不倒扣
    expect(opportunityScore(node({ type: 'opportunity', importance: 3, satisfaction: 5 }))).toBe(3)
  })

  it('没填满两个维度就算未评分，不猜默认值', () => {
    expect(opportunityScore(node({ type: 'opportunity', importance: 4 }))).toBeNull()
    expect(opportunityScore(node({ type: 'opportunity' }))).toBeNull()
  })

  it('只有机会节点参与打分', () => {
    expect(opportunityScore(node({ type: 'outcome', importance: 5, satisfaction: 1 }))).toBeNull()
    expect(opportunityScore(node({ type: 'solution', importance: 5, satisfaction: 1 }))).toBeNull()
  })
})
