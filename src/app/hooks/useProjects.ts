import { useLiveQuery } from 'dexie-react-hooks'
import { RETENTION_MS } from '@/lib/limits'
import { summarizePending } from '@/lib/next-actions'
import { listAllAssumptions } from '@/services/assumptions'
import { listAllDecisions } from '@/services/decisions'
import { listAllExperiments } from '@/services/experiments'
import { getProject, listActiveProjects, listDeletedProjects } from '@/services/projects'
import { getSettings } from '@/services/settings'

/**
 * Project-level live queries (sidebar, dashboard, command palette, project
 * header). Every hook returns `undefined` while the first query is in flight —
 * callers rely on that as the loading state.
 */

const DAY_MS = 24 * 60 * 60 * 1000

/** Active (non-deleted) projects. */
export function useActiveProjects() {
  return useLiveQuery(() => listActiveProjects(), [])
}

/** Recycle-bin projects (deletedAt set). */
export function useDeletedProjects() {
  return useLiveQuery(() => listDeletedProjects(), [])
}

/** Active + deleted project rows, split — backup and dashboard views need both. */
export function useProjects() {
  return useLiveQuery(async () => {
    const [active, deleted] = await Promise.all([listActiveProjects(), listDeletedProjects()])
    return { active, deleted }
  }, [])
}

/** Single project for the workspace header; null when missing or corrupt. */
export function useProject(projectId?: string) {
  return useLiveQuery(async () => {
    if (!projectId) return null
    try {
      return await getProject(projectId)
    } catch {
      // Missing row or a corrupt row that fails schema normalisation.
      return null
    }
  }, [projectId])
}

/** Cross-project assumption list (command palette search). */
export function useAllAssumptions() {
  return useLiveQuery(() => listAllAssumptions(), [])
}

/** Cross-project experiment list (dashboard pending summary). */
export function useAllExperiments() {
  return useLiveQuery(() => listAllExperiments(), [])
}

/** Cross-project decision list (dashboard pending summary). */
export function useAllDecisions() {
  return useLiveQuery(() => listAllDecisions(), [])
}

/** Dashboard home aggregate: active/archived/deleted split + backup age. */
export function useDashboardSummary() {
  return useLiveQuery(async () => {
    const [projects, deleted, settings] = await Promise.all([
      listActiveProjects(),
      listDeletedProjects(),
      getSettings(),
    ])
    const now = Date.now() // impure call kept out of render (react-hooks/purity)
    return {
      // Archived projects are a reversible filter, so they are split here and
      // never removed from the DB (all their assumptions/OST stay queryable).
      active: projects.filter((p) => p.status !== 'archived'),
      archived: projects.filter((p) => p.status === 'archived'),
      deleted: deleted.map((p) => ({
        ...p,
        daysLeft: Math.max(0, Math.ceil((Date.parse(p.deletedAt!) + RETENTION_MS - now) / DAY_MS)),
      })),
      // Age is derived here (not in render) so the reminder stays pure.
      backupAgeDays: settings.lastBackupAt
        ? Math.floor((now - Date.parse(settings.lastBackupAt)) / DAY_MS)
        : null,
    }
  }, [])
}

/** Cross-project pending summary (v0.2.5) — same rules as the per-project next-actions. */
export function usePendingSummary() {
  return useLiveQuery(async () => {
    const [projects, assumptions, experiments, decisions] = await Promise.all([
      listActiveProjects(),
      listAllAssumptions(),
      listAllExperiments(),
      listAllDecisions(),
    ])
    return summarizePending(
      projects
        .filter((p) => p.status !== 'archived')
        .map((p) => ({ id: p.id, name: p.name })),
      assumptions,
      experiments,
      decisions,
    )
  }, [])
}
