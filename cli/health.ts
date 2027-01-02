import { discoveryHealth, type DiscoveryHealth } from '@/lib/discovery-health'
import type { DcopilotFile } from '@/services/backup/schema'
import { fileHeadline, fileMeta, formatRatio, type FileMeta } from './meta'

/**
 * `dcopilot health` — the browser's discovery-health ratios, read from a file.
 *
 * Definitions are NOT re-implemented here: the counts come from the app's
 * `discoveryHealth()` (src/lib/discovery-health.ts). This module only divides
 * numerator by denominator, applies thresholds and renders the report.
 */

export const METRIC_NAMES = [
  'assumptionsWithEvidence',
  'experimentsWithThreshold',
  'contestedOpportunities',
  'decisionsWithEvidence',
] as const

export type MetricName = (typeof METRIC_NAMES)[number]

/** Definition shown in `--help` and in the text report — one place, no drift. */
export const METRIC_HELP: Record<MetricName, string> = {
  assumptionsWithEvidence:
    'non-archived assumptions supported by at least one experiment that has a recorded outcome',
  experimentsWithThreshold: 'experiments whose success criteria state a number',
  contestedOpportunities: 'opportunities with two or more solutions competing under them',
  decisionsWithEvidence: 'decisions linked to at least one experiment that has a recorded outcome',
}

export interface MetricValue {
  /** numerator / denominator; null when the denominator is 0 (no data). */
  value: number | null
  numerator: number
  denominator: number
}

export type Metrics = Record<MetricName, MetricValue>

export interface Threshold {
  metric: MetricName
  threshold: number
}

export interface ThresholdCheck {
  metric: MetricName
  threshold: number
  value: number | null
  /**
   * value >= threshold. A null value (empty denominator, n/a) has nothing to
   * compare: threshold 0 means "no requirement" and passes, any positive
   * threshold fails.
   */
  pass: boolean
}

export interface ProjectHealth {
  id: string
  name: string
  metrics: Metrics
}

/** `--project` scope echoed in the report (absent when the whole file is reported). */
export interface HealthScope {
  id: string
  name: string
}

export interface HealthReport {
  file: FileMeta
  /** Present only when `--project` narrowed the report to one project. */
  project?: HealthScope
  /** True when every threshold passed (always true without --fail-under). */
  ok: boolean
  metrics: Metrics
  /** Raw counts behind the ratios, for consumers that prefer absolute numbers. */
  counts: DiscoveryHealth
  projects: ProjectHealth[]
  checks: ThresholdCheck[]
}

export type ProjectRow = DcopilotFile['projects'][number]

/**
 * Resolves `--project <id|name>`: exact id first, then exact project name
 * (surrounding whitespace around the selector is ignored; matching stays
 * case-sensitive). No match, several same-named projects, or an id hit and a
 * name hit pointing at *different* projects is an argument error (exit 2,
 * listing the candidates), never a silent pick or fallback to the whole file.
 */
export function selectProject(
  projects: DcopilotFile['projects'],
  selector: string,
): { ok: true; project: ProjectRow } | { ok: false; message: string } {
  const byId = projects.find((project) => project.id === selector)
  const needle = selector.trim()
  const byName = projects.filter((project) => project.name === needle)
  if (byId) {
    const otherNameHits = byName.filter((project) => project.id !== byId.id)
    if (otherNameHits.length > 0) {
      const candidates = `${byId.id} ${JSON.stringify(byId.name)} (by id), ${otherNameHits
        .map((project) => `${project.id} ${JSON.stringify(project.name)} (by name)`)
        .join(', ')}`
      return {
        ok: false,
        message: `--project '${selector}' is ambiguous: it matches ${candidates}`,
      }
    }
    return { ok: true, project: byId }
  }
  if (byName.length === 1) return { ok: true, project: byName[0]! }
  if (byName.length > 1) {
    return {
      ok: false,
      message: `--project '${selector}' is ambiguous: ${byName.length} projects share that name (ids: ${byName
        .map((project) => project.id)
        .join(', ')})`,
    }
  }
  const known =
    projects.length === 0
      ? 'none'
      : projects.map((project) => `${project.id} ${JSON.stringify(project.name)}`).join(', ')
  return { ok: false, message: `--project '${selector}' matches no project (projects in file: ${known})` }
}

function countsFor(file: DcopilotFile, projectId: string | null): DiscoveryHealth {
  const inScope = <T extends { projectId: string }>(rows: T[]): T[] =>
    projectId === null ? rows : rows.filter((row) => row.projectId === projectId)
  return discoveryHealth({
    assumptions: inScope(file.assumptions),
    experiments: inScope(file.experiments),
    nodes: inScope(file.ostNodes),
    decisions: inScope(file.decisions),
  })
}

function ratio(numerator: number, denominator: number): MetricValue {
  return { value: denominator === 0 ? null : numerator / denominator, numerator, denominator }
}

export function metricsFromHealth(health: DiscoveryHealth): Metrics {
  return {
    assumptionsWithEvidence: ratio(health.assumptionsWithEvidence, health.assumptionsTotal),
    experimentsWithThreshold: ratio(health.experimentsWithThreshold, health.experimentsTotal),
    contestedOpportunities: ratio(health.contestedOpportunities, health.opportunitiesTotal),
    decisionsWithEvidence: ratio(health.decisionsWithEvidence, health.decisionsTotal),
  }
}

/** Parses `--fail-under` values; every problem is a usage error (exit 2). */
export function parseThresholds(raw: string[]): { ok: true; thresholds: Threshold[] } | { ok: false; message: string } {
  const thresholds: Threshold[] = []
  for (const entry of raw) {
    const separator = entry.indexOf('=')
    if (separator === -1) {
      return { ok: false, message: `--fail-under '${entry}': expected <metric>=<threshold>` }
    }
    const name = entry.slice(0, separator).trim()
    const rawValue = entry.slice(separator + 1).trim()
    if (!(METRIC_NAMES as readonly string[]).includes(name)) {
      return {
        ok: false,
        message: `--fail-under '${entry}': unknown metric '${name}' (expected one of: ${METRIC_NAMES.join(', ')})`,
      }
    }
    if (rawValue === '' || !/^[0-9]*\.?[0-9]+$/.test(rawValue)) {
      return { ok: false, message: `--fail-under '${entry}': threshold '${rawValue}' is not a number in [0, 1]` }
    }
    const threshold = Number(rawValue)
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
      return { ok: false, message: `--fail-under '${entry}': threshold must be between 0 and 1` }
    }
    thresholds.push({ metric: name as MetricName, threshold })
  }
  return { ok: true, thresholds }
}

export function evaluateThresholds(metrics: Metrics, thresholds: Threshold[]): ThresholdCheck[] {
  return thresholds.map(({ metric, threshold }) => {
    const value = metrics[metric].value
    // Empty denominator → n/a. Threshold 0 is treated as "no requirement" and
    // passes, so an empty project can be checked without turning CI red; any
    // positive threshold still fails because there is no ratio to compare.
    const pass = value === null ? threshold === 0 : value >= threshold
    return { metric, threshold, value, pass }
  })
}

export function buildHealthReport(
  path: string,
  file: DcopilotFile,
  thresholds: Threshold[],
  options?: { project?: ProjectRow },
): HealthReport {
  const fileMetaValue = fileMeta(path, file)

  if (options?.project) {
    // `--project`: ratios, counts and threshold checks describe that project
    // only; the report carries no other project.
    const project = options.project
    const counts = countsFor(file, project.id)
    const metrics = metricsFromHealth(counts)
    const checks = evaluateThresholds(metrics, thresholds)
    return {
      file: fileMetaValue,
      project: { id: project.id, name: project.name },
      ok: checks.every((check) => check.pass),
      metrics,
      counts,
      projects: [{ id: project.id, name: project.name, metrics }],
      checks,
    }
  }

  const counts = countsFor(file, null)
  const metrics = metricsFromHealth(counts)
  const checks = evaluateThresholds(metrics, thresholds)
  const projects = file.projects.map((project) => ({
    id: project.id,
    name: project.name,
    metrics: metricsFromHealth(countsFor(file, project.id)),
  }))
  return {
    file: fileMetaValue,
    ok: checks.every((check) => check.pass),
    metrics,
    counts,
    projects,
    checks,
  }
}

/** Shared by `health` and the health block of `inspect`. */
export function renderMetricLines(metrics: Metrics): string[] {
  return METRIC_NAMES.map((name) => {
    const { value, numerator, denominator } = metrics[name]
    const padded = name.padEnd(26)
    return `  ${padded} ${formatRatio(value)}  (${numerator}/${denominator})  ${METRIC_HELP[name]}`
  })
}

export function renderHealthText(report: HealthReport): string {
  const lines: string[] = [fileHeadline(report.file)]
  if (report.project) lines.push(`Project: ${report.project.id}  ${report.project.name}`)
  lines.push('', 'Metrics')
  lines.push(...renderMetricLines(report.metrics))

  if (report.projects.length > 1) {
    lines.push('', 'Per project')
    for (const project of report.projects) {
      lines.push(`  ${project.id}  ${project.name}`)
      for (const name of METRIC_NAMES) {
        const { value, numerator, denominator } = project.metrics[name]
        lines.push(`    ${name.padEnd(26)} ${formatRatio(value)}  (${numerator}/${denominator})`)
      }
    }
  }

  if (report.checks.length > 0) {
    lines.push('', 'Thresholds')
    for (const check of report.checks) {
      const status = check.pass ? 'PASS' : 'FAIL'
      const label = `${check.metric} >= ${check.threshold}`
      lines.push(`  ${status}  ${label.padEnd(44)} value ${formatRatio(check.value)}`)
    }
    lines.push('', report.ok ? 'Result: all thresholds met.' : 'Result: at least one threshold missed.')
  }
  return `${lines.join('\n')}\n`
}
