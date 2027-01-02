import {
  buildPortfolioReview,
  portfolioReviewWindowStart,
  type PortfolioReview,
  type PortfolioReviewDays,
} from '@/lib/portfolio-review'
import { listUsageSince } from './ai-usage'
import { listAllAssumptions } from './assumptions'
import { listAllDecisions } from './decisions'
import { listAllExperiments } from './experiments'
import { listAllProjects } from './projects'
import { listAllReports } from './reports'

/**
 * 阶段复盘的数据装载（跨项目，只读）：六张表各读一次后全部交给纯函数
 * `buildPortfolioReview` 聚合；口径、渲染与导出都在 `@/lib/portfolio-review`。
 * UI 只调本模块，不直连 db / repos。
 */
export async function loadPortfolioReview(
  days: PortfolioReviewDays,
  now: Date = new Date(),
): Promise<PortfolioReview> {
  // 用量行集与聚合共用同一个窗口起点，避免边界差一毫秒。
  const since = portfolioReviewWindowStart(days, now)
  const [projects, assumptions, experiments, decisions, reports, usage] = await Promise.all([
    listAllProjects(),
    listAllAssumptions(),
    listAllExperiments(),
    listAllDecisions(),
    listAllReports(),
    listUsageSince(since),
  ])
  // 回收站项目的 AI 花费不计入复盘（与「回收站项目与其子行一律不计」同口径）；
  // projectId 为 null 的全局调用（不属于任何项目）仍计入。
  const liveProjectIds = new Set(projects.filter((project) => project.deletedAt == null).map((project) => project.id))
  const visibleUsage = usage.filter((row) => row.projectId == null || liveProjectIds.has(row.projectId))
  return buildPortfolioReview({
    projects,
    assumptions,
    experiments,
    decisions,
    reports,
    usage: visibleUsage,
    days,
    now,
  })
}
