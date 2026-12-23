import { db } from '@/db/db'
import { projectsRepo, settingsRepo } from '@/db/repositories'
import { DomainError } from '@/lib/errors'
import { translate } from '@/lib/i18n'
import { CAPS } from '@/lib/limits'
import { deleteProjectChildren } from '@/services/projects'
import { settingsRowSchema, type Project } from '@/schemas/entities'
import type { DcopilotFile } from '../schema'
import { createSnapshot } from '../snapshot'
import { childrenOfInFile, summarizeImport, type ConflictStrategy, type ProjectChildren } from './summary'

/**
 * Import — apply (§7.5).
 *
 * 冲突策略的三种走向都在一个事务里完成；overwrite 前先落本地快照（§7.6）。
 */

export interface ImportOptions {
  conflictStrategy: ConflictStrategy
  restoreSettings: boolean
}

export interface ImportResult {
  created: number
  overwritten: number
  skipped: number
  duplicates: number
  settingsRestored: boolean
  snapshotId: string | null
}

/**
 * Applies the file in ONE transaction (§7.5): any failure rolls back every
 * write. Overwrite conflicts first produce a local snapshot (§7.6). Copy
 * strategy re-issues ids for the project AND every child row, remapping all
 * FKs — a copy must never collide with the original's rows.
 */
export async function applyImport(file: DcopilotFile, options: ImportOptions): Promise<ImportResult> {
  const summary = await summarizeImport(file)
  const added = summary.counts.new + summary.items.filter((i) => i.status === 'conflict' && options.conflictStrategy === 'copy').length
  const localCount = await projectsRepo.countAll()
  if (localCount + added > CAPS.projects) {
    throw new DomainError('CAPACITY_LIMIT', translate('backup.capacity', { limit: CAPS.projects }))
  }

  const result: ImportResult = {
    created: 0,
    overwritten: 0,
    skipped: 0,
    duplicates: 0,
    settingsRestored: false,
    snapshotId: null,
  }
  const willOverwrite =
    options.conflictStrategy === 'overwrite' && summary.counts.conflict > 0
  if (willOverwrite) {
    const snapshot = await createSnapshot()
    result.snapshotId = snapshot.snapshot.id
  }

  await db.transaction(
    'rw',
    // score_events joins because deleteProjectChildren (overwrite path) clears it.
    [db.projects, db.assumptions, db.experiments, db.ost_nodes, db.reports, db.decisions, db.score_events, db.settings],
    async () => {
      for (const item of summary.items) {
        const incoming = childrenOfInFile(file, item.project.id)
        if (item.status === 'duplicate' || (item.status === 'conflict' && options.conflictStrategy === 'skip')) {
          result.skipped += 1
          if (item.status === 'duplicate') result.duplicates += 1
          continue
        }
        if (item.status === 'conflict' && options.conflictStrategy === 'overwrite') {
          await deleteProjectChildren(item.project.id)
          await projectsRepo.put(item.project)
          await bulkPutChildren(incoming)
          result.overwritten += 1
          continue
        }
        if (item.status === 'conflict' && options.conflictStrategy === 'copy') {
          const copy = remapProjectCopy(item.project, incoming)
          await projectsRepo.put(copy.project)
          await bulkPutChildren(copy.children)
          result.created += 1
          continue
        }
        // status === 'new'
        await projectsRepo.put(item.project)
        await bulkPutChildren(incoming)
        result.created += 1
      }
      if (options.restoreSettings && file.settings) {
        await settingsRepo.put(settingsRowSchema.parse({ ...file.settings, key: 'app' }))
        result.settingsRestored = true
      }
    },
  )
  return result
}

async function bulkPutChildren(children: ProjectChildren): Promise<void> {
  if (children.assumptions.length > 0) await db.assumptions.bulkPut(children.assumptions)
  if (children.experiments.length > 0) await db.experiments.bulkPut(children.experiments)
  if (children.ostNodes.length > 0) await db.ost_nodes.bulkPut(children.ostNodes)
  if (children.reports.length > 0) await db.reports.bulkPut(children.reports)
  if (children.decisions.length > 0) await db.decisions.bulkPut(children.decisions)
}

function remapProjectCopy(
  project: Project,
  children: ProjectChildren,
): { project: Project; children: ProjectChildren } {
  const projectId = crypto.randomUUID()
  const idMap = new Map<string, string>()
  for (const row of [
    ...children.assumptions,
    ...children.experiments,
    ...children.ostNodes,
    ...children.reports,
    ...children.decisions,
  ]) {
    idMap.set(row.id, crypto.randomUUID())
  }
  const remap = (id: string | null): string | null => (id ? (idMap.get(id) ?? null) : null)
  return {
    project: { ...project, id: projectId },
    children: {
      assumptions: children.assumptions.map((a) => ({ ...a, id: remap(a.id)!, projectId })),
      experiments: children.experiments.map((e) => ({
        ...e,
        id: remap(e.id)!,
        projectId,
        assumptionId: remap(e.assumptionId),
      })),
      ostNodes: children.ostNodes.map((n) => ({
        ...n,
        id: remap(n.id)!,
        projectId,
        parentId: remap(n.parentId),
        linkedAssumptionId: remap(n.linkedAssumptionId),
        linkedExperimentId: remap(n.linkedExperimentId),
      })),
      reports: children.reports.map((r) => ({ ...r, id: remap(r.id)!, projectId })),
      decisions: children.decisions.map((d) => ({
        ...d,
        id: remap(d.id)!,
        projectId,
        linkedAssumptionIds: d.linkedAssumptionIds
          .map((id) => idMap.get(id))
          .filter((id): id is string => Boolean(id)),
        linkedExperimentIds: d.linkedExperimentIds
          .map((id) => idMap.get(id))
          .filter((id): id is string => Boolean(id)),
      })),
    },
  }
}
