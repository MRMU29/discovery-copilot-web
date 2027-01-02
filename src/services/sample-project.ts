import { nowIso } from '@/lib/clock'
import { getLocale } from '@/lib/i18n'
import { decisionsRepo } from '@/db/repositories'
import { createAssumption, updateAssumption, type ScoreChangeActor } from './assumptions'
import { createExperiment } from './experiments'
import { createOstNode } from './ost'
import { createReport } from './reports'
import { createProject } from './projects'
import { buildSource } from './research'
import {
  SAMPLE_PROJECT_NAMES,
  sampleContentFor,
  type SampleContent,
  type SampleOstTitles,
  type SampleSource,
} from './sample-content'
import type { Project } from '@/schemas/entities'

/**
 * 示例项目（命令 7 新手指引）：静态数据「宠物鲜食外卖」，一键写入 IndexedDB，
 * 零 AI 调用。走服务层落库——priorityScore、score_events、容量与完整性校验
 * 全部沿用正式写路径；每次加载生成新 id，可与用户项目并存。OST 坐标按
 * OstCanvas 节点宽 220px 的网格布局预排。
 *
 * 内容（中英两套）在 `sample-content.ts`；这里只管写入顺序。语言在**加载时**
 * 决定：中文界面写中文，其余语言回落英文。之后就是普通数据，切界面语言不会
 * 改写已写入的项目。
 */

export { SAMPLE_PROJECT_NAMES }

/** 示例素材走与正式写路径相同的 buildSource，再补上预置的摘要与逐字引用。 */
function seedSource(source: SampleSource) {
  return {
    ...buildSource(source),
    summary: source.summary ?? null,
    keyPoints: source.keyPoints ?? [],
  }
}

export interface SampleProjectRefs {
  project: Project
  assumptionIds: Record<string, string>
  experimentIds: Record<string, string>
}

/**
 * 写入完整示例项目并返回各实体 id（浏览器验收与测试都用它断言）。
 * 演示数据的评分事件 changedBy 记为 'user'（它不是 AI 建议）。
 */
export async function loadSampleProject(): Promise<SampleProjectRefs> {
  const content = sampleContentFor(getLocale())
  const project = await createProject({ name: content.name, description: content.description })

  const assumptionIds: Record<string, string> = {}
  for (const a of content.assumptions) {
    const row = await createAssumption(
      project.id,
      {
        statement: a.statement,
        type: a.type,
        impact: a.impact,
        risk: a.risk,
        confidence: a.confidence,
        ...(a.sources ? { sources: a.sources.map(seedSource) } : {}),
      },
      { changedBy: 'user' satisfies ScoreChangeActor },
    )
    assumptionIds[a.key] = row.id
    if (a.status && a.status !== 'open') {
      // 示例里的「已证伪」走正式写路径，绑带的 score_events 与容量校验都不会绕过。
      await updateAssumption(row.id, { status: a.status }, { changedBy: 'user' satisfies ScoreChangeActor })
    }
  }

  const experimentIds: Record<string, string> = {}
  for (const e of content.experiments) {
    const row = await createExperiment(project.id, {
      hypothesis: e.hypothesis,
      method: e.method,
      successCriteria: e.successCriteria,
      status: e.status,
      result: e.result,
      assumptionId: assumptionIds[e.assumptionKey],
      ...(e.outcome ? { outcome: e.outcome } : {}),
      ...(e.metric ? { metric: e.metric } : {}),
      ...(e.actualValue ? { actualValue: e.actualValue } : {}),
      ...(e.evidenceType ? { evidenceType: e.evidenceType } : {}),
      ...(e.evidenceStrength ? { evidenceStrength: e.evidenceStrength } : {}),
      ...(e.ifSupported ? { ifSupported: e.ifSupported } : {}),
      ...(e.ifRefuted ? { ifRefuted: e.ifRefuted } : {}),
      ...(e.sources ? { sources: e.sources.map(seedSource) } : {}),
    })
    experimentIds[e.key] = row.id
  }

  // 决策日志直接走 repo：示例只需要几条可回的种子行。顺序与内容都在内容文件里，
  // 中文与英文各自一份，避免「英文界面里冒出中文决策」。
  const ts = nowIso()
  for (const decision of content.decisions) {
    await decisionsRepo.put({
      id: crypto.randomUUID(),
      projectId: project.id,
      statement: decision.statement,
      rationale: decision.rationale,
      decidedAt: ts,
      linkedAssumptionIds: decision.assumptionKey ? [assumptionIds[decision.assumptionKey]] : [],
      linkedExperimentIds: decision.experimentKey ? [experimentIds[decision.experimentKey]] : [],
      status: decision.status,
      supersededAt: decision.status === 'superseded' ? ts : null,
      createdAt: ts,
      updatedAt: ts,
    })
  }

  await createOstChain(project.id, assumptionIds, experimentIds, content.ost)

  await createReport(project.id, {
    title: content.reportTitle,
    content: content.report,
    generatedSections: content.sections,
    generatedAt: nowIso(),
  })

  return { project, assumptionIds, experimentIds }
}

async function createOstChain(
  projectId: string,
  assumptionIds: Record<string, string>,
  experimentIds: Record<string, string>,
  ost: SampleOstTitles,
): Promise<void> {
  const outcome = await createOstNode(projectId, {
    type: 'outcome',
    parentId: null,
    title: ost.outcome,
    position: { x: 1090, y: 40 },
  })

  const oppDemand = await createOstNode(projectId, {
    type: 'opportunity',
    parentId: outcome.id,
    title: ost.oppDemand,
    position: { x: 700, y: 240 },
    linkedAssumptionId: assumptionIds['value-convenience'],
    sources: ost.oppDemandSources.map(seedSource),
  })
  const oppPrice = await createOstNode(projectId, {
    type: 'opportunity',
    parentId: outcome.id,
    title: ost.oppPrice,
    position: { x: 1480, y: 240 },
    linkedAssumptionId: assumptionIds['viability-margin'],
  })

  await createOstNode(projectId, {
    type: 'solution',
    parentId: oppDemand.id,
    title: ost.solGroup,
    position: { x: 480, y: 470 },
  })
  const solSubscription = await createOstNode(projectId, {
    type: 'solution',
    parentId: oppDemand.id,
    title: ost.solSubscription,
    position: { x: 920, y: 470 },
    linkedAssumptionId: assumptionIds['feasibility-cold-chain'],
  })
  const solTrial = await createOstNode(projectId, {
    type: 'solution',
    parentId: oppPrice.id,
    title: ost.solTrial,
    position: { x: 1360, y: 470 },
    linkedAssumptionId: assumptionIds['gtm-community'],
  })

  await createOstNode(projectId, {
    type: 'experiment',
    parentId: solSubscription.id,
    title: ost.expFakeDoor,
    position: { x: 820, y: 700 },
    linkedExperimentId: experimentIds['exp-fake-door'],
    linkedAssumptionId: assumptionIds['value-willingness'],
  })
  await createOstNode(projectId, {
    type: 'experiment',
    parentId: solTrial.id,
    title: ost.expPrototype,
    position: { x: 1420, y: 700 },
    linkedExperimentId: experimentIds['exp-prototype-order'],
    linkedAssumptionId: assumptionIds['usability-first-order'],
  })
}

export type { SampleContent }
