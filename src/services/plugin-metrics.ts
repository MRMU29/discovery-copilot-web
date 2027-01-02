import type { PluginWidgetData, WidgetQuery } from '@/schemas/plugin'
import { EVIDENCE_STRENGTHS, EVIDENCE_TYPES } from '@/schemas/entities'
import { DomainError } from '@/lib/errors'
import { listAssumptionsByProject } from './assumptions'
import { listDecisionsByProject } from './decisions'
import { listExperimentsByProject } from './experiments'
import { listOstNodesByProject } from './ost'
import { listAllProjects } from './projects'
import { listReportsByProject } from './reports'
import { readDiscoveryActivity } from './discovery-readings'

/**
 * 声明式小组件的只读指标查询层：只实现 dc-plugin/1 的 9 个白名单查询，
 * 无任意查询字符串、无参数拼接；返回纯 JSON，行数受 params.limit（1–10）约束。
 *
 * 读路径与首页读数同一口径：每个 project 作用域查询都走已归一化的
 * `list*ByProject`（readRow + zod 默认值），不直接读裸表行——旧行缺
 * evidenceType/outcome/priorityScore 时，裸行会把 `undefined !== null`
 * 误判成「已标注」、把缺席的 conclusion 漏计、把排序算成 NaN。
 */

export type PluginMetricScope =
  | { kind: 'project'; projectId: string }
  | { kind: 'dashboard' }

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
  if (scope.kind !== 'project') {
    throw new DomainError('INVALID_INPUT', '该查询只支持项目作用域', {
      key: 'errors.pluginMetrics.projectScopeOnly',
    })
  }
  return scope.projectId
}

/** 执行单个白名单查询并返回纯 JSON 数据。 */
export async function runWidgetQuery(
  query: WidgetQuery,
  params: { limit?: number } = {},
  scope: PluginMetricScope,
): Promise<unknown> {
  switch (query) {
    case 'dashboard.summary': {
      const projects = (await listAllProjects()).filter((p) => !p.deletedAt)
      const activity = await readDiscoveryActivity(projects, Date.now())
      const { pulse } = activity
      return {
        projects: pulse.projects,
        activeProjects: pulse.activeProjects,
        assumptions: activity.assumptions.length,
        openAssumptions: pulse.openAssumptions,
        experimentsRunning: pulse.experimentsRunning,
        staleExperiments: pulse.staleExperiments,
      }
    }
    case 'project.counts': {
      const projectId = requireProject(scope)
      const [assumptions, experiments, decisions, ostNodes, reports] = await Promise.all([
        listAssumptionsByProject(projectId),
        listExperimentsByProject(projectId),
        listDecisionsByProject(projectId),
        listOstNodesByProject(projectId),
        listReportsByProject(projectId),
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
      const counts = countBy(await listAssumptionsByProject(projectId), (a) => a.status)
      return Object.entries(counts).map(([status, count]) => ({ status, count }))
    }
    case 'assumptions.byType': {
      const projectId = requireProject(scope)
      const counts = countBy(await listAssumptionsByProject(projectId), (a) => a.type)
      return Object.entries(counts).map(([type, count]) => ({ type, count }))
    }
    case 'assumptions.topPriority': {
      const projectId = requireProject(scope)
      const limit = clampLimit(params.limit, 5)
      return [...(await listAssumptionsByProject(projectId))]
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
      const counts = countBy(await listExperimentsByProject(projectId), (e) => e.status)
      return Object.entries(counts).map(([status, count]) => ({ status, count }))
    }
    case 'experiments.outcomes': {
      const projectId = requireProject(scope)
      const experiments = await listExperimentsByProject(projectId)
      return {
        supported: experiments.filter((e) => e.outcome === 'supported').length,
        refuted: experiments.filter((e) => e.outcome === 'refuted').length,
        inconclusive: experiments.filter((e) => e.outcome === 'inconclusive').length,
        unlabeled: experiments.filter((e) => e.outcome === null).length,
      }
    }
    case 'evidence.coverage': {
      const projectId = requireProject(scope)
      const experiments = await listExperimentsByProject(projectId)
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
      const decisions = await listDecisionsByProject(projectId)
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
      throw new DomainError('INVALID_INPUT', `未知的小组件查询：${String(query)}`, {
        key: 'errors.pluginMetrics.unknownQuery',
        params: { query: String(query) },
      })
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
