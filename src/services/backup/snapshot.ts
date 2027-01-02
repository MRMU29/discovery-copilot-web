import { db } from '@/db/db'
import { snapshotsRepo } from '@/db/repositories'
import { nowIso } from '@/lib/clock'
import { snapshotSchema, type Snapshot } from '@/schemas/entities'
import { buildDcopilotFile } from './export'

/**
 * §7.6 snapshot: a full .dcopilot file stored locally before any destructive
 * import. Payload is the same format, so a snapshot can be re-imported by hand
 * if the UI path ever breaks.
 */
export interface SnapshotResult {
  snapshot: Snapshot
  /** Ids of snapshots dropped by the count/byte budget (empty on the first three). */
  pruned: string[]
}

/**
 * Snapshot retention budget: count *and* size are capped — 3 × the 20 MB import
 * ceiling would be 60 MB, above the 50 MB quota warning line (`QUOTA_WARN_BYTES`
 * fires when free space drops below 50 MB). The newest snapshot is always kept,
 * then older ones are kept while both the count and the byte budget allow.
 *
 * 保留集是「最新优先的前缀」：从最新一份往外数，遇到第一份放不下（超出份数或
 * 字节预算）就停，它和比它更旧的快照一起删掉——不会跳过中间一份去保留更旧更
 * 小的（那样保留下来的不是「最新 N 份」，用户也说不清哪几份还在）。
 */
export const SNAPSHOT_KEEP = 3
export const SNAPSHOT_BUDGET_BYTES = 24 * 1024 * 1024

/** UTF-8 bytes of a payload — matches the "≤20 MB" import wording. */
function payloadBytes(payload: string): number {
  return new TextEncoder().encode(payload).byteLength
}

/** Returns the ids it deleted, so callers can tell the user what was pruned. */
export async function pruneSnapshots(
  keep = SNAPSHOT_KEEP,
  maxBytes = SNAPSHOT_BUDGET_BYTES,
): Promise<string[]> {
  return db.transaction('rw', db.snapshots, async () => {
    const rows = await snapshotsRepo.allNewestFirst()
    const doomed: string[] = []
    let keptBytes = 0
    // Prefix semantics: once one row does not fit, every older row goes too.
    let stopped = false
    rows.forEach((row, index) => {
      const size = payloadBytes(row.payload)
      // The newest row is always kept; older rows must fit both budgets.
      const fits = !stopped && (index === 0 || (index < keep && keptBytes + size <= maxBytes))
      if (fits) keptBytes += size
      else {
        stopped = true
        doomed.push(row.id)
      }
    })
    if (doomed.length > 0) await snapshotsRepo.bulkDelete(doomed)
    return doomed
  })
}

export interface CreateSnapshotOptions {
  /**
   * 默认 true：落库后立即按保留预算裁剪。传 false 只落新快照、不裁剪，
   * 由调用方在后续写入成功后再调用 `pruneSnapshots()`——覆盖式导入用它把
   * 「导入失败 → 删掉新快照」做成无损：如果这里先裁掉旧快照，再回滚删除新
   * 快照，被挤掉的旧快照就找不回来了。
   */
  prune?: boolean
}

export async function createSnapshot(options?: CreateSnapshotOptions): Promise<SnapshotResult> {
  const file = await buildDcopilotFile('all')
  const row = snapshotSchema.parse({
    id: crypto.randomUUID(),
    createdAt: nowIso(),
    payload: JSON.stringify(file),
    projectCount: file.projects.length,
    appVersion: file.appVersion,
  })
  await snapshotsRepo.put(row)
  const pruned = options?.prune === false ? [] : await pruneSnapshots()
  return { snapshot: row, pruned }
}

/** Newest-first snapshot rows for the backup settings view. */
export async function listSnapshots(limit = 10): Promise<Snapshot[]> {
  return snapshotsRepo.list(limit)
}

/** Deletes one snapshot on demand. */
export async function deleteSnapshot(id: string): Promise<void> {
  await snapshotsRepo.delete(id)
}
