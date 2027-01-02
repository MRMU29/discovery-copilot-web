import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, resetDb } from '@/db/db'
import { EVIDENCE_STRENGTHS, EVIDENCE_TYPES, type ResearchSource } from '@/schemas/entities'
import type { DcopilotFile } from '@/services/backup'
import {
  buildDcopilotFile,
  exportPayloadBytes,
  serializeDcopilotFile,
} from '@/services/backup/export'
import { applyImport } from '@/services/backup/import/apply'
import { validateDcopilotText } from '@/services/backup/import/validate'
import { createAssumption } from '@/services/assumptions'
import { createDecision } from '@/services/decisions'
import { createExperiment } from '@/services/experiments'
import { createOstNode } from '@/services/ost'
import { createProject, softDeleteProject } from '@/services/projects'
import { createReport } from '@/services/reports'

/**
 * A3 · 导出 → 校验 → 导入闭环（抓「导出的文件自己导不回来」）。
 *
 * 走 fake-indexeddb seed + 真实 validateDcopilotText（CLI 共用校验器，
 * 不 mock 校验器）。覆盖：
 *   - 基础数据集：all scope 与单项目 scope 都必须通过校验；
 *   - 富数据集：带 sources 的假设/机会、跨表链接、回收站里的已删项目；
 *   - exportPayloadBytes 的 UTF-8 字节口径与 serializeDcopilotFile 一致；
 *   - 清理后的空库通过 applyImport 重新导入，再导出仍能通过校验。
 */
const TS = '2026-10-04T00:00:00.000Z'

const SOURCE_FIXTURE: ResearchSource = {
  id: 'source-interview-1',
  title: '用户访谈原始记录',
  url: 'https://example.test/interview/1',
  excerpt: '我们团队每周要花两小时手工对账，希望有一份自动汇总。',
  summary: '受访者对自动对账有明确需求',
  keyPoints: [{ text: '手工对账耗时', quote: '每周要花两小时手工对账' }],
  addedAt: TS,
}

function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).byteLength
}

/** 统一走真实序列化/校验，并顺手钉住字节口径。 */
function validateExported(file: DcopilotFile): DcopilotFile {
  const text = serializeDcopilotFile(file)
  expect(exportPayloadBytes(file)).toBe(utf8Bytes(text))
  const result = validateDcopilotText(text)
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error(`导出文件校验失败：${JSON.stringify(result.issues)}`)
  return result.file
}

async function seedBaseProject() {
  const project = await createProject({ name: '基础环回项目', description: '导出导入闭环基础夹具' })
  const assumption = await createAssumption(project.id, {
    type: 'value',
    statement: '小团队愿意为自动对账付费',
    impact: 4,
    risk: 3,
  })
  const experiment = await createExperiment(project.id, {
    assumptionId: assumption.id,
    hypothesis: '若首页展示自动对账入口，点击率会超过 25%',
    method: '落地页入口测试',
    successCriteria: '点击率 ≥ 25%',
    status: 'completed',
    outcome: 'supported',
    evidenceType: EVIDENCE_TYPES[0],
    evidenceStrength: EVIDENCE_STRENGTHS[1],
  })
  const outcome = await createOstNode(project.id, {
    type: 'outcome',
    parentId: null,
    title: '让月度对账不再占用财务时间',
    position: { x: 0, y: 0 },
  })
  await createReport(project.id, {
    title: '基础发现报告',
    content: '## 背景\n基础夹具正文',
    generatedAt: null,
    generatedSections: [],
  })
  await createDecision(project.id, {
    statement: '先做自动对账入口实验',
    rationale: '依据现有访谈与点击率数据',
    linkedAssumptionIds: [assumption.id],
    linkedExperimentIds: [experiment.id],
  })
  return { project, assumption, experiment, outcome }
}

async function seedRichDataset() {
  const rich = await createProject({ name: '富数据集项目', description: '含素材与跨表链接' })
  const assumption = await createAssumption(rich.id, {
    type: 'value',
    statement: '带素材的假设：团队愿意为自动汇总付费',
    impact: 5,
    risk: 2,
    confidence: 0.7,
    sources: [SOURCE_FIXTURE],
  })
  const experiment = await createExperiment(rich.id, {
    assumptionId: assumption.id,
    hypothesis: '带素材的实验：试用后付费率会达到 15%',
    method: '小范围试用',
    successCriteria: '付费率 ≥ 15%',
    status: 'completed',
    outcome: 'supported',
    evidenceType: EVIDENCE_TYPES[1],
    evidenceStrength: EVIDENCE_STRENGTHS[2],
    metric: '付费率',
    actualValue: '18%',
    ifSupported: '进入付费版本开发',
    ifRefuted: '回访并调整定价',
    sources: [SOURCE_FIXTURE],
  })
  const outcome = await createOstNode(rich.id, {
    type: 'outcome',
    parentId: null,
    title: '富数据集目标结果',
    position: { x: 0, y: 0 },
  })
  const opportunity = await createOstNode(rich.id, {
    type: 'opportunity',
    parentId: outcome.id,
    title: '带素材的机会节点',
    position: { x: 0, y: 120 },
    linkedAssumptionId: assumption.id,
    importance: 4,
    satisfaction: 2,
    sources: [SOURCE_FIXTURE],
  })
  const solution = await createOstNode(rich.id, {
    type: 'solution',
    parentId: opportunity.id,
    title: '跨表链接的解决方案节点',
    position: { x: 0, y: 240 },
    linkedExperimentId: experiment.id,
    sources: [SOURCE_FIXTURE],
  })
  const ostExperiment = await createOstNode(rich.id, {
    type: 'experiment',
    parentId: solution.id,
    title: '跨表链接的实验节点',
    position: { x: 0, y: 360 },
    linkedAssumptionId: assumption.id,
    linkedExperimentId: experiment.id,
  })
  await createReport(rich.id, {
    title: '富数据集报告',
    content: '## 结论\n引用访谈素材的结论',
    generatedAt: TS,
    generatedSections: ['背景', '结论与下一步'],
  })
  const decision = await createDecision(rich.id, {
    statement: '采用带素材验证后的方案',
    rationale: '访谈 + 试用数据共同支持',
    linkedAssumptionIds: [assumption.id],
    linkedExperimentIds: [experiment.id],
  })

  const deleted = await createProject({ name: '回收站旧项目', description: '已软删除但仍在备份内' })
  await createAssumption(deleted.id, {
    type: 'usability',
    statement: '已删项目里的旧假设',
    impact: 3,
    risk: 2,
  })
  await createReport(deleted.id, {
    title: '已删项目里的旧报告',
    content: '已删项目正文',
    generatedAt: null,
    generatedSections: [],
  })
  const softDeleted = await softDeleteProject(deleted.id)

  return {
    rich,
    assumption,
    experiment,
    outcome,
    opportunity,
    solution,
    ostExperiment,
    decision,
    deleted: softDeleted,
  }
}

beforeEach(async () => {
  await resetDb()
})

describe('export → validate loop — base dataset', () => {
  it('all-scope and single-project exports both pass validateDcopilotText', async () => {
    const { project, assumption, experiment } = await seedBaseProject()

    const allFile = validateExported(await buildDcopilotFile('all'))
    expect(allFile.formatVersion).toBe(2)
    expect(allFile.projects.map((p) => p.id)).toEqual([project.id])
    expect(allFile.assumptions.find((a) => a.id === assumption.id)?.sources).toEqual([])
    expect(allFile.experiments.find((e) => e.id === experiment.id)?.assumptionId).toBe(assumption.id)

    const singleFile = validateExported(await buildDcopilotFile(project.id))
    expect(singleFile.projects.map((p) => p.id)).toEqual([project.id])
    expect(singleFile.assumptions).toHaveLength(1)
    expect(singleFile.experiments).toHaveLength(1)
  })
})

describe('export → validate → import loop — rich dataset', () => {
  it('preserves sources, cross-table links and deleted projects across all/single exports', async () => {
    const data = await seedRichDataset()

    const allFile = validateExported(await buildDcopilotFile('all'))
    expect(allFile.projects.map((p) => p.id).sort()).toEqual([data.rich.id, data.deleted.id].sort())
    expect(allFile.projects.find((p) => p.id === data.deleted.id)?.deletedAt).toBe(data.deleted.deletedAt)

    const exportedAssumption = allFile.assumptions.find((a) => a.id === data.assumption.id)
    expect(exportedAssumption?.sources).toHaveLength(1)
    expect(exportedAssumption?.sources[0]).toMatchObject({
      title: SOURCE_FIXTURE.title,
      excerpt: SOURCE_FIXTURE.excerpt,
      summary: SOURCE_FIXTURE.summary,
    })
    const exportedOpportunity = allFile.ostNodes.find((n) => n.id === data.opportunity.id)
    expect(exportedOpportunity?.sources).toHaveLength(1)
    expect(exportedOpportunity?.linkedAssumptionId).toBe(data.assumption.id)
    expect(allFile.experiments.find((e) => e.id === data.experiment.id)?.assumptionId).toBe(data.assumption.id)
    expect(allFile.ostNodes.find((n) => n.id === data.solution.id)?.linkedExperimentId).toBe(data.experiment.id)
    expect(allFile.decisions.find((d) => d.id === data.decision.id)).toMatchObject({
      linkedAssumptionIds: [data.assumption.id],
      linkedExperimentIds: [data.experiment.id],
    })

    const singleFile = validateExported(await buildDcopilotFile(data.rich.id))
    expect(singleFile.projects.map((p) => p.id)).toEqual([data.rich.id])
    expect(singleFile.assumptions.map((a) => a.id)).toEqual([data.assumption.id])
    expect(singleFile.assumptions[0].sources).toHaveLength(1)
    expect(singleFile.ostNodes.map((n) => n.id).sort()).toEqual(
      [data.outcome.id, data.opportunity.id, data.solution.id, data.ostExperiment.id].sort(),
    )
    expect(singleFile.ostNodes.find((n) => n.id === data.opportunity.id)?.sources).toHaveLength(1)
    // 单项目导出不夹带已删项目及其子行
    expect(singleFile.projects.some((p) => p.id === data.deleted.id)).toBe(false)
    expect(singleFile.assumptions.some((a) => a.statement === '已删项目里的旧假设')).toBe(false)
    expect(singleFile.reports.some((r) => r.title === '已删项目里的旧报告')).toBe(false)
  })

  it('imports the validated export into a clean DB and can export-validate it again', async () => {
    const data = await seedRichDataset()
    const validated = validateExported(await buildDcopilotFile('all'))
    const before = {
      projects: validated.projects.length,
      assumptions: validated.assumptions.length,
      experiments: validated.experiments.length,
      ostNodes: validated.ostNodes.length,
      reports: validated.reports.length,
      decisions: validated.decisions.length,
    }

    await resetDb()
    const result = await applyImport(validated, { conflictStrategy: 'skip', restoreSettings: true })
    expect(result.created).toBe(before.projects)
    expect(result.skipped).toBe(0)

    expect(await db.projects.count()).toBe(before.projects)
    expect(await db.assumptions.count()).toBe(before.assumptions)
    expect(await db.experiments.count()).toBe(before.experiments)
    expect(await db.ost_nodes.count()).toBe(before.ostNodes)
    expect(await db.reports.count()).toBe(before.reports)
    expect(await db.decisions.count()).toBe(before.decisions)

    const reExported = validateExported(await buildDcopilotFile('all'))
    expect(reExported.projects.map((p) => p.id).sort()).toEqual(validated.projects.map((p) => p.id).sort())
    const reImportedAssumption = reExported.assumptions.find((a) => a.id === data.assumption.id)
    expect(reImportedAssumption?.sources).toHaveLength(1)
    const reImportedOpportunity = reExported.ostNodes.find((n) => n.id === data.opportunity.id)
    expect(reImportedOpportunity?.linkedAssumptionId).toBe(data.assumption.id)
    expect(reImportedOpportunity?.sources).toHaveLength(1)
  })
})
