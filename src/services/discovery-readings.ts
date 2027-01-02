import { summarizePending, type PendingSummary } from '@/lib/next-actions'
import { buildPortfolioPulse, type PortfolioPulse } from '@/lib/portfolio-pulse'
import type { Assumption, Decision, Experiment, Project } from '@/schemas/entities'
import { listAllAssumptions } from './assumptions'
import { listAllDecisions } from './decisions'
import { listAllExperiments } from './experiments'

/**
 * 首页活动读数（C4）：`useDashboardReadings` 的第二阶段与 plugin-metrics 的
 * `dashboard.summary` 共用这一条读取入口。
 *
 * 三张活动表各读一次（走 C3 收口的 `listAll*` 归一化读路径），再按传入项目集合
 * 裁剪后交给纯函数 `summarizePending` / `buildPortfolioPulse` 派生待办与脉搏。
 * 因为输入是归一化行，旧行缺 `confidence/status/priorityScore` 等可选字段时，
 * 首页与小组件得到的是同一组数字；读取次数也不再随项目数增长。
 */

/** 活动读数只需要项目的 id / name / status。调用方传入非删除项目（归档也算）。 */
export type ActivityProject = Pick<Project, 'id' | 'name' | 'status'>

export interface DiscoveryActivity {
  /** 归一化后、且属于传入项目集合的假设行（dashboard.summary 的 assumptions 计数口径）。 */
  assumptions: Assumption[]
  /** 归一化后、且属于传入项目集合的实验行。 */
  experiments: Experiment[]
  /** 归一化后、且属于传入项目集合的决策行。 */
  decisions: Decision[]
  /** 待办摘要：只覆盖活跃项目（归档项目不产生待办）。 */
  pending: PendingSummary
  /** 跨项目脉搏：覆盖传入的全部非删除项目（含归档）。 */
  pulse: PortfolioPulse
}

export async function readDiscoveryActivity(
  projects: readonly ActivityProject[],
  nowMs: number = Date.now(),
): Promise<DiscoveryActivity> {
  const [allAssumptions, allExperiments, allDecisions] = await Promise.all([
    listAllAssumptions(),
    listAllExperiments(),
    listAllDecisions(),
  ])
  const projectIds = new Set(projects.map((project) => project.id))
  const assumptions = allAssumptions.filter((row) => projectIds.has(row.projectId))
  const experiments = allExperiments.filter((row) => projectIds.has(row.projectId))
  const decisions = allDecisions.filter((row) => projectIds.has(row.projectId))
  const active = projects.filter((project) => project.status !== 'archived')
  return {
    assumptions,
    experiments,
    decisions,
    pending: summarizePending(
      active.map((project) => ({ id: project.id, name: project.name })),
      assumptions,
      experiments,
      decisions,
    ),
    pulse: buildPortfolioPulse({ projects, assumptions, experiments, nowMs }),
  }
}
