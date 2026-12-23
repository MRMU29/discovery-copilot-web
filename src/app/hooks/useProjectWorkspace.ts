import { useLiveQuery } from 'dexie-react-hooks'
import { discoveryHealth } from '@/lib/discovery-health'
import { staleDays } from '@/lib/staleness'
import { listAssumptionsByProject, listScoreEventsByAssumption } from '@/services/assumptions'
import { listDecisionsByProject } from '@/services/decisions'
import { listExperimentsByProject } from '@/services/experiments'
import { listOstNodesByProject } from '@/services/ost'
import { countReportsByProject, listReportsByProject } from '@/services/reports'

/**
 * Per-project workspace live queries (overview / assumptions / experiments /
 * ost / report / decisions + their dialogs). `undefined` = still loading.
 */

export function useAssumptions(projectId: string) {
  return useLiveQuery(() => listAssumptionsByProject(projectId), [projectId])
}

export function useExperiments(projectId: string) {
  return useLiveQuery(() => listExperimentsByProject(projectId), [projectId])
}

export function useDecisions(projectId: string) {
  return useLiveQuery(() => listDecisionsByProject(projectId), [projectId])
}

export function useOstNodes(projectId: string) {
  return useLiveQuery(() => listOstNodesByProject(projectId), [projectId])
}

export function useReports(projectId: string) {
  return useLiveQuery(() => listReportsByProject(projectId), [projectId])
}

/** §5.2 audit trail for one assumption. */
export function useAudit(assumptionId: string) {
  return useLiveQuery(() => listScoreEventsByAssumption(assumptionId), [assumptionId])
}

/** Overview page aggregate (stats, health, stale count). */
export function useProjectOverview(projectId: string) {
  return useLiveQuery(async () => {
    const [assumptions, experiments, decisions, nodes, reports] = await Promise.all([
      listAssumptionsByProject(projectId),
      listExperimentsByProject(projectId),
      listDecisionsByProject(projectId),
      // 健康度要看机会下的方案数，所以取节点本身而不是 count。
      listOstNodesByProject(projectId),
      countReportsByProject(projectId),
    ])
    const now = new Date()
    const staleExperimentCount = experiments.filter((e) => staleDays(e, now) !== null).length
    const health = discoveryHealth({ assumptions, experiments, nodes, decisions })
    return { assumptions, experiments, decisions, nodes, ost: nodes.length, reports, staleExperimentCount, health }
  }, [projectId])
}

/** Experiments page board query: rows + per-row stale days computed once. */
export function useExperimentBoard(projectId: string) {
  return useLiveQuery(async () => {
    const rows = await listExperimentsByProject(projectId)
    const now = new Date()
    const stale = new Map<string, number>()
    for (const row of rows) {
      const days = staleDays(row, now)
      if (days !== null) stale.set(row.id, days)
    }
    return { rows, stale }
  }, [projectId])
}

/** Decisions page query: decisions + linked assumptions/experiments + snapshot clock. */
export function useDecisionBoard(projectId: string) {
  return useLiveQuery(async () => {
    const [decisions, assumptions, experiments] = await Promise.all([
      listDecisionsByProject(projectId),
      listAssumptionsByProject(projectId),
      listExperimentsByProject(projectId),
    ])
    // 时间筛选要跟「现在」比：放在查询里取，渲染阶段保持纯函数。
    return { decisions, assumptions, experiments, now: Date.now() }
  }, [projectId])
}

/** Report dialog data-availability counts. */
export function useReportDialogStats(projectId: string) {
  return useLiveQuery(async () => {
    const [assumptions, experiments, nodes] = await Promise.all([
      listAssumptionsByProject(projectId),
      listExperimentsByProject(projectId),
      listOstNodesByProject(projectId),
    ])
    return { assumptions: assumptions.length, experiments: experiments.length, nodes: nodes.length }
  }, [projectId])
}
