import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, resetDb } from '@/db/db'
import {
  assumptionSchema,
  decisionSchema,
  experimentSchema,
  projectSchema,
} from '@/schemas/entities'
import { readDiscoveryActivity } from '@/services/discovery-readings'
import { runWidgetQuery } from '@/services/plugin-metrics'

const NOW = '2026-12-20T10:00:00.000Z'
const OLD = '2026-12-01T00:00:00.000Z'

async function seed() {
  await db.projects.bulkPut([
    projectSchema.parse({ id: 'p1', name: '项目一', status: 'active', createdAt: NOW, updatedAt: NOW }),
    projectSchema.parse({ id: 'p2', name: '归档项目', status: 'archived', createdAt: NOW, updatedAt: NOW }),
    projectSchema.parse({ id: 'p3', name: '已删项目', deletedAt: NOW, createdAt: NOW, updatedAt: NOW }),
  ])
  await db.assumptions.bulkPut([
    assumptionSchema.parse({ id: 'a1', projectId: 'p1', type: 'value', statement: '开放假设', impact: 5, risk: 5, confidence: 0.3, priorityScore: 40, status: 'open', createdAt: NOW, updatedAt: NOW }),
    assumptionSchema.parse({ id: 'a2', projectId: 'p1', type: 'usability', statement: '验证中', impact: 3, risk: 3, confidence: null, priorityScore: 12, status: 'testing', createdAt: NOW, updatedAt: NOW }),
    assumptionSchema.parse({ id: 'a3', projectId: 'p2', type: 'value', statement: '归档项目的假设', impact: 2, risk: 2, confidence: null, priorityScore: 5, status: 'open', createdAt: NOW, updatedAt: NOW }),
    assumptionSchema.parse({ id: 'a4', projectId: 'p3', type: 'value', statement: '已删项目的假设', impact: 2, risk: 2, confidence: null, priorityScore: 5, status: 'open', createdAt: NOW, updatedAt: NOW }),
  ])
  await db.experiments.bulkPut([
    experimentSchema.parse({ id: 'e1', projectId: 'p1', assumptionId: 'a1', hypothesis: 'h1', method: 'm1', status: 'running', outcome: null, updatedAt: OLD, createdAt: NOW }),
    experimentSchema.parse({ id: 'e2', projectId: 'p1', assumptionId: 'a1', hypothesis: 'h2', method: 'm2', status: 'running', outcome: null, updatedAt: NOW, createdAt: NOW }),
    experimentSchema.parse({ id: 'e3', projectId: 'p2', assumptionId: 'a3', hypothesis: 'h3', method: 'm3', status: 'running', outcome: null, updatedAt: NOW, createdAt: NOW }),
    experimentSchema.parse({ id: 'e4', projectId: 'p3', hypothesis: 'h4', method: 'm4', status: 'running', outcome: null, updatedAt: NOW, createdAt: NOW }),
  ])
  await db.decisions.bulkPut([
    decisionSchema.parse({ id: 'd1', projectId: 'p1', statement: '决策一', decidedAt: NOW, status: 'active', createdAt: NOW, updatedAt: NOW }),
    decisionSchema.parse({ id: 'd2', projectId: 'p2', statement: '归档决策', decidedAt: NOW, status: 'active', createdAt: NOW, updatedAt: NOW }),
  ])
}

beforeEach(async () => {
  await resetDb()
  await seed()
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse(NOW))
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('discovery-readings · 首页读数与 dashboard.summary 共用读取入口（C4）', () => {
  it('dashboard.summary 读取次数为常数：三张活动表各 1 次，不再按项目 2N 次走 where 查询', async () => {
    const counts = { projects: 0, assumptions: 0, experiments: 0, decisions: 0 }
    const where = { assumptions: 0, experiments: 0 }
    const originals = {
      projects: db.projects.toArray.bind(db.projects),
      assumptions: db.assumptions.toArray.bind(db.assumptions),
      experiments: db.experiments.toArray.bind(db.experiments),
      decisions: db.decisions.toArray.bind(db.decisions),
    }
    vi.spyOn(db.projects, 'toArray').mockImplementation((() => {
      counts.projects += 1
      return originals.projects()
    }) as never)
    vi.spyOn(db.assumptions, 'toArray').mockImplementation((() => {
      counts.assumptions += 1
      return originals.assumptions()
    }) as never)
    vi.spyOn(db.experiments, 'toArray').mockImplementation((() => {
      counts.experiments += 1
      return originals.experiments()
    }) as never)
    vi.spyOn(db.decisions, 'toArray').mockImplementation((() => {
      counts.decisions += 1
      return originals.decisions()
    }) as never)
    const originalAssumptionsWhere = db.assumptions.where.bind(db.assumptions)
    vi.spyOn(db.assumptions, 'where').mockImplementation(((index: string) => {
      where.assumptions += 1
      return originalAssumptionsWhere(index)
    }) as never)
    const originalExperimentsWhere = db.experiments.where.bind(db.experiments)
    vi.spyOn(db.experiments, 'where').mockImplementation(((index: string) => {
      where.experiments += 1
      return originalExperimentsWhere(index)
    }) as never)

    const summary = (await runWidgetQuery('dashboard.summary', {}, { kind: 'dashboard' })) as Record<
      string,
      number
    >

    // 旧实现按项目 2N 次读（3 个项目里 2 个未删 → 4 次 where 查询）；现在每表一次全表读。
    expect(counts).toEqual({ projects: 1, assumptions: 1, experiments: 1, decisions: 1 })
    expect(where).toEqual({ assumptions: 0, experiments: 0 })
    expect(summary).toEqual({
      projects: 2,
      activeProjects: 1,
      // 已删项目的行不计入（p1 两条 + p2 一条）
      assumptions: 3,
      openAssumptions: 2,
      experimentsRunning: 3,
      staleExperiments: 1,
    })
  })

  it('旧行缺可选字段：dashboard.summary 与 readDiscoveryActivity 的数字一致（归一化口径）', async () => {
    await resetDb()
    await db.projects.put(
      projectSchema.parse({ id: 'p1', name: '项目一', status: 'active', createdAt: NOW, updatedAt: NOW }),
    )
    // 缺 confidence / status / priorityScore / sources 的旧行：raw 读法会把它当成非 open。
    await db.assumptions.put({
      id: 'a-legacy',
      projectId: 'p1',
      type: 'value',
      statement: '旧版假设',
      impact: 5,
      risk: 4,
      createdAt: NOW,
      updatedAt: NOW,
    } as never)

    const activity = await readDiscoveryActivity(
      [{ id: 'p1', name: '项目一', status: 'active' }],
      Date.parse(NOW),
    )
    expect(activity.pulse.openAssumptions).toBe(1)
    expect(activity.pending.countsByProject.get('p1')).toBe(1)

    const summary = (await runWidgetQuery('dashboard.summary', {}, { kind: 'dashboard' })) as Record<
      string,
      number
    >
    expect(summary).toEqual({
      projects: activity.pulse.projects,
      activeProjects: activity.pulse.activeProjects,
      assumptions: activity.assumptions.length,
      openAssumptions: activity.pulse.openAssumptions,
      experimentsRunning: activity.pulse.experimentsRunning,
      staleExperiments: activity.pulse.staleExperiments,
    })
    expect(summary.openAssumptions).toBe(1)
    expect(summary.assumptions).toBe(1)
  })

  it('readDiscoveryActivity：只统计传入项目集合；归档项目进脉搏但不产生待办', async () => {
    const activity = await readDiscoveryActivity(
      [
        { id: 'p1', name: '项目一', status: 'active' },
        { id: 'p2', name: '归档项目', status: 'archived' },
      ],
      Date.parse(NOW),
    )
    expect(activity.assumptions.map((row) => row.id).sort()).toEqual(['a1', 'a2', 'a3'])
    expect(activity.experiments.map((row) => row.id).sort()).toEqual(['e1', 'e2', 'e3'])
    expect(activity.decisions.map((row) => row.id).sort()).toEqual(['d1', 'd2'])
    expect(activity.pulse).toEqual({
      projects: 2,
      activeProjects: 1,
      openAssumptions: 2,
      experimentsRunning: 3,
      staleExperiments: 1,
    })
    expect([...activity.pending.countsByProject.keys()]).toEqual(['p1'])
    expect(activity.pending.top.every((row) => row.project.id === 'p1')).toBe(true)
  })
})
