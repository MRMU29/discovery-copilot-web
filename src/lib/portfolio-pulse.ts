import type { Assumption, Experiment, Project } from '@/schemas/entities'

export const STALE_EXPERIMENT_MS = 14 * 24 * 60 * 60 * 1000

/** 脉搏只读项目的 id 与 status，调用方可传完整 Project 或读数裁剪后的最小形状。 */
export type PortfolioPulseProject = Pick<Project, 'id' | 'status'>

export interface PortfolioPulseInput {
  projects: readonly PortfolioPulseProject[]
  assumptions: Assumption[]
  experiments: Experiment[]
  nowMs: number
}

export interface PortfolioPulse {
  projects: number
  activeProjects: number
  openAssumptions: number
  experimentsRunning: number
  staleExperiments: number
}

/**
 * Cross-project discovery pulse, shared with the `dashboard.summary` widget
 * query so the native Dashboard block and plugin widgets always agree.
 * Callers pass non-deleted projects (archived included), as `listActiveProjects`
 * already excludes soft-deleted rows.
 */
export function buildPortfolioPulse(input: PortfolioPulseInput): PortfolioPulse {
  const { projects, assumptions, experiments, nowMs } = input
  const projectIds = new Set(projects.map((project) => project.id))
  const staleBefore = nowMs - STALE_EXPERIMENT_MS

  let openAssumptions = 0
  for (const assumption of assumptions) {
    if (!projectIds.has(assumption.projectId)) continue
    if (assumption.status === 'open') openAssumptions += 1
  }

  let experimentsRunning = 0
  let staleExperiments = 0
  for (const experiment of experiments) {
    if (!projectIds.has(experiment.projectId)) continue
    if (experiment.status !== 'running') continue
    experimentsRunning += 1
    if (Date.parse(experiment.updatedAt) < staleBefore) staleExperiments += 1
  }

  return {
    projects: projects.length,
    activeProjects: projects.filter((project) => project.status !== 'archived').length,
    openAssumptions,
    experimentsRunning,
    staleExperiments,
  }
}
