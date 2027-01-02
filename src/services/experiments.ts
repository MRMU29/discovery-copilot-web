import type { z } from 'zod'
import { db } from '@/db/db'
import { assumptionsRepo, experimentsRepo, ostRepo, projectsRepo } from '@/db/repositories'
import { nowIso } from '@/lib/clock'
import { DomainError } from '@/lib/errors'
import { CAPS } from '@/lib/limits'
import { experimentSchema, type Experiment } from '@/schemas/entities'
import { readRow, readRows } from './row-codec'

type ExperimentInput = Omit<
  z.input<typeof experimentSchema>,
  'id' | 'projectId' | 'createdAt' | 'updatedAt'
>
type ExperimentPatch = Partial<
  Omit<z.input<typeof experimentSchema>, 'id' | 'projectId' | 'createdAt'>
>

/** Referential integrity: a linked assumption must exist and belong to the same project. */
async function assertAssumptionLink(projectId: string, assumptionId: string): Promise<void> {
  const assumption = await assumptionsRepo.get(assumptionId)
  if (!assumption) {
    throw new DomainError('INTEGRITY', `关联的假设不存在: ${assumptionId}`, {
      key: 'errors.experiment.linkedAssumptionNotFound',
      params: { id: assumptionId },
    })
  }
  if (assumption.projectId !== projectId) {
    throw new DomainError('INTEGRITY', '实验与假设必须属于同一项目', {
      key: 'errors.experiment.crossProjectAssumption',
    })
  }
}

export async function createExperiment(projectId: string, input: ExperimentInput): Promise<Experiment> {
  return db.transaction('rw', [db.projects, db.assumptions, db.experiments], async () => {
    const project = await projectsRepo.get(projectId)
    if (!project || project.deletedAt) {
      throw new DomainError('NOT_FOUND', `项目不存在或已在回收站: ${projectId}`, {
        key: 'errors.project.notFoundOrTrashed',
        params: { id: projectId },
      })
    }
    if (input.assumptionId) await assertAssumptionLink(projectId, input.assumptionId)
    const count = await experimentsRepo.countByProject(projectId)
    if (count >= CAPS.experiments) {
      throw new DomainError('CAPACITY_LIMIT', `单项目实验数已达上限 ${CAPS.experiments}`, {
        key: 'errors.experiment.capacity',
        params: { max: CAPS.experiments },
      })
    }
    const ts = nowIso()
    const row = experimentSchema.parse({
      ...input,
      id: crypto.randomUUID(),
      projectId,
      createdAt: ts,
      updatedAt: ts,
    })
    await experimentsRepo.put(row)
    return row
  })
}

/**
 * 只改 sources（挂/删/摘要素材）不是「实验完成」事件：保留原 updatedAt，
 * 阶段复盘按 completed + updatedAt 计窗，挂素材不该把旧完成重新计入（H3）。
 */
function isSourcesOnlyPatch(patch: ExperimentPatch): boolean {
  const keys = Object.keys(patch)
  return keys.length === 1 && keys[0] === 'sources' && patch.sources !== undefined
}

export async function updateExperiment(id: string, patch: ExperimentPatch): Promise<Experiment> {
  return db.transaction('rw', [db.experiments, db.assumptions], async () => {
    const raw = await experimentsRepo.get(id)
    if (!raw) {
      throw new DomainError('NOT_FOUND', `实验不存在: ${id}`, {
        key: 'errors.experiment.notFound',
        params: { id },
      })
    }
    const current = readRow(experimentSchema, 'errors.rowCodec.corruptRow.experiment', raw)
    if (patch.assumptionId && patch.assumptionId !== current.assumptionId) {
      await assertAssumptionLink(current.projectId, patch.assumptionId)
    }
    const updatedAt = isSourcesOnlyPatch(patch) ? current.updatedAt : nowIso()
    const row = experimentSchema.parse({ ...current, ...patch, updatedAt })
    await experimentsRepo.put(row)
    return row
  })
}

export async function getExperiment(id: string): Promise<Experiment> {
  const raw = await experimentsRepo.get(id)
  if (!raw) {
    throw new DomainError('NOT_FOUND', `实验不存在: ${id}`, {
      key: 'errors.experiment.notFound',
      params: { id },
    })
  }
  return readRow(experimentSchema, 'errors.rowCodec.corruptRow.experiment', raw)
}

export async function listExperimentsByProject(projectId: string): Promise<Experiment[]> {
  const rows = await experimentsRepo.byProject(projectId)
  return readRows(experimentSchema, 'errors.rowCodec.corruptRow.experiment', rows).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/** 工作台跨项目待办用；调用方自行按项目分组。 */
export async function listAllExperiments(): Promise<Experiment[]> {
  const rows = await db.experiments.toArray()
  return readRows(experimentSchema, 'errors.rowCodec.corruptRow.experiment', rows)
}

/** Unlinks OST nodes pointing at this experiment before removal. */
export async function deleteExperiment(id: string): Promise<void> {
  await db.transaction('rw', [db.experiments, db.ost_nodes, db.decisions], async () => {
    const raw = await experimentsRepo.get(id)
    if (!raw) {
      throw new DomainError('NOT_FOUND', `实验不存在: ${id}`, {
        key: 'errors.experiment.notFound',
        params: { id },
      })
    }
    await ostRepo.unlinkExperiment(id)
    await experimentsRepo.delete(id)
    // 同假设删除：决策只失去链接，不失去行。
    const decisions = await db.decisions.where('projectId').equals(raw.projectId).toArray()
    const ts = nowIso()
    for (const decision of decisions) {
      if (!decision.linkedExperimentIds.includes(id)) continue
      await db.decisions.put({
        ...decision,
        linkedExperimentIds: decision.linkedExperimentIds.filter((x) => x !== id),
        updatedAt: ts,
      })
    }
  })
}
