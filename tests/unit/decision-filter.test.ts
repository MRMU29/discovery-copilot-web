import { describe, expect, it } from 'vitest'
import {
  EMPTY_DECISION_FILTER,
  filterDecisions,
  hasActiveFilter,
  parseDecisionFilter,
} from '@/lib/decision-filter'
import type { Assumption, Decision } from '@/schemas/entities'

const NOW = Date.parse('2026-12-01T00:00:00.000Z')
const DAY = 24 * 60 * 60 * 1000

function decision(over: Partial<Decision> = {}): Decision {
  return {
    id: 'd1',
    projectId: 'p1',
    statement: '先做假门测试',
    rationale: null,
    status: 'active',
    linkedAssumptionIds: [],
    linkedExperimentIds: [],
    decidedAt: '2026-11-20T00:00:00.000Z',
    supersededAt: null,
    ...over,
  } as Decision
}

function assumption(id: string, type: Assumption['type']): Assumption {
  return {
    id,
    projectId: 'p1',
    type,
    statement: `假设 ${id}`,
    impact: 3,
    risk: 3,
    confidence: null,
    priorityScore: 0,
    status: 'open',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  } as Assumption
}

const rows: Assumption[] = [assumption('a1', 'value'), assumption('a2', 'feasibility')]

describe('decision-filter', () => {
  it('不设条件时原样返回', () => {
    const list = [decision(), decision({ id: 'd2', status: 'superseded' })]
    expect(filterDecisions(list, rows, EMPTY_DECISION_FILTER, NOW)).toHaveLength(2)
    expect(hasActiveFilter(EMPTY_DECISION_FILTER)).toBe(false)
  })

  it('按状态筛：只留当前有效', () => {
    const list = [decision(), decision({ id: 'd2', status: 'superseded' })]
    const out = filterDecisions(list, rows, { ...EMPTY_DECISION_FILTER, status: 'active' }, NOW)
    expect(out.map((d) => d.id)).toEqual(['d1'])
  })

  it('按风险类别筛：命中任一关联假设的类别即保留', () => {
    const list = [
      decision({ id: 'value', linkedAssumptionIds: ['a1'] }),
      decision({ id: 'mixed', linkedAssumptionIds: ['a2', 'a1'] }),
      decision({ id: 'feas', linkedAssumptionIds: ['a2'] }),
      decision({ id: 'none' }),
    ]
    const out = filterDecisions(list, rows, { ...EMPTY_DECISION_FILTER, type: 'value' }, NOW)
    expect(out.map((d) => d.id)).toEqual(['value', 'mixed'])
  })

  it('按时间窗筛：30 天外的不算，日期坏掉的也不算', () => {
    const list = [
      decision({ id: 'recent', decidedAt: new Date(NOW - 5 * DAY).toISOString() }),
      decision({ id: 'edge', decidedAt: new Date(NOW - 29 * DAY).toISOString() }),
      decision({ id: 'old', decidedAt: new Date(NOW - 45 * DAY).toISOString() }),
      decision({ id: 'broken', decidedAt: 'not-a-date' }),
    ]
    const out = filterDecisions(list, rows, { ...EMPTY_DECISION_FILTER, windowDays: 30 }, NOW)
    expect(out.map((d) => d.id)).toEqual(['recent', 'edge'])
  })

  it('三维叠加时取交集', () => {
    const list = [
      decision({ id: 'hit', linkedAssumptionIds: ['a1'], decidedAt: new Date(NOW - 2 * DAY).toISOString() }),
      decision({ id: 'wrongType', linkedAssumptionIds: ['a2'], decidedAt: new Date(NOW - 2 * DAY).toISOString() }),
      decision({
        id: 'superseded',
        status: 'superseded',
        linkedAssumptionIds: ['a1'],
        decidedAt: new Date(NOW - 2 * DAY).toISOString(),
      }),
    ]
    const out = filterDecisions(
      list,
      rows,
      { status: 'active', type: 'value', windowDays: 30 },
      NOW,
    )
    expect(out.map((d) => d.id)).toEqual(['hit'])
  })

  it('URL 参数解析：非法值退回「不筛这一维」', () => {
    expect(parseDecisionFilter(new URLSearchParams(''))).toEqual(EMPTY_DECISION_FILTER)
    expect(parseDecisionFilter(new URLSearchParams('dstatus=weird&dwindow=-3'))).toEqual(EMPTY_DECISION_FILTER)
    expect(parseDecisionFilter(new URLSearchParams('dstatus=superseded&dtype=value&dwindow=90'))).toEqual({
      status: 'superseded',
      type: 'value',
      windowDays: 90,
    })
  })
})
