import type { z } from 'zod'
import { db } from '@/db/db'
import { assumptionsRepo, ostRepo, projectsRepo, scoreEventsRepo } from '@/db/repositories'
import { nowIso } from '@/lib/clock'
import { DomainError } from '@/lib/errors'
import { CAPS } from '@/lib/limits'
import { computePriorityScore } from '@/lib/priority'
import { assumptionSchema, type Assumption, type ScoreEvent } from '@/schemas/entities'
import { readRow, readRows } from './row-codec'

export type AssumptionInput = Omit<
  z.input<typeof assumptionSchema>,
  'id' | 'projectId' | 'priorityScore' | 'createdAt' | 'updatedAt'
>
type AssumptionPatch = Partial<
  Omit<z.input<typeof assumptionSchema>, 'id' | 'projectId' | 'priorityScore' | 'createdAt'>
>

export type ScoreChangeActor = 'user' | 'ai-suggestion'

const snapshotOf = (a: Assumption) => ({
  impact: a.impact,
  risk: a.risk,
  confidence: a.confidence,
  priorityScore: a.priorityScore,
})

export async function createAssumption(
  projectId: string,
  input: AssumptionInput,
  opts: { changedBy?: ScoreChangeActor } = {},
): Promise<Assumption> {
  return db.transaction('rw', [db.projects, db.assumptions, db.score_events], async () => {
    const project = await projectsRepo.get(projectId)
    if (!project || project.deletedAt) {
      throw new DomainError('NOT_FOUND', `项目不存在或已在回收站: ${projectId}`, {
        key: 'errors.project.notFoundOrTrashed',
        params: { id: projectId },
      })
    }
    const count = await assumptionsRepo.countByProject(projectId)
    if (count >= CAPS.assumptions) {
      throw new DomainError('CAPACITY_LIMIT', `单项目假设数已达上限 ${CAPS.assumptions}`, {
        key: 'errors.assumption.capacity',
        params: { max: CAPS.assumptions },
      })
    }
    const ts = nowIso()
    const base = assumptionSchema
      .omit({ priorityScore: true })
      .parse({ ...input, id: crypto.randomUUID(), projectId, createdAt: ts, updatedAt: ts })
    const row = assumptionSchema.parse({ ...base, priorityScore: computePriorityScore(base) })
    await assumptionsRepo.put(row)
    await scoreEventsRepo.add({
      assumptionId: row.id,
      projectId,
      changedBy: opts.changedBy ?? 'user',
      changedAt: ts,
      before: null,
      after: snapshotOf(row),
    })
    return row
  })
}

/**
 * Bulk create (§roadmap 4.3): one transaction, one all-or-nothing batch. The
 * dialog trims to the remaining capacity first; this check is the defence
 * against a second tab racing the same limit.
 */
export async function createAssumptions(
  projectId: string,
  inputs: AssumptionInput[],
  opts: { changedBy?: ScoreChangeActor } = {},
): Promise<Assumption[]> {
  if (inputs.length === 0) return []
  return db.transaction('rw', [db.projects, db.assumptions, db.score_events], async () => {
    const project = await projectsRepo.get(projectId)
    if (!project || project.deletedAt) {
      throw new DomainError('NOT_FOUND', `项目不存在或已在回收站: ${projectId}`, {
        key: 'errors.project.notFoundOrTrashed',
        params: { id: projectId },
      })
    }
    const count = await assumptionsRepo.countByProject(projectId)
    if (count + inputs.length > CAPS.assumptions) {
      throw new DomainError(
        'CAPACITY_LIMIT',
        `单项目假设数将超过上限（现有 ${count}，上限 ${CAPS.assumptions}）`,
        {
          key: 'errors.assumption.capacityExceeded',
          params: { existing: count, max: CAPS.assumptions },
        },
      )
    }
    const ts = nowIso()
    const created: Assumption[] = []
    for (const input of inputs) {
      const base = assumptionSchema
        .omit({ priorityScore: true })
        .parse({ ...input, id: crypto.randomUUID(), projectId, createdAt: ts, updatedAt: ts })
      const row = assumptionSchema.parse({ ...base, priorityScore: computePriorityScore(base) })
      await assumptionsRepo.put(row)
      await scoreEventsRepo.add({
        assumptionId: row.id,
        projectId,
        changedBy: opts.changedBy ?? 'user',
        changedAt: ts,
        before: null,
        after: snapshotOf(row),
      })
      created.push(row)
    }
    return created
  })
}

/**
 * 只改 sources（挂/删/摘要素材）不是「验证/证伪」事件：保留原 updatedAt，
 * 否则阶段复盘按 updatedAt 计窗时会把旧事件重新算进当前窗口（H3）。
 */
function isSourcesOnlyPatch(patch: AssumptionPatch): boolean {
  const keys = Object.keys(patch)
  return keys.length === 1 && keys[0] === 'sources' && patch.sources !== undefined
}

export async function updateAssumption(
  id: string,
  patch: AssumptionPatch,
  opts: { changedBy?: ScoreChangeActor } = {},
): Promise<Assumption> {
  return db.transaction('rw', [db.assumptions, db.score_events], async () => {
    const raw = await assumptionsRepo.get(id)
    if (!raw) {
      throw new DomainError('NOT_FOUND', `假设不存在: ${id}`, {
        key: 'errors.assumption.notFound',
        params: { id },
      })
    }
    const current = readRow(assumptionSchema, 'errors.rowCodec.corruptRow.assumption', raw)
    const ts = nowIso()
    const updatedAt = isSourcesOnlyPatch(patch) ? current.updatedAt : ts
    const base = assumptionSchema
      .omit({ priorityScore: true })
      .parse({ ...current, ...patch, updatedAt })
    const scoreChanged =
      base.impact !== current.impact ||
      base.risk !== current.risk ||
      base.confidence !== current.confidence
    const row = assumptionSchema.parse({
      ...base,
      priorityScore: scoreChanged ? computePriorityScore(base) : current.priorityScore,
    })
    await assumptionsRepo.put(row)
    if (scoreChanged) {
      await scoreEventsRepo.add({
        assumptionId: id,
        projectId: row.projectId,
        changedBy: opts.changedBy ?? 'user',
        changedAt: ts,
        before: snapshotOf(current),
        after: snapshotOf(row),
      })
    }
    return row
  })
}

/** Highest score first; ties break by recency. */
export async function listAssumptionsByProject(projectId: string): Promise<Assumption[]> {
  const rows = await assumptionsRepo.byProject(projectId)
  return rows
    .map((row) => readRow(assumptionSchema, 'errors.rowCodec.corruptRow.assumption', row))
    .sort((a, b) => b.priorityScore - a.priorityScore || b.updatedAt.localeCompare(a.updatedAt))
}

/** 命令面板跨项目搜索用；调用方自行按状态过滤（归档不参与搜索）。 */
export async function listAllAssumptions(): Promise<Assumption[]> {
  const rows = await db.assumptions.toArray()
  return readRows(assumptionSchema, 'errors.rowCodec.corruptRow.assumption', rows)
}

/** §5.2 audit trail rows for one assumption (ordering is a view concern). */
export async function listScoreEventsByAssumption(assumptionId: string): Promise<ScoreEvent[]> {
  return scoreEventsRepo.byAssumption(assumptionId)
}

/** Deletes an assumption plus its audit trail, and unlinks dependents (experiments, OST). */
export async function deleteAssumption(id: string): Promise<void> {
  await db.transaction(
    'rw',
    [db.assumptions, db.score_events, db.experiments, db.ost_nodes, db.decisions],
    async () => {
      const raw = await assumptionsRepo.get(id)
      if (!raw) {
        throw new DomainError('NOT_FOUND', `假设不存在: ${id}`, {
          key: 'errors.assumption.notFound',
          params: { id },
        })
      }
      await assumptionsRepo.delete(id)
      await scoreEventsRepo.deleteByAssumption(id)
      await assumptionsRepo.unlinkAssumption(id)
      await ostRepo.unlinkAssumption(id)
      // 决策引用该假设时只摘掉链接：决策本体与“为什么”必须留在日志里。
      const decisions = await db.decisions.where('projectId').equals(raw.projectId).toArray()
      const ts = nowIso()
      for (const decision of decisions) {
        if (!decision.linkedAssumptionIds.includes(id)) continue
        await db.decisions.put({
          ...decision,
          linkedAssumptionIds: decision.linkedAssumptionIds.filter((x) => x !== id),
          updatedAt: ts,
        })
      }
    },
  )
}
