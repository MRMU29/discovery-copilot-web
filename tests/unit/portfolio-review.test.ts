import { describe, expect, it } from 'vitest'
import {
  assumptionSchema,
  decisionSchema,
  experimentSchema,
  projectSchema,
  reportSchema,
  type AiRequest,
} from '@/schemas/entities'
import {
  buildPortfolioReview,
  portfolioReviewFileName,
  portfolioReviewHasContent,
  portfolioReviewWindowStart,
  renderPortfolioReviewHtml,
  renderPortfolioReviewMarkdown,
  type PortfolioReview,
} from '@/lib/portfolio-review'

const NOW = new Date('2027-01-01T00:00:00.000Z')
const DAY = 24 * 60 * 60 * 1000
/** 30 天窗口起点：2026-12-02T00:00:00.000Z */
const SINCE_30 = '2026-12-02T00:00:00.000Z'
const IN = '2026-12-20T00:00:00.000Z'
const OUTSIDE = '2026-12-01T23:59:59.999Z'

function project(id: string, name: string, extra: Record<string, unknown> = {}) {
  return projectSchema.parse({ id, name, createdAt: '2026-06-01T00:00:00.000Z', updatedAt: '2026-06-01T00:00:00.000Z', ...extra })
}

function assumption(id: string, projectId: string, extra: Record<string, unknown> = {}) {
  return assumptionSchema.parse({
    id,
    projectId,
    type: 'value',
    statement: '假设',
    impact: 3,
    risk: 3,
    status: 'open',
    createdAt: OUTSIDE,
    updatedAt: OUTSIDE,
    ...extra,
  })
}

function experiment(id: string, projectId: string, extra: Record<string, unknown> = {}) {
  return experimentSchema.parse({
    id,
    projectId,
    hypothesis: '假设',
    method: '访谈',
    status: 'running',
    outcome: null,
    createdAt: OUTSIDE,
    updatedAt: OUTSIDE,
    ...extra,
  })
}

function decision(id: string, projectId: string, extra: Record<string, unknown> = {}) {
  return decisionSchema.parse({
    id,
    projectId,
    statement: '决策',
    decidedAt: OUTSIDE,
    status: 'active',
    createdAt: OUTSIDE,
    updatedAt: OUTSIDE,
    ...extra,
  })
}

function report(id: string, projectId: string, extra: Record<string, unknown> = {}) {
  return reportSchema.parse({
    id,
    projectId,
    title: '报告',
    content: '',
    createdAt: OUTSIDE,
    updatedAt: OUTSIDE,
    ...extra,
  })
}

function usage(createdAt: string, estimatedUsd: number | null): AiRequest {
  return {
    providerId: 'p',
    projectId: null,
    model: 'm',
    kind: 'text',
    promptId: 'chat',
    promptVersion: '1',
    inputTokens: 10,
    outputTokens: 5,
    estimatedUsd,
    status: 'ok',
    errorCode: null,
    durationMs: 100,
    createdAt,
  }
}

function baseReview(overrides: Partial<Parameters<typeof buildPortfolioReview>[0]> = {}): PortfolioReview {
  return buildPortfolioReview({
    projects: [],
    assumptions: [],
    experiments: [],
    decisions: [],
    reports: [],
    days: 30,
    now: NOW,
    ...overrides,
  })
}

describe('buildPortfolioReview · 时间窗与边界', () => {
  it('since = now - days，ISO 字符串；边界 >= 计入、早 1ms 不计', () => {
    expect(portfolioReviewWindowStart(30, NOW)).toBe(SINCE_30)
    expect(portfolioReviewWindowStart(7, NOW)).toBe(new Date(NOW.getTime() - 7 * DAY).toISOString())
    expect(portfolioReviewWindowStart(90, NOW)).toBe(new Date(NOW.getTime() - 90 * DAY).toISOString())

    const review = baseReview({
      projects: [project('p1', '边界项目')],
      assumptions: [
        assumption('a-edge', 'p1', { createdAt: SINCE_30 }),
        assumption('a-before', 'p1', { createdAt: OUTSIDE }),
        assumption('a-now', 'p1', { createdAt: NOW.toISOString() }),
      ],
    })
    expect(review.since).toBe(SINCE_30)
    expect(review.generatedAt).toBe(NOW.toISOString())
    expect(review.totals.assumptionsCreated).toBe(2)
    expect(review.projects[0].totalActivity).toBe(2)
  })

  it('同一个数据集在 7 / 30 / 90 天窗口下结果不同', () => {
    const projects = [project('p1', '项目一'), project('p2', '项目二')]
    const assumptions = [
      assumption('a1', 'p1', { createdAt: new Date(NOW.getTime() - 5 * DAY).toISOString() }),
      assumption('a2', 'p1', { createdAt: new Date(NOW.getTime() - 20 * DAY).toISOString() }),
      assumption('a3', 'p2', { createdAt: new Date(NOW.getTime() - 60 * DAY).toISOString() }),
    ]
    const r7 = baseReview({ projects, assumptions, days: 7 })
    const r30 = baseReview({ projects, assumptions, days: 30 })
    const r90 = baseReview({ projects, assumptions, days: 90 })
    expect(r7.totals.assumptionsCreated).toBe(1)
    expect(r30.totals.assumptionsCreated).toBe(2)
    expect(r90.totals.assumptionsCreated).toBe(3)
    expect(r7.idleProjectCount).toBe(1)
    expect(r90.idleProjectCount).toBe(0)
  })
})

describe('buildPortfolioReview · 带时区偏移/无毫秒的时间戳（L17）', () => {
  it('按 Date.parse 毫秒比较：+08:00 偏移落在窗外的不被算进窗内，边界含起点', () => {
    const review = baseReview({
      projects: [project('p1', '偏移项目')],
      assumptions: [
        // 2026-12-02T07:00:00+08:00 = 2026-12-01T23:00:00Z → 窗外（字典序会误判窗内）
        assumption('a-offset-before', 'p1', { createdAt: '2026-12-02T07:00:00+08:00' }),
        // 2026-12-02T08:00:00+08:00 = 2026-12-02T00:00:00Z → 恰好窗起点，计入
        assumption('a-offset-edge', 'p1', { createdAt: '2026-12-02T08:00:00+08:00' }),
        // 无毫秒的 UTC 串同样可解析
        assumption('a-no-ms', 'p1', { createdAt: '2026-12-20T00:00:00Z' }),
        // validated 的 updatedAt 也用同一比较
        assumption('a-validated-edge', 'p1', {
          status: 'validated',
          createdAt: OUTSIDE,
          updatedAt: '2026-12-02T08:00:00+08:00',
        }),
        assumption('a-validated-out', 'p1', {
          status: 'validated',
          createdAt: OUTSIDE,
          updatedAt: '2026-12-02T07:59:59+08:00',
        }),
      ],
    })
    const row = review.projects[0]
    expect(row.assumptionsCreated).toBe(2)
    expect(row.assumptionsValidated).toBe(1)
  })
})

describe('buildPortfolioReview · 各事件计数', () => {
  it('假设：新建 / 已验证 / 已证伪，验证状态要求 updatedAt 在窗内', () => {
    const review = baseReview({
      projects: [project('p1', '项目一')],
      assumptions: [
        assumption('a1', 'p1', { createdAt: IN, status: 'validated', updatedAt: IN }),
        assumption('a2', 'p1', { createdAt: IN, status: 'invalidated', updatedAt: IN }),
        assumption('a3', 'p1', { createdAt: OUTSIDE, status: 'validated', updatedAt: OUTSIDE }),
        assumption('a4', 'p1', { createdAt: OUTSIDE, status: 'archived', updatedAt: IN }),
        assumption('a5', 'p1', { createdAt: OUTSIDE, status: 'testing', updatedAt: IN }),
      ],
    })
    const row = review.projects[0]
    expect(row.assumptionsCreated).toBe(2)
    expect(row.assumptionsValidated).toBe(1)
    expect(row.assumptionsInvalidated).toBe(1)
    // a1 新建 + 验证 = 2 次活动；a2 新建 + 证伪 = 2 次活动
    expect(row.totalActivity).toBe(4)
  })

  it('实验：新建按 createdAt，完成按 completed + updatedAt，并按 outcome 分布', () => {
    const review = baseReview({
      projects: [project('p1', '项目一')],
      experiments: [
        experiment('e1', 'p1', { createdAt: IN, status: 'completed', outcome: 'supported', updatedAt: IN }),
        experiment('e2', 'p1', { status: 'completed', outcome: 'refuted', updatedAt: IN }),
        experiment('e3', 'p1', { status: 'completed', outcome: 'inconclusive', updatedAt: IN }),
        experiment('e4', 'p1', { status: 'completed', outcome: null, updatedAt: IN }),
        experiment('e5', 'p1', { status: 'completed', outcome: 'supported', updatedAt: OUTSIDE }),
        experiment('e6', 'p1', { status: 'dropped', outcome: 'supported', updatedAt: IN }),
        experiment('e7', 'p1', { createdAt: IN, status: 'running', updatedAt: IN }),
      ],
    })
    const row = review.projects[0]
    expect(row.experimentsCreated).toBe(2)
    expect(row.experimentsCompleted).toBe(4)
    expect(row.experimentOutcomes).toEqual({ supported: 1, refuted: 1, inconclusive: 1, unclassified: 1 })
    expect(row.totalActivity).toBe(6)
  })

  it('决策：新增按 createdAt，被推翻按 superseded + supersededAt', () => {
    const review = baseReview({
      projects: [project('p1', '项目一')],
      decisions: [
        decision('d1', 'p1', { createdAt: IN, status: 'superseded', supersededAt: IN }),
        decision('d2', 'p1', { createdAt: OUTSIDE, status: 'superseded', supersededAt: null }),
        decision('d3', 'p1', { createdAt: OUTSIDE, status: 'superseded', supersededAt: OUTSIDE }),
        decision('d4', 'p1', { createdAt: OUTSIDE, status: 'active' }),
      ],
    })
    const row = review.projects[0]
    expect(row.decisionsCreated).toBe(1)
    expect(row.decisionsSuperseded).toBe(1)
    expect(row.totalActivity).toBe(2)
  })

  it('报告按 createdAt 计入', () => {
    const review = baseReview({
      projects: [project('p1', '项目一')],
      reports: [report('r1', 'p1', { createdAt: IN, updatedAt: OUTSIDE }), report('r2', 'p1', { createdAt: OUTSIDE })],
    })
    expect(review.projects[0].reportsCreated).toBe(1)
    expect(review.totals.reportsCreated).toBe(1)
  })

  it('回收站项目与其子行一律不计；它们既不进列表也不算 idle', () => {
    const review = baseReview({
      projects: [project('p1', '活跃项目'), project('p2', '回收站项目', { deletedAt: IN })],
      assumptions: [assumption('a1', 'p2', { createdAt: IN })],
      reports: [report('r1', 'p2', { createdAt: IN })],
    })
    expect(review.projects).toEqual([])
    expect(review.idleProjectCount).toBe(1)
    expect(review.totals.totalActivity).toBe(0)
  })
})

describe('buildPortfolioReview · 排序、idle 与 totals', () => {
  it('只列有活动的项目；活动总数降序，再按名称；无活动只进 idleProjectCount', () => {
    const review = baseReview({
      projects: [
        project('p-loud', '响亮项目'),
        project('p-b', 'Beta'),
        project('p-a', 'Alpha'),
        project('p-idle', '安静项目'),
        project('p-idle2', '更安静'),
      ],
      reports: [
        report('r1', 'p-loud', { createdAt: IN }),
        report('r2', 'p-loud', { createdAt: IN }),
        report('r3', 'p-b', { createdAt: IN }),
        report('r4', 'p-a', { createdAt: IN }),
      ],
    })
    expect(review.projects.map((p) => p.projectId)).toEqual(['p-loud', 'p-a', 'p-b'])
    expect(review.idleProjectCount).toBe(2)
    expect(review.totals.totalActivity).toBe(4)
    expect(review.idleProjectCount + review.projects.length).toBe(5)
  })

  it('totals 等于各活动项目之和', () => {
    const review = baseReview({
      projects: [project('p1', '一'), project('p2', '二'), project('p3', '三')],
      assumptions: [
        assumption('a1', 'p1', { createdAt: IN, status: 'validated', updatedAt: IN }),
        assumption('a2', 'p2', { createdAt: OUTSIDE, status: 'invalidated', updatedAt: IN }),
      ],
      experiments: [
        experiment('e1', 'p1', { createdAt: IN, status: 'completed', outcome: 'refuted', updatedAt: IN }),
        experiment('e2', 'p2', { status: 'completed', outcome: 'supported', updatedAt: IN }),
      ],
      decisions: [decision('d1', 'p2', { createdAt: IN, status: 'superseded', supersededAt: IN })],
      reports: [report('r1', 'p1', { createdAt: IN })],
    })
    expect(review.totals).toEqual({
      assumptionsCreated: 1,
      assumptionsValidated: 1,
      assumptionsInvalidated: 1,
      experimentsCreated: 1,
      experimentsCompleted: 2,
      experimentOutcomes: { supported: 1, refuted: 1, inconclusive: 0, unclassified: 0 },
      decisionsCreated: 1,
      decisionsSuperseded: 1,
      reportsCreated: 1,
      totalActivity: 9,
    })
    const sum = review.projects.reduce((acc, p) => acc + p.totalActivity, 0)
    expect(sum).toBe(review.totals.totalActivity)
  })
})

describe('buildPortfolioReview · AI 用量', () => {
  it('未提供 usage 时结果不含 usage 字段', () => {
    const review = baseReview({ projects: [project('p1', '一')] })
    expect('usage' in review).toBe(false)
    expect(review.usage).toBeUndefined()
  })

  it('提供 usage 时按窗内行数 + estimatedUsd 合计（null 记 0，窗外忽略）', () => {
    const review = baseReview({
      projects: [project('p1', '一')],
      usage: [
        usage(SINCE_30, 0.0123),
        usage(IN, 0.1),
        usage(IN, null),
        usage(OUTSIDE, 99),
      ],
    })
    expect(review.usage).toEqual({ requestCount: 3, estimatedUsd: 0.1123 })
  })

  it('usage 全为窗外行时仍存在但为 0', () => {
    const review = baseReview({ projects: [project('p1', '一')], usage: [usage(OUTSIDE, 1)] })
    expect(review.usage).toEqual({ requestCount: 0, estimatedUsd: 0 })
    expect(portfolioReviewHasContent(review)).toBe(false)
  })
})

describe('导出判定与文件名', () => {
  it('portfolioReviewHasContent：有项目活动或窗内有 AI 调用', () => {
    expect(portfolioReviewHasContent(baseReview({ projects: [project('p1', '一')] }))).toBe(false)
    expect(portfolioReviewHasContent(baseReview({ projects: [project('p1', '一')], reports: [report('r1', 'p1', { createdAt: IN })] }))).toBe(true)
    expect(portfolioReviewHasContent(baseReview({ projects: [], usage: [usage(IN, 0.1)] }))).toBe(true)
  })

  it('portfolioReviewFileName 形如 portfolio-review-30d-20270101.md / .html', () => {
    expect(portfolioReviewFileName(30, 'md', NOW)).toBe('portfolio-review-30d-20270101.md')
    expect(portfolioReviewFileName(7, 'html', NOW)).toBe('portfolio-review-7d-20270101.html')
    expect(portfolioReviewFileName(90, 'md', new Date('2027-03-05T23:59:59.000Z'))).toBe('portfolio-review-90d-20270305.md')
  })
})

describe('renderPortfolioReviewMarkdown', () => {
  it('包含标题、口径脚注、总计与项目表；项目名中的竖线与换行不破坏表格', () => {
    const review = baseReview({
      projects: [project('p1', 'A|B\nC 项目'), project('p-idle', '闲置')],
      assumptions: [assumption('a1', 'p1', { createdAt: IN, status: 'validated', updatedAt: IN })],
      experiments: [experiment('e1', 'p1', { createdAt: IN, status: 'completed', outcome: 'refuted', updatedAt: IN })],
      decisions: [decision('d1', 'p1', { createdAt: IN, status: 'superseded', supersededAt: IN })],
      reports: [report('r1', 'p1', { createdAt: IN })],
      usage: [usage(IN, 0.25)],
    })
    const md = renderPortfolioReviewMarkdown(review)
    expect(md).toContain('# 跨项目阶段复盘（近 30 天）')
    expect(md).toContain('按创建/更新时间近似，无遥测')
    expect(md).toContain('## 总计')
    expect(md).toContain('## 各项目活动')
    expect(md).toContain('| A\\|B C 项目 | 7 |')
    expect(md).toContain('新建 1 · 已验证 1 · 已证伪 0')
    expect(md).toContain('新建 1 · 完成 1 · 支持 0 · 反驳 1 · 无定论 0 · 未分类 0')
    expect(md).toContain('新增 1 · 被推翻 1')
    expect(md).toContain('$0.2500')
    expect(md).toContain('另有 1 个项目在该时间窗内没有记录活动，未逐条列出。')
    // 竖线已被转义：按未转义竖线切分恰好 6 列（首尾各一个空串）
    const row = md.split('\n').find((line) => line.startsWith('| A\\|B C 项目 |'))
    const cells = row?.split(/(?<!\\)\|/).map((cell) => cell.trim())
    expect(cells?.length).toBe(8)
    expect(cells?.[1]).toBe('A\\|B C 项目')
    expect(cells?.[2]).toBe('7')
  })

  it('空窗口给出空态文案而不是空表格', () => {
    const review = baseReview({ projects: [project('p-idle', '闲置')] })
    const md = renderPortfolioReviewMarkdown(review)
    expect(md).toContain('该时间窗内没有任何项目活动。')
    expect(md).not.toContain('| --- |')
    expect(md).toContain('另有 1 个项目')
  })
})

describe('renderPortfolioReviewHtml', () => {
  const hostile = '<img src=x onerror="alert(1)"> & <script>alert(2)</script>'

  it('自包含：charset、锁定 CSP、内联样式、无脚本、无外链', () => {
    const review = baseReview({
      projects: [project('p1', '项目 <b>一</b>')],
      reports: [report('r1', 'p1', { createdAt: IN })],
    })
    const html = renderPortfolioReviewHtml(review)
    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).toContain('<meta charset="utf-8" />')
    expect(html).toContain(
      `content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'"`,
    )
    expect(html).toContain('<style>')
    expect(html).not.toMatch(/<script/i)
    expect(html).not.toMatch(/<link\b/i)
    expect(html).not.toMatch(/https?:\/\//i)
    expect(html).toContain('项目 &lt;b&gt;一&lt;/b&gt;')
    expect(html).not.toContain('<b>一</b>')
  })

  it('所有用户输入都被转义（项目名与标题里的引号/标签）', () => {
    const review = baseReview({
      projects: [project('p1', hostile)],
      assumptions: [assumption('a1', 'p1', { createdAt: IN })],
    })
    const html = renderPortfolioReviewHtml(review)
    expect(html).not.toContain('<script>alert(2)</script>')
    expect(html).toContain('&lt;script&gt;alert(2)&lt;/script&gt;')
    expect(html).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;')
  })

  it('logo 仅接受 data:image/ 的 data URL，其余忽略', () => {
    const review = baseReview({ projects: [project('p1', '项目一')], reports: [report('r1', 'p1', { createdAt: IN })] })
    const withLogo = renderPortfolioReviewHtml(review, 'data:image/png;base64,AAAA')
    expect(withLogo).toContain('<img src="data:image/png;base64,AAAA" alt="Discovery Copilot" />')
    const plain = renderPortfolioReviewHtml(review, 'https://evil.example/x.png')
    expect(plain).not.toContain('<img')
    const injected = renderPortfolioReviewHtml(review, 'data:image/png," onerror="alert(1)')
    expect(injected).not.toContain('onerror="alert(1)"')
  })

  it('包含口径脚注与空态', () => {
    const empty = renderPortfolioReviewHtml(baseReview({ projects: [project('p1', '闲置项目')] }))
    expect(empty).toContain('按创建/更新时间近似，无遥测')
    expect(empty).toContain('该时间窗内没有任何项目活动。')
    expect(empty).toContain('另有 1 个项目')
  })
})
