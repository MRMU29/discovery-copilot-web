import { describe, expect, it } from 'vitest'
import { buildNextActions, summarizePending } from '@/lib/next-actions'
import type { Assumption, Decision, Experiment } from '@/schemas/entities'

const T0 = '2026-01-01T00:00:00.000Z'

function assumption(over: Partial<Assumption> & { id: string }): Assumption {
  return {
    projectId: 'proj',
    type: 'value',
    statement: `假设 ${over.id}`,
    impact: 3,
    risk: 3,
    confidence: null,
    priorityScore: 9,
    status: 'open',
    sources: [],
    createdAt: T0,
    updatedAt: T0,
    ...over,
  }
}

function experiment(over: Partial<Experiment> & { id: string }): Experiment {
  return {
    projectId: 'proj',
    assumptionId: null,
    hypothesis: `实验 ${over.id}`,
    method: '方法',
    successCriteria: null,
    status: 'planned',
    result: null,
    outcome: null,
    evidenceType: null,
    evidenceStrength: null,
    ifSupported: null,
    ifRefuted: null,
    sources: [],
    metric: '',
    actualValue: '',
    createdAt: T0,
    updatedAt: T0,
    ...over,
  }
}

function decision(over: Partial<Decision> & { id: string }): Decision {
  return {
    projectId: 'proj',
    statement: `决策 ${over.id}`,
    rationale: '',
    decidedAt: T0,
    linkedAssumptionIds: [],
    linkedExperimentIds: [],
    status: 'active',
    supersededAt: null,
    createdAt: T0,
    updatedAt: T0,
    ...over,
  }
}

const run = (assumptions: Assumption[], experiments: Experiment[] = [], decisions: Decision[] = [], limit?: number) =>
  buildNextActions({ assumptions, experiments, decisions, limit })

describe('buildNextActions', () => {
  it('没有实验 → 设计实验', () => {
    const actions = run([assumption({ id: 'a1' })])
    expect(actions).toHaveLength(1)
    expect(actions[0].kind).toBe('design-experiment')
    expect(actions[0].experiment).toBeNull()
  })

  it('只有 planned 实验 → 开始实验', () => {
    const actions = run(
      [assumption({ id: 'a1' })],
      [experiment({ id: 'e1', assumptionId: 'a1', status: 'planned' })],
    )
    expect(actions[0].kind).toBe('run-experiment')
    expect(actions[0].experiment?.id).toBe('e1')
  })

  it('running 且未填结论 → 记录结论', () => {
    const actions = run(
      [assumption({ id: 'a1' })],
      [experiment({ id: 'e1', assumptionId: 'a1', status: 'running' })],
    )
    expect(actions[0].kind).toBe('record-result')
  })

  it('有结论但没决策 → 记录决策', () => {
    const actions = run(
      [assumption({ id: 'a1' })],
      [experiment({ id: 'e1', assumptionId: 'a1', status: 'completed', outcome: 'supported' })],
    )
    expect(actions[0].kind).toBe('record-decision')
    expect(actions[0].experiment?.id).toBe('e1')
  })

  it('已记过 active 决策 → 不再提示', () => {
    const actions = run(
      [assumption({ id: 'a1' })],
      [experiment({ id: 'e1', assumptionId: 'a1', status: 'completed', outcome: 'refuted' })],
      [decision({ id: 'd1', linkedAssumptionIds: ['a1'] })],
    )
    expect(actions).toHaveLength(0)
  })

  it('被推翻的决策不算已记录', () => {
    const actions = run(
      [assumption({ id: 'a1' })],
      [experiment({ id: 'e1', assumptionId: 'a1', status: 'completed', outcome: 'refuted' })],
      [decision({ id: 'd1', linkedAssumptionIds: ['a1'], status: 'superseded' })],
    )
    expect(actions[0].kind).toBe('record-decision')
  })

  it('dropped 实验被忽略，回到设计实验', () => {
    const actions = run(
      [assumption({ id: 'a1' })],
      [experiment({ id: 'e1', assumptionId: 'a1', status: 'dropped' })],
    )
    expect(actions[0].kind).toBe('design-experiment')
  })

  it('跳过 archived / validated / invalidated', () => {
    const actions = run([
      assumption({ id: 'a1', status: 'archived' }),
      assumption({ id: 'a2', status: 'validated' }),
      assumption({ id: 'a3', status: 'invalidated' }),
      assumption({ id: 'a4', status: 'testing' }),
    ])
    expect(actions.map((a) => a.assumption.id)).toEqual(['a4'])
  })

  it('按优先分降序，同分按更新时间', () => {
    const actions = run([
      assumption({ id: 'low', priorityScore: 2 }),
      assumption({ id: 'high', priorityScore: 20 }),
      assumption({ id: 'mid-new', priorityScore: 9, updatedAt: '2026-02-01T00:00:00.000Z' }),
      assumption({ id: 'mid-old', priorityScore: 9, updatedAt: T0 }),
    ])
    expect(actions.map((a) => a.assumption.id)).toEqual(['high', 'mid-new', 'mid-old', 'low'])
  })

  it('limit 默认 5', () => {
    const many = Array.from({ length: 8 }, (_, i) => assumption({ id: `a${i}`, priorityScore: 8 - i }))
    expect(run(many)).toHaveLength(5)
    expect(run(many, [], [], 2)).toHaveLength(2)
  })
})

describe('buildNextActions — evidenceMismatch 只显示，不改分不改序', () => {
  it('置信度高且没有带结论的中等以上证据 → 标记错配', () => {
    const actions = run([assumption({ id: 'a1', confidence: 0.8 })])
    expect(actions[0].kind).toBe('design-experiment')
    expect(actions[0].evidenceMismatch).toBe(true)
  })

  it('有中等以上强度的结论实验 → 不算错配', () => {
    const actions = run(
      [assumption({ id: 'a1', confidence: 0.8 })],
      [experiment({ id: 'e1', assumptionId: 'a1', status: 'completed', outcome: 'supported', evidenceStrength: 'strong' })],
    )
    expect(actions[0].evidenceMismatch).toBe(false)
  })

  it('置信度低于阈值或未评估 → 不算错配', () => {
    expect(run([assumption({ id: 'a1', confidence: 0.6 })])[0].evidenceMismatch).toBe(false)
    expect(run([assumption({ id: 'a1', confidence: null })])[0].evidenceMismatch).toBe(false)
  })

  it('实验还没结论（没有证据强度）→ 高置信仍算错配', () => {
    const actions = run(
      [assumption({ id: 'a1', confidence: 0.9 })],
      [experiment({ id: 'e1', assumptionId: 'a1', status: 'planned' })],
    )
    expect(actions[0].kind).toBe('run-experiment')
    expect(actions[0].evidenceMismatch).toBe(true)
  })

  it('多条实验取最强的一条：medium 抵消 weak', () => {
    const actions = run(
      [assumption({ id: 'a1', confidence: 0.8 })],
      [
        experiment({ id: 'e1', assumptionId: 'a1', status: 'completed', outcome: 'refuted', evidenceStrength: 'weak' }),
        experiment({ id: 'e2', assumptionId: 'a1', status: 'completed', outcome: 'supported', evidenceStrength: 'medium' }),
      ],
    )
    expect(actions[0].evidenceMismatch).toBe(false)
  })

  it('排序不变：错配的高优先分仍排在未错配的低分之前', () => {
    const actions = run(
      [
        assumption({ id: 'high-mismatch', priorityScore: 20, confidence: 0.9 }),
        assumption({ id: 'low-strong', priorityScore: 5, confidence: 0.9 }),
      ],
      [
        experiment({
          id: 'e1',
          assumptionId: 'low-strong',
          status: 'completed',
          outcome: 'supported',
          evidenceStrength: 'strong',
        }),
      ],
    )
    expect(actions.map((a) => a.assumption.id)).toEqual(['high-mismatch', 'low-strong'])
    expect(actions.map((a) => a.evidenceMismatch)).toEqual([true, false])
  })

  it('同分时仍按更新时间，不受错配影响', () => {
    const actions = run([
      assumption({ id: 'older-mismatch', priorityScore: 9, updatedAt: T0, confidence: 0.9 }),
      assumption({ id: 'newer-plain', priorityScore: 9, updatedAt: '2026-02-01T00:00:00.000Z' }),
    ])
    expect(actions.map((a) => a.assumption.id)).toEqual(['newer-plain', 'older-mismatch'])
  })
})

describe('summarizePending', () => {
  it('按项目统计待办数，并给出一条跨项目 Top', () => {
    const summary = summarizePending(
      [
        { id: 'p1', name: '甲' },
        { id: 'p2', name: '乙' },
      ],
      [
        assumption({ id: 'a1', projectId: 'p1', priorityScore: 4 }),
        assumption({ id: 'a2', projectId: 'p1', priorityScore: 2 }),
        assumption({ id: 'a3', projectId: 'p2', priorityScore: 20 }),
      ],
      [],
      [],
    )
    expect(summary.countsByProject.get('p1')).toBe(2)
    expect(summary.countsByProject.get('p2')).toBe(1)
    expect(summary.top).toHaveLength(2)
    expect(summary.top[0].project.id).toBe('p2')
    expect(summary.top[0].action.assumption.id).toBe('a3')
    // 同一项目只出现在 Top 一次
    expect(summary.top.filter((row) => row.project.id === 'p1')).toHaveLength(1)
  })

  it('没有待办的项目计数为 0 且不进入 Top', () => {
    const summary = summarizePending(
      [{ id: 'p1', name: '甲' }],
      [assumption({ id: 'a1', projectId: 'p1', status: 'validated' })],
      [],
      [],
    )
    expect(summary.countsByProject.get('p1')).toBe(0)
    expect(summary.top).toHaveLength(0)
  })

  it('Top 受 limit 限制', () => {
    const projects = Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, name: `项目${i}` }))
    const assumptions = projects.map((p, i) => assumption({ id: `a${i}`, projectId: p.id, priorityScore: 10 - i }))
    expect(summarizePending(projects, assumptions, [], []).top).toHaveLength(4)
    expect(summarizePending(projects, assumptions, [], [], 2).top).toHaveLength(2)
  })

  it('项目外的孤儿行不会串到别的项目', () => {
    const summary = summarizePending(
      [{ id: 'p1', name: '甲' }],
      [assumption({ id: 'a1', projectId: 'ghost' })],
      [],
      [],
    )
    expect(summary.countsByProject.get('p1')).toBe(0)
    expect(summary.top).toHaveLength(0)
  })

  it('跨项目 Top 的动作同样带上 evidenceMismatch', () => {
    const summary = summarizePending(
      [{ id: 'p1', name: '甲' }],
      [assumption({ id: 'a1', projectId: 'p1', priorityScore: 20, confidence: 0.9 })],
      [],
      [],
    )
    expect(summary.top[0].action.evidenceMismatch).toBe(true)
  })
})
