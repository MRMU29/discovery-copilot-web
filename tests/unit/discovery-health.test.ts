import { describe, expect, it } from 'vitest'
import { discoveryHealth, hasNumericThreshold } from '@/lib/discovery-health'
import type { Assumption, Decision, Experiment, OstNode } from '@/schemas/entities'

function assumption(over: Partial<Assumption> & { id: string }): Assumption {
  return {
    projectId: 'p1',
    statement: 'x',
    type: 'value',
    impact: 3,
    risk: 3,
    confidence: null,
    priorityScore: 5,
    status: 'open',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...over,
  } as Assumption
}

function experiment(over: Partial<Experiment> & { id: string }): Experiment {
  return {
    projectId: 'p1',
    assumptionId: null,
    hypothesis: 'x',
    method: 'x',
    successCriteria: null,
    status: 'completed',
    result: null,
    outcome: null,
    metric: '',
    actualValue: '',
    evidenceType: null,
    evidenceStrength: null,
    ifSupported: null,
    ifRefuted: null,
    sources: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...over,
  } as Experiment
}

function node(over: Partial<OstNode> & { id: string; type: OstNode['type'] }): OstNode {
  return {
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

function decision(over: Partial<Decision> & { id: string }): Decision {
  return {
    projectId: 'p1',
    statement: 'x',
    rationale: '',
    decidedAt: '2026-12-01T00:00:00.000Z',
    linkedAssumptionIds: [],
    linkedExperimentIds: [],
    status: 'active',
    supersededAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...over,
  } as Decision
}

describe('hasNumericThreshold', () => {
  it('阈值必须含数字', () => {
    expect(hasNumericThreshold('≥ 9 / 12 人在 3 分钟内完成')).toBe(true)
    expect(hasNumericThreshold('明显提升')).toBe(false)
    expect(hasNumericThreshold(null)).toBe(false)
  })

  it('全角与非拉丁十进制数字也算数字，中文数字不算', () => {
    expect(hasNumericThreshold('至少１２人完成')).toBe(true)
    expect(hasNumericThreshold('٣ 分钟内完成')).toBe(true)
    expect(hasNumericThreshold('转化率提升三成')).toBe(false)
  })
})

describe('discoveryHealth', () => {
  it('空项目全为 0，不报 NaN', () => {
    const health = discoveryHealth({ assumptions: [], experiments: [], nodes: [], decisions: [] })
    expect(health).toMatchObject({
      assumptionsWithEvidence: 0,
      assumptionsTotal: 0,
      experimentsWithThreshold: 0,
      experimentsTotal: 0,
      contestedOpportunities: 0,
      opportunitiesTotal: 0,
      decisionsWithEvidence: 0,
      decisionsTotal: 0,
    })
  })

  it('只有带结论的实验才算证据；归档假设不进分母', () => {
    const health = discoveryHealth({
      assumptions: [
        assumption({ id: 'a1' }),
        assumption({ id: 'a2' }),
        assumption({ id: 'a3', status: 'archived' }),
      ],
      experiments: [
        experiment({ id: 'e1', assumptionId: 'a1', outcome: 'refuted' }),
        experiment({ id: 'e2', assumptionId: 'a2', outcome: null }),
      ],
      nodes: [],
      decisions: [],
    })
    expect(health.assumptionsWithEvidence).toBe(1)
    expect(health.assumptionsTotal).toBe(2)
  })

  it('两个以上方案才算竞争', () => {
    const health = discoveryHealth({
      assumptions: [],
      experiments: [],
      nodes: [
        node({ id: 'o1', type: 'opportunity' }),
        node({ id: 'o2', type: 'opportunity' }),
        node({ id: 'o3', type: 'opportunity' }),
        node({ id: 's1', type: 'solution', parentId: 'o1' }),
        node({ id: 's2', type: 'solution', parentId: 'o1' }),
        node({ id: 's3', type: 'solution', parentId: 'o2' }),
      ],
      decisions: [],
    })
    expect(health.contestedOpportunities).toBe(1)
    expect(health.opportunitiesTotal).toBe(3)
  })

  it('决策依据看关联实验有没有结论，失效 id 不算', () => {
    const health = discoveryHealth({
      assumptions: [],
      experiments: [experiment({ id: 'e1', outcome: 'supported' }), experiment({ id: 'e2', outcome: null })],
      nodes: [],
      decisions: [
        decision({ id: 'd1', linkedExperimentIds: ['e1'] }),
        decision({ id: 'd2', linkedExperimentIds: ['e2'] }),
        decision({ id: 'd3', linkedExperimentIds: ['missing'] }),
        decision({ id: 'd4' }),
      ],
    })
    expect(health.decisionsWithEvidence).toBe(1)
    expect(health.decisionsTotal).toBe(4)
  })
})
