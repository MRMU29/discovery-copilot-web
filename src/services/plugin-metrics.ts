import type { PluginWidgetData, WidgetQuery } from '@/schemas/plugin'
import {
  EVIDENCE_STRENGTHS,
  EVIDENCE_TYPES,
  type Experiment,
  type Project,
} from '@/schemas/entities'
import {
  assumptionsRepo,
  decisionsRepo,
  experimentsRepo,
  ostRepo,
  projectsRepo,
  reportsRepo,
} from '@/db/repositories'

/**
 * 声明式小组件的只读指标查询层：只实现 dc-plugin/1 的 9 个白名单查询，
 * 无任意查询字符串、无参数拼接；返回纯 JSON，行数受 params.limit（1–10）约束。
 */

export type PluginMetricScope =
  | { kind: 'project'; projectId: string }
  | { kind: 'dashboard' }

interface QueryDeps {
  project: (id: string) => Promise<Project | undefined>
  projectsAll: () => Promise<Project[]>
  assumptions: (projectId: string) => Promise<{ status: string; type: string; priorityScore: number; statement: string; id: string; impact: number; risk: number; confidence: number | null }[]>
  experiments: (projectId: string) => Promise<Experiment[]>
  decisions: (projectId: string) => Promise<{ id: string; statement: string; decidedAt: string; status: string }[]>
  ost: (projectId: string) => Promise<unknown[]>
  reports: (projectId: string) => Promise<unknown[]>
}

const defaultDeps: QueryDeps = {
  project: (id) => projectsRepo.get(id),
  projectsAll: () => projectsRepo.all(),
  assumptions: (id) => assumptionsRepo.byProject(id),
  experiments: (id) => experimentsRepo.byProject(id),
  decisions: (id) => decisionsRepo.byProject(id),
  ost: (id) => ostRepo.byProject(id),
  reports: (id) => reportsRepo.byProject(id),
}

function clampLimit(limit: number | undefined, fallback: number): number {
  if (limit === undefined) return fallback
  return Math.max(1, Math.min(10, Math.trunc(limit)))
}

function countBy<T>(items: T[], keyOf: (item: T) => string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const item of items) {
    const key = keyOf(item)
    out[key] = (out[key] ?? 0) + 1
  }
  return out
}

function requireProject(scope: PluginMetricScope): string {
  if (scope.kind !== 'project') throw new Error('该查询只支持项目作用域')
  return scope.projectId
}

/** 执行单个白名单查询并返回纯 JSON 数据。 */
export async function runWidgetQuery(
  query: WidgetQuery,
  params: { limit?: number } = {},
  scope: PluginMetricScope,
  deps: Partial<QueryDeps> = {},
): Promise<unknown> {
  const d: QueryDeps = { ...defaultDeps, ...deps }
  switch (query) {
    case 'dashboard.summary': {
      const projects = (await d.projectsAll()).filter((p) => !p.deletedAt)
      let openAssumptions = 0
      let assumptions = 0
      let experimentsRunning = 0
      let staleExperiments = 0
      const staleBefore = Date.now() - 14 * 24 * 60 * 60 * 1000
      for (const project of projects) {
        const [a, e] = await Promise.all([d.assumptions(project.id), d.experiments(project.id)])
        assumptions += a.length
        openAssumptions += a.filter((item) => item.status === 'open').length
        for (const item of e) {
          if (item.status === 'running') experimentsRunning += 1
          if (item.status === 'running' && Date.parse(item.updatedAt) < staleBefore) staleExperiments += 1
        }
      }
      return {
        projects: projects.length,
        activeProjects: projects.filter((p) => p.status !== 'archived').length,
        assumptions,
        openAssumptions,
        experimentsRunning,
        staleExperiments,
      }
    }
    case 'project.counts': {
      const projectId = requireProject(scope)
      const [assumptions, experiments, decisions, ostNodes, reports] = await Promise.all([
        d.assumptions(projectId),
        d.experiments(projectId),
        d.decisions(projectId),
        d.ost(projectId),
        d.reports(projectId),
      ])
      const status = countBy(assumptions, (a) => a.status)
      return {
        assumptions: assumptions.length,
        openAssumptions: status.open ?? 0,
        testingAssumptions: status.testing ?? 0,
        validatedAssumptions: status.validated ?? 0,
        invalidatedAssumptions: status.invalidated ?? 0,
        experiments: experiments.length,
        decisions: decisions.length,
        ostNodes: ostNodes.length,
        reports: reports.length,
      }
    }
    case 'assumptions.byStatus': {
      const projectId = requireProject(scope)
      const counts = countBy(await d.assumptions(projectId), (a) => a.status)
      return Object.entries(counts).map(([status, count]) => ({ status, count }))
    }
    case 'assumptions.byType': {
      const projectId = requireProject(scope)
      const counts = countBy(await d.assumptions(projectId), (a) => a.type)
      return Object.entries(counts).map(([type, count]) => ({ type, count }))
    }
    case 'assumptions.topPriority': {
      const projectId = requireProject(scope)
      const limit = clampLimit(params.limit, 5)
      return [...(await d.assumptions(projectId))]
        .sort((a, b) => b.priorityScore - a.priorityScore)
        .slice(0, limit)
        .map((a) => ({
          id: a.id,
          statement: a.statement.slice(0, 200),
          type: a.type,
          impact: a.impact,
          risk: a.risk,
          confidence: a.confidence,
          priorityScore: a.priorityScore,
          status: a.status,
        }))
    }
    case 'experiments.byStatus': {
      const projectId = requireProject(scope)
      const counts = countBy(await d.experiments(projectId), (e) => e.status)
      return Object.entries(counts).map(([status, count]) => ({ status, count }))
    }
    case 'experiments.outcomes': {
      const projectId = requireProject(scope)
      const experiments = await d.experiments(projectId)
      return {
        supported: experiments.filter((e) => e.outcome === 'supported').length,
        refuted: experiments.filter((e) => e.outcome === 'refuted').length,
        inconclusive: experiments.filter((e) => e.outcome === 'inconclusive').length,
        unlabeled: experiments.filter((e) => e.outcome === null).length,
      }
    }
    case 'evidence.coverage': {
      const projectId = requireProject(scope)
      const experiments = await d.experiments(projectId)
      const labeled = experiments.filter((e) => e.evidenceType !== null || e.evidenceStrength !== null).length
      return {
        total: experiments.length,
        labeled,
        ratio: experiments.length === 0 ? 0 : labeled / experiments.length,
        byType: EVIDENCE_TYPES.map((type) => ({
          type,
          count: experiments.filter((e) => e.evidenceType === type).length,
        })),
        byStrength: EVIDENCE_STRENGTHS.map((strength) => ({
          strength,
          count: experiments.filter((e) => e.evidenceStrength === strength).length,
        })),
      }
    }
    case 'decisions.summary': {
      const projectId = requireProject(scope)
      const limit = clampLimit(params.limit, 3)
      const decisions = await d.decisions(projectId)
      return {
        total: decisions.length,
        active: decisions.filter((item) => item.status === 'active').length,
        superseded: decisions.filter((item) => item.status === 'superseded').length,
        recent: [...decisions]
          .sort((a, b) => b.decidedAt.localeCompare(a.decidedAt))
          .slice(0, limit)
          .map((item) => ({ id: item.id, statement: item.statement, decidedAt: item.decidedAt })),
      }
    }
    default:
      throw new Error(`未知的小组件查询：${String(query)}`)
  }
}

/** 按 widget.data 声明批量取数；任一失败整体返回 null（调用方隐藏卡片）。 */
export async function runWidgetQueries(
  entries: PluginWidgetData[],
  scope: PluginMetricScope,
): Promise<Record<string, unknown> | null> {
  try {
    const values = await Promise.all(
      entries.map((entry) => runWidgetQuery(entry.query as WidgetQuery, entry.params, scope)),
    )
    const data: Record<string, unknown> = {}
    entries.forEach((entry, index) => {
      data[entry.key] = values[index]
    })
    return data
  } catch {
    return null
  }
}