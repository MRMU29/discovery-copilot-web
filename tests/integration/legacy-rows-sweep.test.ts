// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest'
import 'fake-indexeddb/auto'
import { db, resetDb } from '@/db/db'
import type {
  AiRequest,
  Assumption,
  Decision,
  Experiment,
  OstNode,
  Project,
  ProviderConfigRow,
  Report,
  SettingsRow,
} from '@/schemas/entities'
import type { WidgetQuery } from '@/schemas/plugin'
import { listProviders } from '@/services/ai-providers'
import { listAllAssumptions } from '@/services/assumptions'
import { listAllDecisions } from '@/services/decisions'
import { listAllExperiments } from '@/services/experiments'
import { listOstNodesByProject } from '@/services/ost'
import { runWidgetQuery } from '@/services/plugin-metrics'
import { loadPortfolioReview } from '@/services/portfolio-review'
import { buildProjectPackage } from '@/services/project-package'
import { listAllProjects } from '@/services/projects'
import { buildReportContext } from '@/services/report-ai'
import { listAllReports, listReportsByProject } from '@/services/reports'
import { getSettings } from '@/services/settings'

/**
 * A2 · 「旧行不崩」全表扫描（H2/H4 类缺陷）。
 *
 * 九张表各塞一条缺所有可选字段的旧行，然后走一遍服务读路径、导出、
 * 报告上下文、阶段复盘和 9 个插件小组件查询，确认 zod 默认值把所有
 * 缺口兜住且关键汇总值没有 NaN。
 *
 * 命令面板项目搜索目前内联在 src/components/command/CommandPalette.tsx
 * 的 useMemo 中，没有可直接调用的纯函数，按任务书约定跳过并在报告中说明。
 */
const PROJECT_ID = 'legacy-project-sweep'
const TS = '2026-01-01T00:00:00.000Z'

beforeAll(async () => {
  await resetDb()
  await db.projects.add({
    id: PROJECT_ID,
    name: '旧数据全表项目',
    createdAt: TS,
    updatedAt: TS,
    // 缺 description / status / deletedAt
  } as unknown as Project)
  await db.assumptions.add({
    id: 'legacy-assumption-sweep',
    projectId: PROJECT_ID,
    type: 'value',
    statement: '缺所有可选字段的旧假设',
    impact: 4,
    risk: 2,
    createdAt: TS,
    updatedAt: TS,
    // 缺 confidence / priorityScore / status / sources
  } as unknown as Assumption)
  await db.experiments.add({
    id: 'legacy-experiment-sweep',
    projectId: PROJECT_ID,
    hypothesis: '缺所有可选字段的旧实验',
    method: '访谈',
    createdAt: TS,
    updatedAt: TS,
    // 缺 assumptionId / successCriteria / status / result / outcome /
    // evidenceType / evidenceStrength / metric / actualValue / ifSupported / ifRefuted / sources
  } as unknown as Experiment)
  await db.ost_nodes.add({
    id: 'legacy-ost-sweep',
    projectId: PROJECT_ID,
    type: 'outcome',
    title: '缺所有可选字段的旧 OST 节点',
    createdAt: TS,
    // 缺 parentId / position / linkedAssumptionId / linkedExperimentId / importance / satisfaction / sources
  } as unknown as OstNode)
  await db.reports.add({
    id: 'legacy-report-sweep',
    projectId: PROJECT_ID,
    title: '缺所有可选字段的旧报告',
    createdAt: TS,
    updatedAt: TS,
    // 缺 content / generatedAt / generatedSections
  } as unknown as Report)
  await db.decisions.add({
    id: 'legacy-decision-sweep',
    projectId: PROJECT_ID,
    statement: '缺所有可选字段的旧决策',
    decidedAt: TS,
    createdAt: TS,
    updatedAt: TS,
    // 缺 rationale / linkedAssumptionIds / linkedExperimentIds / status / supersededAt
  } as unknown as Decision)
  await db.ai_requests.add({
    providerId: 'legacy-provider-sweep',
    model: 'legacy-model',
    kind: 'json',
    promptId: 'legacy-prompt',
    promptVersion: '1.0.0',
    inputTokens: 1,
    outputTokens: 1,
    status: 'ok',
    durationMs: 1,
    createdAt: new Date().toISOString(),
    // 缺 id / projectId / promptOptions / estimatedUsd / errorCode
  } as unknown as AiRequest)
  await db.ai_providers.add({
    id: 'legacy-provider-sweep',
    label: '旧 Provider',
    kind: 'openai-compatible',
    baseUrl: 'https://legacy.example.test/v1',
    model: 'legacy-model',
    createdAt: TS,
  } as unknown as ProviderConfigRow)
  await db.settings.add({
    key: 'app',
    updatedAt: TS,
    // 缺 theme / language / defaultProviderId / aiMode / perRequestBudgetUsd / monthlyBudgetUsd / lastBackupAt
  } as unknown as SettingsRow)
})

describe('legacy rows sweep — every table tolerates missing optional fields', () => {
  it('normalizes all nine legacy table rows through service read paths', async () => {
    const projects = await listAllProjects()
    const project = projects.find((row) => row.id === PROJECT_ID)
    expect(project).toMatchObject({
      id: PROJECT_ID,
      name: '旧数据全表项目',
      description: '',
      status: 'active',
      deletedAt: null,
    })

    const assumptions = await listAllAssumptions()
    const assumption = assumptions.find((row) => row.id === 'legacy-assumption-sweep')
    expect(assumption).toMatchObject({
      confidence: null,
      priorityScore: 0,
      status: 'open',
      sources: [],
    })

    const experiments = await listAllExperiments()
    const experiment = experiments.find((row) => row.id === 'legacy-experiment-sweep')
    expect(experiment).toMatchObject({
      assumptionId: null,
      successCriteria: null,
      status: 'planned',
      result: null,
      outcome: null,
      evidenceType: null,
      evidenceStrength: null,
      metric: '',
      actualValue: '',
      ifSupported: null,
      ifRefuted: null,
      sources: [],
    })

    const ostNodes = await listOstNodesByProject(PROJECT_ID)
    const ostNode = ostNodes.find((row) => row.id === 'legacy-ost-sweep')
    expect(ostNode).toMatchObject({
      parentId: null,
      position: { x: 0, y: 0 },
      linkedAssumptionId: null,
      linkedExperimentId: null,
      importance: null,
      satisfaction: null,
      sources: [],
    })

    const reports = await listReportsByProject(PROJECT_ID)
    const report = reports.find((row) => row.id === 'legacy-report-sweep')
    expect(report).toMatchObject({ content: '', generatedAt: null, generatedSections: [] })
    const allReports = await listAllReports()
    expect(allReports.some((row) => row.id === 'legacy-report-sweep')).toBe(true)

    const decisions = await listAllDecisions()
    const decision = decisions.find((row) => row.id === 'legacy-decision-sweep')
    expect(decision).toMatchObject({
      rationale: '',
      linkedAssumptionIds: [],
      linkedExperimentIds: [],
      status: 'active',
      supersededAt: null,
    })

    const settings = await getSettings()
    expect(settings).toMatchObject({
      theme: 'system',
      language: 'zh-Hans',
      defaultProviderId: null,
      aiMode: 'relay',
      perRequestBudgetUsd: null,
      monthlyBudgetUsd: null,
      lastBackupAt: null,
      updatedAt: TS,
    })

    const providers = await listProviders()
    expect(providers.map((row) => row.id)).toContain('legacy-provider-sweep')
  })

  it('project package (standard + review) and report context do not throw', async () => {
    for (const mode of ['standard', 'review'] as const) {
      const pkg = await buildProjectPackage(PROJECT_ID, mode)
      expect(pkg.ok).toBe(true)
      if (pkg.ok) {
        expect(pkg.html).toContain('旧数据全表项目')
        expect(pkg.html).toContain('缺所有可选字段的旧假设')
        expect(pkg.bytes).toBeGreaterThan(0)
      }
    }
    const context = await buildReportContext(PROJECT_ID)
    expect(context).toContain('缺所有可选字段的旧假设')
    expect(context).toContain('优先分 0.00')
    expect(context).toContain('缺所有可选字段的旧 OST 节点')
    expect(context).toContain('缺所有可选字段的旧决策')
  })

  it('portfolio review tolerates legacy rows and uses null-safe usage amounts', async () => {
    const review = await loadPortfolioReview(30)
    expect(Number.isFinite(review.totals.totalActivity)).toBe(true)
    expect(review.totals.experimentOutcomes.unclassified).toBe(review.totals.experimentsCompleted)
    expect(review.usage).toMatchObject({ requestCount: 1, estimatedUsd: 0 })
  })

  it('all 9 plugin widget queries resolve with sane legacy values', async () => {
    const projectScope = { kind: 'project' as const, projectId: PROJECT_ID }
    const dashboardScope = { kind: 'dashboard' as const }
    const cases: {
      query: WidgetQuery
      params?: { limit?: number }
      scope: typeof projectScope | typeof dashboardScope
    }[] = [
      { query: 'dashboard.summary', scope: dashboardScope },
      { query: 'project.counts', scope: projectScope },
      { query: 'assumptions.byStatus', scope: projectScope },
      { query: 'assumptions.byType', scope: projectScope },
      { query: 'assumptions.topPriority', params: { limit: 5 }, scope: projectScope },
      { query: 'experiments.byStatus', scope: projectScope },
      { query: 'experiments.outcomes', scope: projectScope },
      { query: 'evidence.coverage', scope: projectScope },
      { query: 'decisions.summary', params: { limit: 3 }, scope: projectScope },
    ]
    const results = new Map<string, unknown>()
    for (const entry of cases) {
      const data = await runWidgetQuery(entry.query, entry.params, entry.scope)
      expect(data, entry.query).toBeDefined()
      results.set(entry.query, data)
    }

    const counts = results.get('project.counts') as {
      assumptions: number
      experiments: number
      decisions: number
      ostNodes: number
      reports: number
      openAssumptions: number
    }
    expect(counts).toMatchObject({
      assumptions: 1,
      experiments: 1,
      decisions: 1,
      ostNodes: 1,
      reports: 1,
      openAssumptions: 1,
    })

    const coverage = results.get('evidence.coverage') as {
      total: number
      labeled: number
      ratio: number
    }
    expect(coverage.total).toBe(1)
    expect(coverage.labeled).toBe(0)
    expect(coverage.ratio).toBe(0)

    const outcomes = results.get('experiments.outcomes') as {
      supported: number
      refuted: number
      inconclusive: number
      unlabeled: number
    }
    expect(outcomes.unlabeled).toBe(counts.experiments)

    const top = results.get('assumptions.topPriority') as {
      id: string
      priorityScore: number
    }[]
    expect(top).toHaveLength(1)
    for (const item of top) expect(Number.isFinite(item.priorityScore)).toBe(true)
    const scores = top.map((item) => item.priorityScore)
    expect(scores).toEqual([...scores].sort((a, b) => b - a))

    const decisionSummary = results.get('decisions.summary') as {
      total: number
      active: number
      superseded: number
    }
    expect(decisionSummary).toMatchObject({ total: 1, active: 1, superseded: 0 })
  })
})
