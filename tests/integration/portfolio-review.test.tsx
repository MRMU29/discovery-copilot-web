// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, resetDb } from '@/db/db'
import {
  assumptionSchema,
  decisionSchema,
  experimentSchema,
  projectSchema,
  reportSchema,
} from '@/schemas/entities'
import { loadPortfolioReview } from '@/services/portfolio-review'
import { PortfolioReviewDialog } from '@/components/dashboard/PortfolioReviewDialog'

const DAY_MS = 24 * 60 * 60 * 1000
const NOW_MS = Date.parse('2027-01-01T00:00:00.000Z')
const NOW = new Date(NOW_MS)

const downloads = vi.hoisted(() => [] as { filename: string; content: string; mime: string }[])

vi.mock('@/lib/download', () => ({
  downloadFile: (filename: string, content: string, mime: string) => {
    downloads.push({ filename, content, mime })
  },
}))

vi.mock('@/lib/report-export', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/report-export')>()
  return { ...actual, loadBrandLogoDataUrl: vi.fn(async () => 'data:image/png;base64,AAAA') }
})

function isoAgo(ms: number): string {
  return new Date(NOW_MS - ms).toISOString()
}

function projectRow(id: string, name: string, extra: Record<string, unknown> = {}) {
  return projectSchema.parse({
    id,
    name,
    status: 'active',
    createdAt: isoAgo(120 * DAY_MS),
    updatedAt: isoAgo(2 * DAY_MS),
    ...extra,
  })
}

function assumptionRow(id: string, projectId: string, extra: Record<string, unknown> = {}) {
  return assumptionSchema.parse({
    id,
    projectId,
    type: 'value',
    statement: '假设',
    impact: 4,
    risk: 4,
    status: 'open',
    createdAt: isoAgo(60 * DAY_MS),
    updatedAt: isoAgo(60 * DAY_MS),
    ...extra,
  })
}

function experimentRow(id: string, projectId: string, extra: Record<string, unknown> = {}) {
  return experimentSchema.parse({
    id,
    projectId,
    hypothesis: '假设',
    method: '访谈',
    status: 'running',
    outcome: null,
    createdAt: isoAgo(60 * DAY_MS),
    updatedAt: isoAgo(60 * DAY_MS),
    ...extra,
  })
}

function decisionRow(id: string, projectId: string, extra: Record<string, unknown> = {}) {
  return decisionSchema.parse({
    id,
    projectId,
    statement: '决策',
    decidedAt: isoAgo(60 * DAY_MS),
    status: 'active',
    createdAt: isoAgo(60 * DAY_MS),
    updatedAt: isoAgo(60 * DAY_MS),
    ...extra,
  })
}

function reportRow(id: string, projectId: string, extra: Record<string, unknown> = {}) {
  return reportSchema.parse({
    id,
    projectId,
    title: '报告',
    content: '',
    createdAt: isoAgo(60 * DAY_MS),
    updatedAt: isoAgo(60 * DAY_MS),
    ...extra,
  })
}

async function seedWindowScenario(): Promise<void> {
  await db.projects.bulkPut([
    projectRow('p1', '上线项目'),
    projectRow('p2', '安静项目'),
    projectRow('p3', '回收站项目', { deletedAt: isoAgo(1 * DAY_MS) }),
  ])
  await db.assumptions.bulkPut([
    // 窗内新建
    assumptionRow('a1', 'p1', { createdAt: isoAgo(10 * DAY_MS), updatedAt: isoAgo(10 * DAY_MS) }),
    // 窗内验证（创建更早）
    assumptionRow('a2', 'p1', {
      status: 'validated',
      createdAt: isoAgo(80 * DAY_MS),
      updatedAt: isoAgo(5 * DAY_MS),
    }),
    // 窗内新建 + 窗内证伪
    assumptionRow('a3', 'p1', {
      status: 'invalidated',
      createdAt: isoAgo(12 * DAY_MS),
      updatedAt: isoAgo(4 * DAY_MS),
    }),
    // 回收站项目的子行不计
    assumptionRow('a4', 'p3', { createdAt: isoAgo(1 * DAY_MS), updatedAt: isoAgo(1 * DAY_MS) }),
    // p2 只有窗外旧数据 → idle
    assumptionRow('a5', 'p2', { createdAt: isoAgo(100 * DAY_MS), updatedAt: isoAgo(100 * DAY_MS) }),
  ])
  await db.experiments.bulkPut([
    experimentRow('e1', 'p1', {
      createdAt: isoAgo(9 * DAY_MS),
      updatedAt: isoAgo(2 * DAY_MS),
      status: 'completed',
      outcome: 'supported',
    }),
    experimentRow('e2', 'p1', {
      status: 'completed',
      outcome: 'refuted',
      updatedAt: isoAgo(3 * DAY_MS),
    }),
    experimentRow('e3', 'p1', {
      status: 'completed',
      outcome: 'inconclusive',
      updatedAt: isoAgo(400 * DAY_MS),
    }),
  ])
  await db.decisions.put(
    decisionRow('d1', 'p1', {
      createdAt: isoAgo(8 * DAY_MS),
      status: 'superseded',
      supersededAt: isoAgo(2 * DAY_MS),
    }),
  )
  await db.reports.put(reportRow('r1', 'p1', { createdAt: isoAgo(6 * DAY_MS), updatedAt: isoAgo(6 * DAY_MS) }))
  await db.ai_requests.bulkPut([
    {
      providerId: 'p',
      projectId: 'p1',
      model: 'm',
      kind: 'text' as const,
      promptId: 'chat',
      promptVersion: '1',
      inputTokens: 10,
      outputTokens: 5,
      estimatedUsd: 0.01,
      status: 'ok' as const,
      errorCode: null,
      durationMs: 100,
      createdAt: isoAgo(2 * DAY_MS),
    },
    {
      providerId: 'p',
      projectId: null,
      model: 'm',
      kind: 'json' as const,
      promptId: 'generate-report',
      promptVersion: '2',
      inputTokens: 20,
      outputTokens: 10,
      estimatedUsd: 0.02,
      status: 'ok' as const,
      errorCode: null,
      durationMs: 200,
      createdAt: isoAgo(20 * DAY_MS),
    },
    {
      providerId: 'p',
      projectId: null,
      model: 'm',
      kind: 'text' as const,
      promptId: 'chat',
      promptVersion: '1',
      inputTokens: 1,
      outputTokens: 1,
      estimatedUsd: 99,
      status: 'ok' as const,
      errorCode: null,
      durationMs: 10,
      createdAt: isoAgo(400 * DAY_MS),
    },
    // 回收站项目的用量行不计入复盘（L15）
    {
      providerId: 'p',
      projectId: 'p3',
      model: 'm',
      kind: 'text' as const,
      promptId: 'chat',
      promptVersion: '1',
      inputTokens: 10,
      outputTokens: 5,
      estimatedUsd: 5,
      status: 'ok' as const,
      errorCode: null,
      durationMs: 100,
      createdAt: isoAgo(1 * DAY_MS),
    },
    // 已不存在项目的悬空用量行同样不计（如覆盖式导入遗留）
    {
      providerId: 'p',
      projectId: 'ghost-project',
      model: 'm',
      kind: 'json' as const,
      promptId: 'generate-report',
      promptVersion: '2',
      inputTokens: 10,
      outputTokens: 5,
      estimatedUsd: 2,
      status: 'ok' as const,
      errorCode: null,
      durationMs: 100,
      createdAt: isoAgo(1 * DAY_MS),
    },
  ])
}

beforeEach(async () => {
  // Pin the component's `new Date()` to the fixture clock; only Date is faked so
  // userEvent / waitFor keep using real timers.
  vi.useFakeTimers({ now: NOW_MS, toFake: ['Date'] })
  await resetDb()
  downloads.length = 0
})

afterEach(() => {
  vi.useRealTimers()
  cleanup()
  vi.restoreAllMocks()
})

describe('loadPortfolioReview · 跨项目装载（fake-indexeddb）', () => {
  it('30 天窗口：两个项目的活动、idle、回收站排除与 AI 用量', async () => {
    await seedWindowScenario()
    const review = await loadPortfolioReview(30, NOW)
    expect(review.days).toBe(30)
    expect(review.since).toBe(new Date(NOW_MS - 30 * DAY_MS).toISOString())
    expect(review.generatedAt).toBe(NOW.toISOString())
    expect(review.projects).toHaveLength(1)
    const p1 = review.projects[0]
    expect(p1.projectId).toBe('p1')
    expect(p1.projectName).toBe('上线项目')
    expect(p1.assumptionsCreated).toBe(2)
    expect(p1.assumptionsValidated).toBe(1)
    expect(p1.assumptionsInvalidated).toBe(1)
    expect(p1.experimentsCreated).toBe(1)
    expect(p1.experimentsCompleted).toBe(2)
    expect(p1.experimentOutcomes).toEqual({ supported: 1, refuted: 1, inconclusive: 0, unclassified: 0 })
    expect(p1.decisionsCreated).toBe(1)
    expect(p1.decisionsSuperseded).toBe(1)
    expect(p1.reportsCreated).toBe(1)
    expect(p1.totalActivity).toBe(10)
    // p2 窗内无活动（窗外旧假设不计）；p3 在回收站，不计入 idle
    expect(review.idleProjectCount).toBe(1)
    expect(review.totals.totalActivity).toBe(10)
    // 用量：2 条窗内（0.01 + 0.02）；窗外 99、回收站项目 5、悬空项目 2 都不计
    expect(review.usage).toEqual({ requestCount: 2, estimatedUsd: 0.03 })
  })

  it('切换窗口：7 天内只剩 7 天内的事件，其余计入 idle', async () => {
    await seedWindowScenario()
    const review = await loadPortfolioReview(7, NOW)
    expect(review.projects.map((p) => p.projectId)).toEqual(['p1'])
    const p1 = review.projects[0]
    // 7 天内新建：无（a1 10 天前、a3 12 天前）→ 只有验证/证伪各 1
    expect(p1.assumptionsCreated).toBe(0)
    expect(p1.assumptionsValidated).toBe(1)
    expect(p1.assumptionsInvalidated).toBe(1)
    expect(p1.experimentsCreated).toBe(0)
    expect(p1.experimentsCompleted).toBe(2)
    expect(p1.decisionsCreated).toBe(0)
    expect(p1.decisionsSuperseded).toBe(1)
    // 报告 6 天前新建 → 仍在 7 天窗内
    expect(p1.reportsCreated).toBe(1)
    expect(p1.totalActivity).toBe(6)
    expect(review.usage).toEqual({ requestCount: 1, estimatedUsd: 0.01 })
    expect(review.idleProjectCount).toBe(1)
  })

  it('空库：没有任何活动，项目与用量都为 0', async () => {
    const review = await loadPortfolioReview(30, NOW)
    expect(review.projects).toEqual([])
    expect(review.idleProjectCount).toBe(0)
    expect(review.totals.totalActivity).toBe(0)
    expect(review.usage).toEqual({ requestCount: 0, estimatedUsd: 0 })
  })
})

describe('PortfolioReviewDialog · 预览、切窗与导出', () => {
  it('默认 30 天：展示总计与项目行，切到 7 天后重新加载', async () => {
    const user = userEvent.setup()
    await seedWindowScenario()
    render(<PortfolioReviewDialog open onClose={() => undefined} />)

    await waitFor(() => expect(screen.getByText('上线项目')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: '近 30 天' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '近 7 天' })).toHaveAttribute('aria-pressed', 'false')
    // 安静项目（窗内无活动）不逐条列出，只出现在 idle 提示里
    expect(screen.queryByText('安静项目')).not.toBeInTheDocument()
    expect(screen.getByText('另有 1 个项目在该时间窗内没有记录活动。')).toBeInTheDocument()
    expect(screen.getByText('AI 估算花费（USD）')).toBeInTheDocument()
    expect(screen.getByText('$0.0300')).toBeInTheDocument()
    expect(screen.getByText('活动合计 10')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '近 7 天' }))
    await waitFor(() => expect(screen.getByText('活动合计 6')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: '近 7 天' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('$0.0100')).toBeInTheDocument()
  })

  it('无活动：给出空态文案，导出按钮禁用', async () => {
    render(<PortfolioReviewDialog open onClose={() => undefined} />)
    await waitFor(() => expect(screen.getByText('该时间窗内没有任何发现活动。')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: '导出 Markdown' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '导出 HTML' })).toBeDisabled()
    expect(screen.getByText('该时间窗没有活动，暂无可导出的内容。')).toBeInTheDocument()
  })

  it('导出 Markdown / HTML：文件名、内容与自包含 CSP', async () => {
    const user = userEvent.setup()
    await seedWindowScenario()
    render(<PortfolioReviewDialog open onClose={() => undefined} />)
    await waitFor(() => expect(screen.getByText('上线项目')).toBeInTheDocument())

    const stamp = new Date().toISOString().slice(0, 10).replaceAll('-', '')
    await user.click(screen.getByRole('button', { name: '导出 Markdown' }))
    await waitFor(() => expect(downloads).toHaveLength(1))
    expect(downloads[0].filename).toBe(`portfolio-review-30d-${stamp}.md`)
    expect(downloads[0].mime).toContain('text/markdown')
    expect(downloads[0].content).toContain('# 跨项目阶段复盘（近 30 天）')
    expect(downloads[0].content).toContain('按创建/更新时间近似，无遥测')
    expect(downloads[0].content).toContain('| 上线项目 | 10 |')

    await user.click(screen.getByRole('button', { name: '导出 HTML' }))
    await waitFor(() => expect(downloads).toHaveLength(2))
    expect(downloads[1].filename).toBe(`portfolio-review-30d-${stamp}.html`)
    expect(downloads[1].mime).toContain('text/html')
    expect(downloads[1].content).toContain("default-src 'none'")
    expect(downloads[1].content).not.toMatch(/<script/i)
    expect(downloads[1].content).toContain('data:image/png;base64,AAAA')
    expect(downloads[1].content).toContain('上线项目')
  })
})
