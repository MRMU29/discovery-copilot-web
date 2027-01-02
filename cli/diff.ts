import type { DcopilotFile } from '@/services/backup/schema'
import { fileMeta, type FileMeta } from './meta'

/**
 * `dcopilot diff <a> <b>` — what changed from file a to file b.
 *
 * Rows are matched by id (the same identity the app uses). The diff covers the
 * parts a reader cares about across exports: the decision log, experiment
 * conclusions, and project / assumption status moves. Report bodies and other
 * large text are intentionally left out.
 */

type Outcome = 'supported' | 'refuted' | 'inconclusive' | null

export interface ProjectRef {
  id: string
  name: string
  status: string
}

export interface ProjectDiff {
  added: ProjectRef[]
  removed: ProjectRef[]
  renamed: { id: string; from: string; to: string }[]
  statusChanged: { id: string; name: string; from: string; to: string }[]
}

export interface AssumptionRef {
  id: string
  projectId: string
  statement: string
  type: string
  status: string
}

export interface AssumptionDiff {
  added: AssumptionRef[]
  removed: AssumptionRef[]
  statusChanged: { id: string; projectId: string; statement: string; from: string; to: string }[]
}

export interface ExperimentRef {
  id: string
  projectId: string
  hypothesis: string
  status: string
  outcome: Outcome
}

export interface ExperimentDiff {
  added: ExperimentRef[]
  removed: ExperimentRef[]
  statusChanged: { id: string; projectId: string; hypothesis: string; from: string; to: string }[]
  outcomeChanged: {
    id: string
    projectId: string
    hypothesis: string
    from: Outcome
    to: Outcome
    evidenceType: string | null
    evidenceStrength: string | null
  }[]
}

export interface DecisionRef {
  id: string
  projectId: string
  statement: string
  decidedAt: string
  status: string
}

export interface DecisionDiff {
  added: DecisionRef[]
  removed: DecisionRef[]
  superseded: { id: string; projectId: string; statement: string; supersededAt: string | null }[]
}

export interface DiffReport {
  from: FileMeta
  to: FileMeta
  identical: boolean
  projects: ProjectDiff
  assumptions: AssumptionDiff
  experiments: ExperimentDiff
  decisions: DecisionDiff
}

function byId<T extends { id: string }>(rows: T[]): Map<string, T> {
  return new Map(rows.map((row) => [row.id, row] as const))
}

export function buildDiff(fromPath: string, before: DcopilotFile, toPath: string, after: DcopilotFile): DiffReport {
  const projects: ProjectDiff = { added: [], removed: [], renamed: [], statusChanged: [] }
  const beforeProjects = byId(before.projects)
  for (const project of after.projects) {
    const previous = beforeProjects.get(project.id)
    if (!previous) {
      projects.added.push({ id: project.id, name: project.name, status: project.status })
      continue
    }
    if (previous.name !== project.name) {
      projects.renamed.push({ id: project.id, from: previous.name, to: project.name })
    }
    if (previous.status !== project.status) {
      projects.statusChanged.push({ id: project.id, name: project.name, from: previous.status, to: project.status })
    }
  }
  for (const project of before.projects) {
    if (!after.projects.some((row) => row.id === project.id)) {
      projects.removed.push({ id: project.id, name: project.name, status: project.status })
    }
  }

  const assumptions: AssumptionDiff = { added: [], removed: [], statusChanged: [] }
  const beforeAssumptions = byId(before.assumptions)
  for (const row of after.assumptions) {
    const previous = beforeAssumptions.get(row.id)
    const ref: AssumptionRef = {
      id: row.id,
      projectId: row.projectId,
      statement: row.statement,
      type: row.type,
      status: row.status,
    }
    if (!previous) {
      assumptions.added.push(ref)
      continue
    }
    if (previous.status !== row.status) {
      assumptions.statusChanged.push({
        id: row.id,
        projectId: row.projectId,
        statement: row.statement,
        from: previous.status,
        to: row.status,
      })
    }
  }
  for (const row of before.assumptions) {
    if (!after.assumptions.some((candidate) => candidate.id === row.id)) {
      assumptions.removed.push({
        id: row.id,
        projectId: row.projectId,
        statement: row.statement,
        type: row.type,
        status: row.status,
      })
    }
  }

  const experiments: ExperimentDiff = { added: [], removed: [], statusChanged: [], outcomeChanged: [] }
  const beforeExperiments = byId(before.experiments)
  for (const row of after.experiments) {
    const previous = beforeExperiments.get(row.id)
    if (!previous) {
      experiments.added.push({
        id: row.id,
        projectId: row.projectId,
        hypothesis: row.hypothesis,
        status: row.status,
        outcome: row.outcome,
      })
      continue
    }
    if (previous.status !== row.status) {
      experiments.statusChanged.push({
        id: row.id,
        projectId: row.projectId,
        hypothesis: row.hypothesis,
        from: previous.status,
        to: row.status,
      })
    }
    if (previous.outcome !== row.outcome) {
      experiments.outcomeChanged.push({
        id: row.id,
        projectId: row.projectId,
        hypothesis: row.hypothesis,
        from: previous.outcome,
        to: row.outcome,
        evidenceType: row.evidenceType,
        evidenceStrength: row.evidenceStrength,
      })
    }
  }
  for (const row of before.experiments) {
    if (!after.experiments.some((candidate) => candidate.id === row.id)) {
      experiments.removed.push({
        id: row.id,
        projectId: row.projectId,
        hypothesis: row.hypothesis,
        status: row.status,
        outcome: row.outcome,
      })
    }
  }

  const decisions: DecisionDiff = { added: [], removed: [], superseded: [] }
  const beforeDecisions = byId(before.decisions)
  for (const row of after.decisions) {
    const previous = beforeDecisions.get(row.id)
    if (!previous) {
      decisions.added.push({
        id: row.id,
        projectId: row.projectId,
        statement: row.statement,
        decidedAt: row.decidedAt,
        status: row.status,
      })
      continue
    }
    if (previous.status === 'active' && row.status === 'superseded') {
      decisions.superseded.push({
        id: row.id,
        projectId: row.projectId,
        statement: row.statement,
        supersededAt: row.supersededAt,
      })
    }
  }
  for (const row of before.decisions) {
    if (!after.decisions.some((candidate) => candidate.id === row.id)) {
      decisions.removed.push({
        id: row.id,
        projectId: row.projectId,
        statement: row.statement,
        decidedAt: row.decidedAt,
        status: row.status,
      })
    }
  }

  const identical =
    projects.added.length + projects.removed.length + projects.renamed.length + projects.statusChanged.length === 0 &&
    assumptions.added.length + assumptions.removed.length + assumptions.statusChanged.length === 0 &&
    experiments.added.length +
      experiments.removed.length +
      experiments.statusChanged.length +
      experiments.outcomeChanged.length ===
      0 &&
    decisions.added.length + decisions.removed.length + decisions.superseded.length === 0

  return {
    from: fileMeta(fromPath, before),
    to: fileMeta(toPath, after),
    identical,
    projects,
    assumptions,
    experiments,
    decisions,
  }
}

export function renderDiffText(report: DiffReport): string {
  const lines: string[] = [`${report.from.path} -> ${report.to.path}`, '']
  if (report.identical) {
    lines.push('No changes.')
    return `${lines.join('\n')}\n`
  }

  const sections: { title: string; lines: string[] }[] = []

  const projectLines = [
    ...report.projects.added.map((row) => `  + ${row.id}  ${row.name} [${row.status}]`),
    ...report.projects.removed.map((row) => `  - ${row.id}  ${row.name} [${row.status}]`),
    ...report.projects.renamed.map((row) => `  ~ ${row.id}  renamed: "${row.from}" -> "${row.to}"`),
    ...report.projects.statusChanged.map(
      (row) => `  ~ ${row.id}  ${row.name}  status: ${row.from} -> ${row.to}`,
    ),
  ]
  sections.push({ title: 'Projects', lines: projectLines })

  const assumptionLines = [
    ...report.assumptions.added.map(
      (row) => `  + ${row.id}  [${row.status}] ${row.type}  (${row.projectId})  ${row.statement}`,
    ),
    ...report.assumptions.removed.map(
      (row) => `  - ${row.id}  [${row.status}] ${row.type}  (${row.projectId})  ${row.statement}`,
    ),
    ...report.assumptions.statusChanged.map(
      (row) => `  ~ ${row.id}  status: ${row.from} -> ${row.to}  (${row.projectId})  ${row.statement}`,
    ),
  ]
  sections.push({ title: 'Assumptions', lines: assumptionLines })

  const experimentLines = [
    ...report.experiments.added.map(
      (row) => `  + ${row.id}  [${row.status}] outcome=${row.outcome ?? 'none'}  (${row.projectId})  ${row.hypothesis}`,
    ),
    ...report.experiments.removed.map(
      (row) => `  - ${row.id}  [${row.status}] outcome=${row.outcome ?? 'none'}  (${row.projectId})  ${row.hypothesis}`,
    ),
    ...report.experiments.statusChanged.map(
      (row) => `  ~ ${row.id}  status: ${row.from} -> ${row.to}  (${row.projectId})  ${row.hypothesis}`,
    ),
    ...report.experiments.outcomeChanged.map((row) => {
      const evidence =
        row.evidenceType === null && row.evidenceStrength === null
          ? ''
          : `  evidence=${row.evidenceType ?? '-'}/${row.evidenceStrength ?? '-'}`
      return `  ~ ${row.id}  outcome: ${row.from ?? 'none'} -> ${row.to ?? 'none'}${evidence}  (${row.projectId})  ${row.hypothesis}`
    }),
  ]
  sections.push({ title: 'Experiments', lines: experimentLines })

  const decisionLines = [
    ...report.decisions.added.map(
      (row) => `  + ${row.id}  [${row.status}] decided ${row.decidedAt}  (${row.projectId})  ${row.statement}`,
    ),
    ...report.decisions.removed.map(
      (row) => `  - ${row.id}  [${row.status}] decided ${row.decidedAt}  (${row.projectId})  ${row.statement}`,
    ),
    ...report.decisions.superseded.map(
      (row) =>
        `  ~ ${row.id}  superseded ${row.supersededAt ?? '(no date)'}  (${row.projectId})  ${row.statement}`,
    ),
  ]
  sections.push({ title: 'Decisions', lines: decisionLines })

  for (const section of sections) {
    if (section.lines.length === 0) continue
    lines.push(section.title, ...section.lines, '')
  }
  while (lines.at(-1) === '') lines.pop()
  return `${lines.join('\n')}\n`
}
