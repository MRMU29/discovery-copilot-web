import { describe, expect, it } from 'vitest'
import { selectPriorityAssumptions, selectRecentDecisions } from '@/lib/overview-focus'
import { assumptionSchema, decisionSchema } from '@/schemas/entities'

const NOW = '2026-12-20T10:00:00.000Z'

const assumption = (id: string, status: string, priorityScore: number) =>
  assumptionSchema.parse({
    id,
    projectId: 'p1',
    type: 'value',
    statement: id,
    impact: 3,
    risk: 3,
    priorityScore,
    status,
    createdAt: NOW,
    updatedAt: NOW,
  })

const decision = (id: string, status: string, decidedAt: string) =>
  decisionSchema.parse({
    id,
    projectId: 'p1',
    statement: id,
    decidedAt,
    status,
    createdAt: NOW,
    updatedAt: NOW,
  })

describe('overview-focus', () => {
  it('只保留 open/testing，排除 validated/invalidated/archived', () => {
    const rows = [
      assumption('open-low', 'open', 5),
      assumption('validated', 'validated', 99),
      assumption('testing-high', 'testing', 20),
      assumption('invalidated', 'invalidated', 88),
      assumption('archived', 'archived', 77),
      assumption('open-high', 'open', 15),
    ]
    expect(selectPriorityAssumptions(rows).map((a) => a.id)).toEqual(['testing-high', 'open-high', 'open-low'])
  })

  it('按 priorityScore 降序，同分保持原相对顺序（稳定排序）', () => {
    const rows = [
      assumption('a', 'open', 10),
      assumption('b', 'open', 20),
      assumption('c', 'testing', 10),
      assumption('d', 'open', 20),
      assumption('e', 'open', 10),
    ]
    expect(selectPriorityAssumptions(rows).map((a) => a.id)).toEqual(['b', 'd', 'a', 'c', 'e'])
  })

  it('limit 生效且不修改输入数组', () => {
    const rows = [
      assumption('a', 'open', 1),
      assumption('b', 'open', 2),
      assumption('c', 'open', 3),
      assumption('d', 'open', 4),
      assumption('e', 'open', 5),
      assumption('f', 'open', 6),
    ]
    const before = rows.map((row) => row.id)
    expect(selectPriorityAssumptions(rows, 5).map((a) => a.id)).toEqual(['f', 'e', 'd', 'c', 'b'])
    expect(selectPriorityAssumptions(rows, 2).map((a) => a.id)).toEqual(['f', 'e'])
    expect(rows.map((row) => row.id)).toEqual(before)
  })

  it('decisions 只取 active，按 decidedAt 新→旧，同时间保持原顺序，且不修改输入', () => {
    const rows = [
      decision('old', 'active', '2026-12-01T00:00:00.000Z'),
      decision('superseded', 'superseded', '2026-12-30T00:00:00.000Z'),
      decision('new', 'active', '2026-12-19T00:00:00.000Z'),
      decision('tie', 'active', '2026-12-19T00:00:00.000Z'),
      decision('mid', 'active', '2026-12-10T00:00:00.000Z'),
    ]
    const before = rows.map((row) => row.id)
    expect(selectRecentDecisions(rows).map((d) => d.id)).toEqual(['new', 'tie', 'mid'])
    expect(selectRecentDecisions(rows, 10).map((d) => d.id)).toEqual(['new', 'tie', 'mid', 'old'])
    expect(selectRecentDecisions(rows, 2).map((d) => d.id)).toEqual(['new', 'tie'])
    expect(rows.map((row) => row.id)).toEqual(before)
  })
})
