import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, resetDb } from '@/db/db'
import {
  assumptionSchema,
  decisionSchema,
  experimentSchema,
  ostNodeSchema,
  projectSchema,
  reportSchema,
} from '@/schemas/entities'
import { runWidgetQueries, runWidgetQuery } from '@/services/plugin-metrics'

const NOW = '2026-12-20T10:00:00.000Z'

async function seed() {
  await db.projects.bulkPut([
    projectSchema.parse({ id: 'p1', name: '项目一', status: 'active', createdAt: NOW, updatedAt: NOW }),
    projectSchema.parse({ id: 'p2', name: '归档项目', status: 'archived', createdAt: NOW, updatedAt: NOW }),
    projectSchema.parse({ id: 'p3', name: '已删项目', deletedAt: NOW, createdAt: NOW, updatedAt: NOW }),
  ])
  await db.assumptions.bulkPut([
    assumptionSchema.parse({ id: 'a1', projectId: 'p1', type: 'value', statement: '高优先', impact: 5, risk: 5, confidence: 0.2, priorityScore: 30, status: 'open', createdAt: NOW, updatedAt: NOW }),
    assumptionSchema.parse({ id: 'a2', projectId: 'p1', type: 'usability', statement: '测试中', impact: 3, risk: 3, confidence: null, priorityScore: 12, status: 'testing', createdAt: NOW, updatedAt: NOW }),
    assumptionSchema.parse({ id: 'a3', projectId: 'p2', type: 'value', statement: '已归档项目假设', impact: 2, risk: 2, priorityScore: 5, status: 'validated', createdAt: NOW, updatedAt: NOW }),
  ])
  await db.experiments.bulkPut([
    experimentSchema.parse({ id: 'e1', projectId: 'p1', hypothesis: 'h1', method: 'm1', status: 'running', outcome: 'supported', evidenceType: 'quote', evidenceStrength: 'strong', updatedAt: '2026-12-01T00:00:00.000Z', createdAt: NOW }),
    experimentSchema.parse({ id: 'e2', projectId: 'p1', hypothesis: 'h2', method: 'm2', status: 'running', outcome: null, evidenceType: 'behavioral', evidenceStrength: null, updatedAt: NOW, createdAt: NOW }),
    experimentSchema.parse({ id: 'e3', projectId: 'p1', hypothesis: 'h3', method: 'm3', status: 'completed', outcome: 'refuted', updatedAt: NOW, createdAt: NOW }),
  ])
  await db.decisions.bulkPut([
    decisionSchema.parse({ id: 'd1', projectId: 'p1', statement: '早决策', decidedAt: '2026-12-01T00:00:00.000Z', status: 'superseded', createdAt: NOW, updatedAt: NOW }),
    decisionSchema.parse({ id: 'd2', projectId: 'p1', statement: '新决策', decidedAt: '2026-12-19T00:00:00.000Z', status: 'active', createdAt: NOW, updatedAt: NOW }),
  ])
  await db.ost_nodes.bulkPut([
    ostNodeSchema.parse({ id: 'o1', projectId: 'p1', type: 'outcome', title: '结果', createdAt: NOW }),
  ])
  await db.reports.bulkPut([
    reportSchema.parse({ id: 'r1', projectId: 'p1', title: '报告', content: '# x', createdAt: NOW, updatedAt: NOW }),
  ])
}

beforeEach(async () => {
  await resetDb()
  await seed()
})

const scope = { kind: 'project', projectId: 'p1' } as const

describe('plugin-metrics 九大白名单查询（P3）', () => {
  it('project.counts / assumptions.byStatus / assumptions.byType', async () => {
    expect(await runWidgetQuery('project.counts', {}, scope)).toEqual({
      assumptions: 2,
      openAssumptions: 1,
      testingAssumptions: 1,
      validatedAssumptions: 0,
      invalidatedAssumptions: 0,
      experiments: 3,
      decisions: 2,
      ostNodes: 1,
      reports: 1,
    })
    const byStatus = (await runWidgetQuery('assumptions.byStatus', {}, scope)) as { status: string; count: number }[]
    expect(byStatus).toEqual(expect.arrayContaining([{ status: 'open', count: 1 }, { status: 'testing', count: 1 }]))
    expect(await runWidgetQuery('assumptions.byType', {}, scope)).toEqual([
      { type: 'value', count: 1 },
      { type: 'usability', count: 1 },
    ])
  })

  it('assumptions.topPriority 降序并按 limit 截断（1–10）', async () => {
    const rows = (await runWidgetQuery('assumptions.topPriority', { limit: 1 }, scope)) as { id: string }[]
    expect(rows.map((r) => r.id)).toEqual(['a1'])
    const all = (await runWidgetQuery('assumptions.topPriority', { limit: 99 }, scope)) as { id: string }[]
    expect(all.map((r) => r.id)).toEqual(['a1', 'a2'])
  })

  it('experiments.byStatus / outcomes / evidence.coverage', async () => {
    const status = (await runWidgetQuery('experiments.byStatus', {}, scope)) as { status: string; count: number }[]
    expect(status).toEqual(expect.arrayContaining([{ status: 'running', count: 2 }, { status: 'completed', count: 1 }]))
    expect(await runWidgetQuery('experiments.outcomes', {}, scope)).toEqual({
      supported: 1,
      refuted: 1,
      inconclusive: 0,
      unlabeled: 1,
    })
    const coverage = (await runWidgetQuery('evidence.coverage', {}, scope)) as {
      total: number
      labeled: number
      ratio: number
      byType: { type: string; count: number }[]
      byStrength: { strength: string; count: number }[]
    }
    expect(coverage.total).toBe(3)
    expect(coverage.labeled).toBe(2)
    expect(coverage.ratio).toBeCloseTo(2 / 3)
    expect(coverage.byType).toEqual([
      { type: 'quote', count: 1 },
      { type: 'behavioral', count: 1 },
      { type: 'secondary', count: 0 },
    ])
    expect(coverage.byStrength).toEqual([
      { strength: 'weak', count: 0 },
      { strength: 'medium', count: 0 },
      { strength: 'strong', count: 1 },
    ])
  })

  it('decisions.summary 与 dashboard.summary', async () => {
    expect(await runWidgetQuery('decisions.summary', { limit: 1 }, scope)).toEqual({
      total: 2,
      active: 1,
      superseded: 1,
      recent: [{ id: 'd2', statement: '新决策', decidedAt: '2026-12-19T00:00:00.000Z' }],
    })
    const summary = (await runWidgetQuery('dashboard.summary', {}, { kind: 'dashboard' })) as Record<string, number>
    expect(summary.projects).toBe(2)
    expect(summary.activeProjects).toBe(1)
    expect(summary.assumptions).toBe(3)
    expect(summary.openAssumptions).toBe(1)
    expect(summary.experimentsRunning).toBe(2)
    // e1 更新时间早于 14 天 → stale
    expect(summary.staleExperiments).toBe(1)
  })

  it('未知查询抛错；runWidgetQueries 任一失败整体返回 null', async () => {
    await expect(runWidgetQuery('drop.table' as never, {}, scope)).rejects.toThrow('未知的小组件查询')
    const ok = await runWidgetQueries(
      [{ key: 'counts', query: 'project.counts', params: {} }],
      scope,
    )
    expect((ok as { counts: { assumptions: number } }).counts.assumptions).toBe(2)
    const failed = await runWidgetQueries(
      [{ key: 'counts', query: 'project.counts', params: {} }, { key: 'bad', query: 'nope', params: {} }],
      scope,
    )
    expect(failed).toBeNull()
  })
})
