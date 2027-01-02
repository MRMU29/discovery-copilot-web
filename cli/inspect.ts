import { discoveryHealth, type DiscoveryHealth } from '@/lib/discovery-health'
import type { Assumption, Decision, Experiment, Project } from '@/schemas/entities'
import type { DcopilotFile } from '@/services/backup/schema'
import { metricsFromHealth, renderMetricLines } from './health'
import { fileHeadline, fileMeta, formatRatio, type FileMeta } from './meta'

/**
 * `dcopilot inspect` — a readable (or JSON) digest of one `.dcopilot` file.
 *
 * The report is a projection of what the file already contains: nothing is
 * recomputed from the local database, nothing is fetched, nothing is written.
 */

export interface ProjectCounts {
  assumptions: number
  experiments: number
  decisions: number
  ostNodes: number
  reports: number
}

export interface ProjectSummary {
  id: string
  name: string
  description: string
  status: Project['status']
  createdAt: string
  updatedAt: string
  counts: ProjectCounts
}

export type AssumptionSummary = Pick<
  Assumption,
  'id' | 'projectId' | 'type' | 'statement' | 'impact' | 'risk' | 'confidence' | 'priorityScore' | 'status'
>

export type ExperimentSummary = Pick<
  Experiment,
  | 'id'
  | 'projectId'
  | 'assumptionId'
  | 'hypothesis'
  | 'method'
  | 'status'
  | 'outcome'
  | 'evidenceType'
  | 'evidenceStrength'
  | 'successCriteria'
  | 'metric'
  | 'actualValue'
>

export type DecisionSummary = Pick<
  Decision,
  | 'id'
  | 'projectId'
  | 'statement'
  | 'rationale'
  | 'decidedAt'
  | 'status'
  | 'supersededAt'
  | 'linkedAssumptionIds'
  | 'linkedExperimentIds'
>

export interface InspectReport {
  file: FileMeta
  health: DiscoveryHealth
  projects: ProjectSummary[]
  assumptions: AssumptionSummary[]
  experiments: ExperimentSummary[]
  decisions: DecisionSummary[]
}

export function buildInspectReport(path: string, file: DcopilotFile): InspectReport {
  const countBy = <T extends { projectId: string }>(rows: T[]): Map<string, number> => {
    const counts = new Map<string, number>()
    for (const row of rows) counts.set(row.projectId, (counts.get(row.projectId) ?? 0) + 1)
    return counts
  }
  const assumptions = countBy(file.assumptions)
  const experiments = countBy(file.experiments)
  const decisions = countBy(file.decisions)
  const ostNodes = countBy(file.ostNodes)
  const reports = countBy(file.reports)

  return {
    file: fileMeta(path, file),
    health: discoveryHealth({
      assumptions: file.assumptions,
      experiments: file.experiments,
      nodes: file.ostNodes,
      decisions: file.decisions,
    }),
    projects: file.projects.map((project) => ({
      id: project.id,
      name: project.name,
      description: project.description,
      status: project.status,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      counts: {
        assumptions: assumptions.get(project.id) ?? 0,
        experiments: experiments.get(project.id) ?? 0,
        decisions: decisions.get(project.id) ?? 0,
        ostNodes: ostNodes.get(project.id) ?? 0,
        reports: reports.get(project.id) ?? 0,
      },
    })),
    assumptions: file.assumptions.map((row) => ({
      id: row.id,
      projectId: row.projectId,
      type: row.type,
      statement: row.statement,
      impact: row.impact,
      risk: row.risk,
      confidence: row.confidence,
      priorityScore: row.priorityScore,
      status: row.status,
    })),
    experiments: file.experiments.map((row) => ({
      id: row.id,
      projectId: row.projectId,
      assumptionId: row.assumptionId,
      hypothesis: row.hypothesis,
      method: row.method,
      status: row.status,
      outcome: row.outcome,
      evidenceType: row.evidenceType,
      evidenceStrength: row.evidenceStrength,
      successCriteria: row.successCriteria,
      metric: row.metric,
      actualValue: row.actualValue,
    })),
    decisions: file.decisions.map((row) => ({
      id: row.id,
      projectId: row.projectId,
      statement: row.statement,
      rationale: row.rationale,
      decidedAt: row.decidedAt,
      status: row.status,
      supersededAt: row.supersededAt,
      linkedAssumptionIds: row.linkedAssumptionIds,
      linkedExperimentIds: row.linkedExperimentIds,
    })),
  }
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

function evidenceLabel(row: ExperimentSummary): string {
  if (row.evidenceType === null && row.evidenceStrength === null) return 'unrated'
  return `${row.evidenceType ?? '-'}/${row.evidenceStrength ?? '-'}`
}

export function renderInspectText(report: InspectReport): string {
  const lines: string[] = [fileHeadline(report.file), '']
  lines.push(
    [
      plural(report.projects.length, 'project'),
      plural(report.assumptions.length, 'assumption'),
      plural(report.experiments.length, 'experiment'),
      plural(report.decisions.length, 'decision'),
    ].join(' · '),
  )

  lines.push('', `Projects (${report.projects.length})`)
  if (report.projects.length === 0) lines.push('  (none)')
  for (const project of report.projects) {
    lines.push(`  - ${project.id} [${project.status}] ${project.name}`)
    lines.push(
      `      assumptions ${project.counts.assumptions} · experiments ${project.counts.experiments}` +
        ` · decisions ${project.counts.decisions} · OST nodes ${project.counts.ostNodes}` +
        ` · reports ${project.counts.reports}`,
    )
  }

  lines.push('', `Assumptions (${report.assumptions.length})`)
  if (report.assumptions.length === 0) lines.push('  (none)')
  for (const row of report.assumptions) {
    lines.push(
      `  - ${row.id} [${row.status}] ${row.type} · impact ${row.impact} · risk ${row.risk}` +
        ` · confidence ${formatRatio(row.confidence)} · priority ${row.priorityScore} (${row.projectId})`,
    )
    lines.push(`      ${row.statement}`)
  }

  lines.push('', `Experiments (${report.experiments.length})`)
  if (report.experiments.length === 0) lines.push('  (none)')
  for (const row of report.experiments) {
    const assumption = row.assumptionId ? ` · assumption ${row.assumptionId}` : ''
    lines.push(
      `  - ${row.id} [${row.status}] outcome=${row.outcome ?? 'none'} · evidence=${evidenceLabel(row)}` +
        `${assumption} (${row.projectId})`,
    )
    lines.push(`      ${row.hypothesis}`)
  }

  lines.push('', `Decisions (${report.decisions.length})`)
  if (report.decisions.length === 0) lines.push('  (none)')
  for (const row of report.decisions) {
    const superseded = row.supersededAt ? ` · superseded ${row.supersededAt}` : ''
    lines.push(`  - ${row.id} [${row.status}] decided ${row.decidedAt}${superseded} (${row.projectId})`)
    lines.push(`      ${row.statement}`)
    if (row.rationale) lines.push(`      why: ${row.rationale}`)
    const links: string[] = []
    if (row.linkedAssumptionIds.length > 0) links.push(`assumptions ${row.linkedAssumptionIds.join(', ')}`)
    if (row.linkedExperimentIds.length > 0) links.push(`experiments ${row.linkedExperimentIds.join(', ')}`)
    if (links.length > 0) lines.push(`      links: ${links.join('; ')}`)
  }

  lines.push('', 'Health (overall)')
  lines.push(...renderMetricLines(metricsFromHealth(report.health)))
  return `${lines.join('\n')}\n`
}
