// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useProjectBriefStats } from '@/app/hooks/useProjectBriefStats'
import { db, resetDb } from '@/db/db'
import {
  assumptionSchema,
  decisionSchema,
  experimentSchema,
  projectSchema,
} from '@/schemas/entities'

const TS = '2026-12-30T00:00:00.000Z'

function seedAssumption(id: string, projectId: string, status: string) {
  return assumptionSchema.parse({
    id,
    projectId,
    type: 'value',
    statement: `假设 ${id}`,
    impact: 3,
    risk: 3,
    status,
    createdAt: TS,
    updatedAt: TS,
  })
}

function seedExperiment(id: string, projectId: string, status: string) {
  return experimentSchema.parse({
    id,
    projectId,
    hypothesis: `实验 ${id}`,
    method: '访谈',
    status,
    createdAt: TS,
    updatedAt: TS,
  })
}

function seedDecision(id: string, projectId: string, status: string) {
  return decisionSchema.parse({
    id,
    projectId,
    statement: `决策 ${id}`,
    decidedAt: TS,
    status,
    createdAt: TS,
    updatedAt: TS,
  })
}

beforeEach(async () => {
  await resetDb()
})

afterEach(() => {
  cleanup()
})

describe('useProjectBriefStats · 命令面板摘要计数', () => {
  it('projectId 为 undefined 时最终返回 null', async () => {
    const { result } = renderHook(() => useProjectBriefStats(undefined))
    await waitFor(() => expect(result.current).toBeNull())
  })

  it('按项目汇总假设 / 实验 / 决策的活跃状态计数', async () => {
    await db.projects.bulkPut([
      projectSchema.parse({ id: 'p1', name: '项目一', createdAt: TS, updatedAt: TS }),
      projectSchema.parse({ id: 'p2', name: '项目二', createdAt: TS, updatedAt: TS }),
    ])
    await db.assumptions.bulkPut([
      seedAssumption('a1', 'p1', 'open'),
      seedAssumption('a2', 'p1', 'open'),
      seedAssumption('a3', 'p1', 'testing'),
      seedAssumption('a4', 'p1', 'validated'),
      seedAssumption('a5', 'p1', 'invalidated'),
      seedAssumption('a6', 'p1', 'archived'),
      seedAssumption('a7', 'p2', 'open'),
    ])
    await db.experiments.bulkPut([
      seedExperiment('e1', 'p1', 'running'),
      seedExperiment('e2', 'p1', 'running'),
      seedExperiment('e3', 'p1', 'planned'),
      seedExperiment('e4', 'p1', 'completed'),
      seedExperiment('e5', 'p1', 'dropped'),
      seedExperiment('e6', 'p2', 'running'),
    ])
    await db.decisions.bulkPut([
      seedDecision('d1', 'p1', 'active'),
      seedDecision('d2', 'p1', 'superseded'),
      seedDecision('d3', 'p2', 'active'),
    ])

    const { result } = renderHook(() => useProjectBriefStats('p1'))
    await waitFor(() =>
      expect(result.current).toEqual({
        openAssumptions: 2,
        testingAssumptions: 1,
        runningExperiments: 2,
        activeDecisions: 1,
      }),
    )
  })
})
