import { useLiveQuery } from 'dexie-react-hooks'
import { listAllAssumptions } from '@/services/assumptions'
import { getProject, listActiveProjects, listProjectIndex } from '@/services/projects'

/**
 * Project-level live queries (sidebar, command palette, project header).
 * Every hook returns `undefined` while the first query is in flight — callers
 * rely on that as the loading state.
 */

/** Active (non-deleted) projects; archived rows stay included. */
export function useActiveProjects() {
  return useLiveQuery(() => listActiveProjects(), [])
}

/**
 * Single-scan project index (`all` / `active` / `archived` / `deleted`):
 * one `projects` table read shared by every consumer that needs more than the
 * plain active list (e.g. the sidebar and the backup page).
 */
export function useProjects() {
  return useLiveQuery(() => listProjectIndex(), [])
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
