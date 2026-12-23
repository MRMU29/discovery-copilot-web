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
 * ceiling would be 60 MB, above the 50 MB quota warning line. The newest
 * snapshot is always kept, then older ones are kept while both the count and
 * the byte budget allow.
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
    rows.forEach((row, index) => {
      const size = payloadBytes(row.payload)
      // The newest row is always kept; older rows must fit both budgets.
      const fits = index === 0 || (index < keep && keptBytes + size <= maxBytes)
      if (fits) keptBytes += size
      else doomed.push(row.id)
    })
    if (doomed.length > 0) await snapshotsRepo.bulkDelete(doomed)
    return doomed
  })
}

export async function createSnapshot(): Promise<SnapshotResult> {
  const file = await buildDcopilotFile('all')
  const row = snapshotSchema.parse({
    id: crypto.randomUUID(),
    createdAt: nowIso(),
    payload: JSON.stringify(file),
    projectCount: file.projects.length,
    appVersion: file.appVersion,
  })
  await snapshotsRepo.put(row)
  const pruned = await pruneSnapshots()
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
