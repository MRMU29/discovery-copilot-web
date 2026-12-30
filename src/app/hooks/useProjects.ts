import { useLiveQuery } from 'dexie-react-hooks'
import { listAllAssumptions } from '@/services/assumptions'
import { listAllDecisions } from '@/services/decisions'
import { listAllExperiments } from '@/services/experiments'
import { getProject, listActiveProjects, listDeletedProjects } from '@/services/projects'

/**
 * Project-level live queries (sidebar, command palette, project header).
 * Every hook returns `undefined` while the first query is in flight — callers
 * rely on that as the loading state.
 */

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

/** Cross-project experiment list. */
export function useAllExperiments() {
  return useLiveQuery(() => listAllExperiments(), [])
}

/** Cross-project decision list. */
export function useAllDecisions() {
  return useLiveQuery(() => listAllDecisions(), [])
}
