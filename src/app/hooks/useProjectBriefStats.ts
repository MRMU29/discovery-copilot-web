import { useLiveQuery } from 'dexie-react-hooks'
import { listAssumptionsByProject } from '@/services/assumptions'
import { listDecisionsByProject } from '@/services/decisions'
import { listExperimentsByProject } from '@/services/experiments'

export interface ProjectBriefStats {
  openAssumptions: number
  testingAssumptions: number
  runningExperiments: number
  activeDecisions: number
}

/**
 * Lightweight per-project counts for the command palette's copy-brief action.
 * `null` when no project is in context; `undefined` while the live query loads.
 */
export function useProjectBriefStats(projectId: string | undefined): ProjectBriefStats | null | undefined {
  return useLiveQuery(async () => {
    if (!projectId) return null
    const [assumptions, experiments, decisions] = await Promise.all([
      listAssumptionsByProject(projectId),
      listExperimentsByProject(projectId),
      listDecisionsByProject(projectId),
    ])
    return {
      openAssumptions: assumptions.filter((item) => item.status === 'open').length,
      testingAssumptions: assumptions.filter((item) => item.status === 'testing').length,
      runningExperiments: experiments.filter((item) => item.status === 'running').length,
      activeDecisions: decisions.filter((item) => item.status === 'active').length,
    }
  }, [projectId])
}
