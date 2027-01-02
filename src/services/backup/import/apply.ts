import { db } from '@/db/db'
import { projectsRepo, settingsRepo } from '@/db/repositories'
import { DomainError } from '@/lib/errors'
import { translate } from '@/lib/i18n'
import { CAPS } from '@/lib/limits'
import { deleteProjectChildren } from '@/services/projects'
import { settingsRowSchema, type Project } from '@/schemas/entities'
import type { DcopilotFile } from '../schema'
import { createSnapshot, deleteSnapshot, pruneSnapshots } from '../snapshot'
import {
  childrenOfInFile,
  summarizeImport,
  type ConflictStrategy,
  type ImportSummary,
  type ProjectChildren,
} from './summary'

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
  /** 覆盖前自动快照触发裁剪时，被永久删掉的旧快照份数（没有触发则为 0）。 */
  snapshotsPruned: number
}

/**
 * Every table the apply transaction touches must be listed here.
 * - score_events: cleared by deleteProjectChildren on overwrite.
 * - ai_requests: per-project usage ledger is device-local and not part of the
 *   .dcopilot file, so overwrite clears the overwritten project's rows here.
 * - snapshots: the concurrency fallback (below) may write a snapshot inside the
 *   transaction, and rollback then removes it together with the import.
 * - settings: restoreSettings writes it; getSettings (snapshot build) reads it.
 */
const IMPORT_TRANSACTION_TABLES = [
  db.projects,
  db.assumptions,
  db.experiments,
  db.ost_nodes,
  db.reports,
  db.decisions,
  db.score_events,
  db.settings,
  db.ai_requests,
  db.snapshots,
]

function assertCapacity(summary: ImportSummary, strategy: ConflictStrategy, localCount: number): void {
  const added = summary.counts.new + (strategy === 'copy' ? summary.counts.conflict : 0)
  if (localCount + added > CAPS.projects) {
    throw new DomainError('CAPACITY_LIMIT', translate('backup.capacity', { limit: CAPS.projects }), {
      key: 'backup.capacity',
      params: { limit: CAPS.projects },
    })
  }
}

/**
 * Applies the file in ONE transaction (§7.5): any failure rolls back every
 * write. Overwrite conflicts first produce a local snapshot (§7.6). Copy
 * strategy re-issues ids for the project AND every child row, remapping all
 * FKs — a copy must never collide with the original's rows.
 *
 * 事务内会按最新本地状态重算一次冲突分析：两标签页并发导入时，另一侧刚提交
 * 的项目在这里一定可见（IndexedDB 的 rw 事务在重叠表上串行），不会拿着过期
 * 的 new/conflict 结论静默覆盖别人刚写入的同 id 项目。
 */
export async function applyImport(file: DcopilotFile, options: ImportOptions): Promise<ImportResult> {
  // 事务外先算一次：只用于「是否需要先落自动快照」的快速判断与容量快速失败。
  // 写入决策一律以事务内重算的 summary 为准。
  const preview = await summarizeImport(file)
  assertCapacity(preview, options.conflictStrategy, await projectsRepo.countAll())

  const result: ImportResult = {
    created: 0,
    overwritten: 0,
    skipped: 0,
    duplicates: 0,
    settingsRestored: false,
    snapshotId: null,
    snapshotsPruned: 0,
  }
  const willOverwrite = options.conflictStrategy === 'overwrite' && preview.counts.conflict > 0
  if (willOverwrite) {
    // 只落快照不裁剪：导入失败时删掉这一份即可，不会连带丢掉被它挤掉的旧快照。
    const snapshot = await createSnapshot({ prune: false })
    result.snapshotId = snapshot.snapshot.id
  }

  try {
    await db.transaction('rw', IMPORT_TRANSACTION_TABLES, async () => {
      const summary = await summarizeImport(file)
      assertCapacity(summary, options.conflictStrategy, await projectsRepo.countAll())
      if (
        options.conflictStrategy === 'overwrite' &&
        summary.counts.conflict > 0 &&
        result.snapshotId === null
      ) {
        // 事务外预判时还没有冲突（另一标签页在两步之间刚提交了同 id 项目）：
        // 覆盖前同样要留快照。此刻尚未写入，读到的是覆盖前状态；若事务回滚，
        // 这份快照作为本事务的写入一起回滚。
        const snapshot = await createSnapshot({ prune: false })
        result.snapshotId = snapshot.snapshot.id
      }
      for (const item of summary.items) {
        const incoming = childrenOfInFile(file, item.project.id)
        if (item.status === 'duplicate' || (item.status === 'conflict' && options.conflictStrategy === 'skip')) {
          result.skipped += 1
          if (item.status === 'duplicate') result.duplicates += 1
          continue
        }
        if (item.status === 'conflict' && options.conflictStrategy === 'overwrite') {
          await deleteProjectChildren(item.project.id)
          // ai_requests 是设备本地的用量账本（不随 .dcopilot 迁移），不属于项目子表；
          // 覆盖掉的项目旧 id 不应留下悬空用量行，这里按 projectId 显式清掉。
          await db.ai_requests.where('projectId').equals(item.project.id).delete()
          await projectsRepo.put(item.project)
          await bulkPutChildren(incoming)
          result.overwritten += 1
          continue
        }
        if (item.status === 'conflict' && options.conflictStrategy === 'copy') {
          // 副本不继承原项目的 ai_requests：用量账本是设备本地审计轨（§7.2 不导出），
          // 副本项目没有对应的真实消费，复制过去会把同一笔花费重复计入月度统计。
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
    })
  } catch (error) {
    // 事务已整体回滚；把它之前落下的自动快照也删掉——失败的导入不该占保留预算，
    // 也不该在设置页留下一份「用户不知道来自哪次失败导入」的快照。
    if (result.snapshotId !== null) {
      try {
        await deleteSnapshot(result.snapshotId)
      } catch {
        // 清理失败不掩盖原始错误。
      }
    }
    throw error
  }

  if (result.snapshotId !== null) {
    if (result.overwritten === 0) {
      // 事务内重算后发现其实没有覆盖任何项目（并发下另一标签页已写成一模一样的状态）：
      // 没有破坏性写入，快照是多余的，删掉。
      try {
        await deleteSnapshot(result.snapshotId)
      } catch {
        // 最坏情况只多留一份无害快照。
      }
      result.snapshotId = null
    } else {
      // 导入已提交，再按保留预算裁剪自动快照并报出被永久删掉的份数。
      try {
        result.snapshotsPruned = (await pruneSnapshots()).length
      } catch {
        // 已提交的导入不能因裁剪失败而报错；下一次落快照时会再裁。
      }
    }
  }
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
