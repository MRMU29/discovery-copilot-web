import { db } from '@/db/db'
import type {
  Assumption,
  Decision,
  Experiment,
  OstNode,
  Project,
  Report,
} from '@/schemas/entities'
import { stableStringify, type DcopilotFile } from '../schema'

/**
 * Import — conflict analysis (§7.4).
 *
 * 只读：拿本地库与文件对比出 new / conflict / duplicate，供预览页展示。
 * 真正写库在 `./apply`。
 */

export type ConflictStrategy = 'copy' | 'overwrite' | 'skip'
export type ImportItemStatus = 'new' | 'conflict' | 'duplicate'

export interface ImportItem {
  project: Project
  status: ImportItemStatus
  /** §7.4 ③ same name, different id — informational, never blocks. */
  sameName: boolean
}

export interface ImportSummary {
  items: ImportItem[]
  counts: { new: number; conflict: number; duplicate: number }
  totals: { assumptions: number; experiments: number; ostNodes: number; reports: number; decisions: number }
  /** 导入时被清理的悬空决策引用条数（链接被过滤，决策本体保留）。 */
  cleanedReferences: number
  hasSettings: boolean
}

export interface ProjectChildren {
  assumptions: Assumption[]
  experiments: Experiment[]
  ostNodes: OstNode[]
  reports: Report[]
  decisions: Decision[]
}

/**
 * 悬空引用只清理链接、保留决策本体：删假设/实验本来就会让历史引用失效，
 * 一条决策不应因为引用失效而从备份里消失。
 */
function sanitizeDecision(
  decision: Decision,
  assumptionIds: Set<string>,
  experimentIds: Set<string>,
): Decision {
  const linkedAssumptionIds = decision.linkedAssumptionIds.filter((id) => assumptionIds.has(id))
  const linkedExperimentIds = decision.linkedExperimentIds.filter((id) => experimentIds.has(id))
  if (
    linkedAssumptionIds.length === decision.linkedAssumptionIds.length &&
    linkedExperimentIds.length === decision.linkedExperimentIds.length
  ) {
    return decision
  }
  return { ...decision, linkedAssumptionIds, linkedExperimentIds }
}

export function childrenOfInFile(file: DcopilotFile, projectId: string): ProjectChildren {
  const assumptionIds = new Set(file.assumptions.filter((a) => a.projectId === projectId).map((a) => a.id))
  const experimentIds = new Set(file.experiments.filter((e) => e.projectId === projectId).map((e) => e.id))
  return {
    assumptions: file.assumptions.filter((a) => a.projectId === projectId).sort((a, b) => a.id.localeCompare(b.id)),
    experiments: file.experiments.filter((e) => e.projectId === projectId).sort((a, b) => a.id.localeCompare(b.id)),
    ostNodes: file.ostNodes.filter((n) => n.projectId === projectId).sort((a, b) => a.id.localeCompare(b.id)),
    reports: file.reports.filter((r) => r.projectId === projectId).sort((a, b) => a.id.localeCompare(b.id)),
    decisions: file.decisions
      .filter((d) => d.projectId === projectId)
      .map((d) => sanitizeDecision(d, assumptionIds, experimentIds))
      .sort((a, b) => a.id.localeCompare(b.id)),
  }
}

/** Content digest = project row + all child rows (sorted), stable-stringified. */
function projectDigest(project: Project, children: ProjectChildren): string {
  return stableStringify({ project, ...children })
}

export async function summarizeImport(file: DcopilotFile): Promise<ImportSummary> {
  const [localProjects, localAssumptions, localExperiments, localNodes, localReports, localDecisions] =
    await Promise.all([
      db.projects.toArray(),
      db.assumptions.toArray(),
      db.experiments.toArray(),
      db.ost_nodes.toArray(),
      db.reports.toArray(),
      db.decisions.toArray(),
    ])
  const localById = new Map(localProjects.map((p) => [p.id, p] as const))
  const localChildrenOf = (projectId: string): ProjectChildren => ({
    assumptions: localAssumptions.filter((a) => a.projectId === projectId).sort((a, b) => a.id.localeCompare(b.id)),
    experiments: localExperiments.filter((e) => e.projectId === projectId).sort((a, b) => a.id.localeCompare(b.id)),
    ostNodes: localNodes.filter((n) => n.projectId === projectId).sort((a, b) => a.id.localeCompare(b.id)),
    reports: localReports.filter((r) => r.projectId === projectId).sort((a, b) => a.id.localeCompare(b.id)),
    decisions: localDecisions.filter((d) => d.projectId === projectId).sort((a, b) => a.id.localeCompare(b.id)),
  })

  const items: ImportItem[] = file.projects.map((project) => {
    const existing = localById.get(project.id)
    if (!existing) {
      const sameName = localProjects.some((l) => l.id !== project.id && l.name === project.name)
      return { project, status: 'new', sameName }
    }
    const incomingDigest = projectDigest(project, childrenOfInFile(file, project.id))
    const localDigest = projectDigest(existing, localChildrenOf(project.id))
    return { project, status: incomingDigest === localDigest ? 'duplicate' : 'conflict', sameName: false }
  })

  const cleanedReferences = file.decisions.reduce((sum, decision) => {
    const assumptionIds = new Set(
      file.assumptions.filter((a) => a.projectId === decision.projectId).map((a) => a.id),
    )
    const experimentIds = new Set(
      file.experiments.filter((e) => e.projectId === decision.projectId).map((e) => e.id),
    )
    const clean = sanitizeDecision(decision, assumptionIds, experimentIds)
    return (
      sum +
      (decision.linkedAssumptionIds.length - clean.linkedAssumptionIds.length) +
      (decision.linkedExperimentIds.length - clean.linkedExperimentIds.length)
    )
  }, 0)

  return {
    items,
    counts: {
      new: items.filter((i) => i.status === 'new').length,
      conflict: items.filter((i) => i.status === 'conflict').length,
      duplicate: items.filter((i) => i.status === 'duplicate').length,
    },
    totals: {
      assumptions: file.assumptions.length,
      experiments: file.experiments.length,
      ostNodes: file.ostNodes.length,
      reports: file.reports.length,
      decisions: file.decisions.length,
    },
    cleanedReferences,
    hasSettings: file.settings !== null,
  }
}
