// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest'
import 'fake-indexeddb/auto'
import { db, resetDb } from '@/db/db'
import type { Assumption, Decision, Experiment, OstNode, Project, Report } from '@/schemas/entities'
import * as assumptions from '@/services/assumptions'
import * as projects from '@/services/projects'
import { buildProjectPackage } from '@/services/project-package'
import { buildReportContext } from '@/services/report-ai'

/**
 * Field-level legacy tolerance (command-2 plan): rows written before a schema
 * extension (missing optional fields) must normalize through the zod defaults
 * on the service read path instead of crashing the app. Index-level migrations
 * stay with Dexie version() blocks (see src/db/db.ts).
 */
beforeAll(async () => {
  await resetDb()
})

describe('legacy row tolerance', () => {
  it('normalizes assumption rows missing confidence/priorityScore/status', async () => {
    const p = await projects.createProject({ name: '旧数据项目' })
    const legacy = {
      id: 'legacy-asm-1',
      projectId: p.id,
      type: 'value',
      statement: '迁移前的旧假设行',
      impact: 3,
      risk: 2,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      // confidence / priorityScore / status 故意缺失
    } as unknown as Assumption
    await db.assumptions.add(legacy)

    const list = await assumptions.listAssumptionsByProject(p.id)
    const row = list.find((x) => x.id === 'legacy-asm-1')
    expect(row).toBeDefined()
    expect(row!.confidence).toBeNull()
    expect(row!.status).toBe('open')
    expect(row!.priorityScore).toBe(0)
  })

  it('project package + report context tolerate legacy rows missing every optional field (H2)', async () => {
    const p = await projects.createProject({ name: '旧数据导出项目' })
    const ts = '2026-01-01T00:00:00.000Z'
    await db.assumptions.add({
      id: 'legacy-asm-export',
      projectId: p.id,
      type: 'value',
      statement: '导出前的旧假设行',
      impact: 4,
      risk: 2,
      createdAt: ts,
      updatedAt: ts,
      // 缺 confidence / priorityScore / status / sources
    } as unknown as Assumption)
    await db.experiments.add({
      id: 'legacy-exp-export',
      projectId: p.id,
      hypothesis: '旧实验行没有结论与证据字段',
      method: '访谈',
      createdAt: ts,
      updatedAt: ts,
      // 缺 assumptionId / status / outcome / evidenceType / evidenceStrength / sources / …
    } as unknown as Experiment)
    await db.ost_nodes.add({
      id: 'legacy-ost-export',
      projectId: p.id,
      type: 'outcome',
      title: '旧机会树节点',
      createdAt: ts,
      // 缺 parentId / position / linked* / importance / satisfaction / sources
    } as unknown as OstNode)
    await db.reports.add({
      id: 'legacy-report-export',
      projectId: p.id,
      title: '旧报告',
      createdAt: ts,
      updatedAt: ts,
      // 缺 content / generatedAt / generatedSections
    } as unknown as Report)
    await db.decisions.add({
      id: 'legacy-decision-export',
      projectId: p.id,
      statement: '旧决策',
      decidedAt: ts,
      createdAt: ts,
      updatedAt: ts,
      // 缺 rationale / linkedAssumptionIds / linkedExperimentIds / status / supersededAt
    } as unknown as Decision)

    // 旧行必须被读路径归一化：缺 sources 时不能再在 project-export 里抛 TypeError。
    const pkg = await buildProjectPackage(p.id, 'review')
    expect(pkg.ok).toBe(true)
    if (!pkg.ok) return
    expect(pkg.html).toContain('导出前的旧假设行')
    expect(pkg.html).toContain('旧机会树节点')

    const context = await buildReportContext(p.id)
    expect(context).toContain('导出前的旧假设行')
    expect(context).toContain('优先分 0.00')
    expect(context).toContain('旧机会树节点')
    expect(context).toContain('旧决策')
  })

  it('normalizes project rows missing description/status/deletedAt', async () => {
    const legacy = {
      id: 'legacy-proj-1',
      name: '旧项目行',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      // description / status / deletedAt 故意缺失
    } as unknown as Project
    await db.projects.add(legacy)

    const active = await projects.listActiveProjects()
    const row = active.find((x) => x.id === 'legacy-proj-1')
    expect(row).toBeDefined()
    expect(row!.description).toBe('')
    expect(row!.status).toBe('active')
    expect(row!.deletedAt).toBeNull()
  })
})
