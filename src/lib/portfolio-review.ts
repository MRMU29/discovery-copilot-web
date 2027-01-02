import type { AiRequest, Assumption, Decision, Experiment, Project, Report } from '@/schemas/entities'
import { translate } from './i18n'
import { formatWhen } from './report-export'
import { brandLogoHtml, escapeHtml, wrapExportDocument } from './export-document'

/**
 * 跨项目「阶段复盘」（v0.3.x portfolio review）：纯聚合 + 纯渲染，无 React / 无 DB。
 *
 * 口径（也写进导出文档脚注）：基于本地记录的创建 / 更新时间近似，无遥测。
 *  - 时间窗：`since = now - days × 24h`；按 `Date.parse` 毫秒比较，边界 `>=`（含起点），
 *    任一方不可解析时退回字典序比较。
 *  - 假设新建 = `createdAt` 在窗内；已验证 / 已证伪 = 对应 status 且 `updatedAt` 在窗内。
 *  - 实验新建 = `createdAt` 在窗内；实验完成 = `status === 'completed'` 且 `updatedAt` 在窗内，
 *    并按 `outcome` 分 supported / refuted / inconclusive / 未分类（outcome 为 null）。
 *  - 决策新增 = `createdAt` 在窗内；被推翻 = `status === 'superseded'` 且 `supersededAt` 在窗内。
 *  - 报告 = `createdAt` 在窗内。
 *  - AI 用量 / 花费 = 调用方传入的 `usage` 行数 + `estimatedUsd` 合计（仅当提供时）。
 *  - 回收站项目（`deletedAt != null`）与其子行一律不计；无活动的项目只进 `idleProjectCount`。
 */

export const PORTFOLIO_REVIEW_WINDOWS = [7, 30, 90] as const
export type PortfolioReviewDays = (typeof PORTFOLIO_REVIEW_WINDOWS)[number]
export const DEFAULT_PORTFOLIO_REVIEW_DAYS: PortfolioReviewDays = 30

const DAY_MS = 24 * 60 * 60 * 1000

function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6
}

function formatUsd(usd: number): string {
  return `$${usd.toFixed(4)}`
}

export interface ExperimentOutcomeBreakdown {
  supported: number
  refuted: number
  inconclusive: number
  unclassified: number
}

export interface ReviewCounts {
  assumptionsCreated: number
  assumptionsValidated: number
  assumptionsInvalidated: number
  experimentsCreated: number
  experimentsCompleted: number
  experimentOutcomes: ExperimentOutcomeBreakdown
  decisionsCreated: number
  decisionsSuperseded: number
  reportsCreated: number
  /** 以上事件计数之和（同一对象新建后又验证会各计一次）。 */
  totalActivity: number
}

export interface ProjectReview extends ReviewCounts {
  projectId: string
  projectName: string
}

export interface PortfolioReviewUsage {
  requestCount: number
  estimatedUsd: number
}

export interface PortfolioReview {
  days: number
  /** 窗口起点（ISO，含）。 */
  since: string
  /** 生成时刻（ISO）= 入参 now。 */
  generatedAt: string
  totals: ReviewCounts
  /** 仅含窗内有活动的项目：活动总数降序，再按名称。 */
  projects: ProjectReview[]
  /** 窗内无活动的（非回收站）项目数；不逐条列出空行。 */
  idleProjectCount: number
  /** 仅当调用方提供 usage 时存在。 */
  usage?: PortfolioReviewUsage
}

export interface PortfolioReviewInput {
  projects: Project[]
  assumptions: Assumption[]
  experiments: Experiment[]
  decisions: Decision[]
  reports: Report[]
  usage?: AiRequest[]
  days: number
  now: Date
}

/** 窗口起点 ISO：`now - days × 24h`。服务层按同一个起点去查用量行集。 */
export function portfolioReviewWindowStart(days: number, now: Date): string {
  return new Date(now.getTime() - days * DAY_MS).toISOString()
}

function inWindow(iso: string | null | undefined, since: string): boolean {
  if (typeof iso !== 'string') return false
  // 按毫秒比较：`2027-01-01T00:00:00+08:00` / 无毫秒的 ISO 串在字典序上会与
  // 24 位 UTC 的 `since` 错配；任一方不可解析时退回字符串比较（旧口径）。
  const at = Date.parse(iso)
  const start = Date.parse(since)
  if (Number.isNaN(at) || Number.isNaN(start)) return iso >= since
  return at >= start
}

function emptyCounts(): ReviewCounts {
  return {
    assumptionsCreated: 0,
    assumptionsValidated: 0,
    assumptionsInvalidated: 0,
    experimentsCreated: 0,
    experimentsCompleted: 0,
    experimentOutcomes: { supported: 0, refuted: 0, inconclusive: 0, unclassified: 0 },
    decisionsCreated: 0,
    decisionsSuperseded: 0,
    reportsCreated: 0,
    totalActivity: 0,
  }
}

/** totalActivity 的唯一算法：各事件计数之和。 */
function sumActivity(counts: Omit<ReviewCounts, 'totalActivity'>): number {
  return (
    counts.assumptionsCreated +
    counts.assumptionsValidated +
    counts.assumptionsInvalidated +
    counts.experimentsCreated +
    counts.experimentsCompleted +
    counts.decisionsCreated +
    counts.decisionsSuperseded +
    counts.reportsCreated
  )
}

export function buildPortfolioReview(input: PortfolioReviewInput): PortfolioReview {
  const { days, now } = input
  const since = portfolioReviewWindowStart(days, now)
  const generatedAt = now.toISOString()

  const liveProjects = input.projects.filter((project) => project.deletedAt == null)
  const rows = new Map<string, ProjectReview>()
  for (const project of liveProjects) {
    rows.set(project.id, { projectId: project.id, projectName: project.name, ...emptyCounts() })
  }

  for (const assumption of input.assumptions) {
    const row = rows.get(assumption.projectId)
    if (!row) continue
    if (inWindow(assumption.createdAt, since)) row.assumptionsCreated += 1
    if (assumption.status === 'validated' && inWindow(assumption.updatedAt, since)) row.assumptionsValidated += 1
    if (assumption.status === 'invalidated' && inWindow(assumption.updatedAt, since)) row.assumptionsInvalidated += 1
  }

  for (const experiment of input.experiments) {
    const row = rows.get(experiment.projectId)
    if (!row) continue
    if (inWindow(experiment.createdAt, since)) row.experimentsCreated += 1
    if (experiment.status === 'completed' && inWindow(experiment.updatedAt, since)) {
      row.experimentsCompleted += 1
      const outcome: keyof ExperimentOutcomeBreakdown = experiment.outcome ?? 'unclassified'
      row.experimentOutcomes[outcome] += 1
    }
  }

  for (const decision of input.decisions) {
    const row = rows.get(decision.projectId)
    if (!row) continue
    if (inWindow(decision.createdAt, since)) row.decisionsCreated += 1
    if (decision.status === 'superseded' && inWindow(decision.supersededAt, since)) row.decisionsSuperseded += 1
  }

  for (const report of input.reports) {
    const row = rows.get(report.projectId)
    if (!row) continue
    if (inWindow(report.createdAt, since)) row.reportsCreated += 1
  }

  const active: ProjectReview[] = []
  const totals = emptyCounts()
  for (const row of rows.values()) {
    row.totalActivity = sumActivity(row)
    if (row.totalActivity === 0) continue
    active.push(row)
    totals.assumptionsCreated += row.assumptionsCreated
    totals.assumptionsValidated += row.assumptionsValidated
    totals.assumptionsInvalidated += row.assumptionsInvalidated
    totals.experimentsCreated += row.experimentsCreated
    totals.experimentsCompleted += row.experimentsCompleted
    totals.experimentOutcomes.supported += row.experimentOutcomes.supported
    totals.experimentOutcomes.refuted += row.experimentOutcomes.refuted
    totals.experimentOutcomes.inconclusive += row.experimentOutcomes.inconclusive
    totals.experimentOutcomes.unclassified += row.experimentOutcomes.unclassified
    totals.decisionsCreated += row.decisionsCreated
    totals.decisionsSuperseded += row.decisionsSuperseded
    totals.reportsCreated += row.reportsCreated
  }
  totals.totalActivity = sumActivity(totals)
  active.sort(
    (a, b) =>
      b.totalActivity - a.totalActivity ||
      a.projectName.localeCompare(b.projectName) ||
      a.projectId.localeCompare(b.projectId),
  )

  let usage: PortfolioReviewUsage | undefined
  if (input.usage) {
    let requestCount = 0
    let estimatedUsd = 0
    for (const request of input.usage) {
      if (!inWindow(request.createdAt, since)) continue
      requestCount += 1
      estimatedUsd += request.estimatedUsd ?? 0
    }
    usage = { requestCount, estimatedUsd: round6(estimatedUsd) }
  }

  const review: PortfolioReview = {
    days,
    since,
    generatedAt,
    totals,
    projects: active,
    idleProjectCount: liveProjects.length - active.length,
  }
  if (usage) review.usage = usage
  return review
}

/** 导出是否有内容：有项目活动，或窗内有 AI 调用。UI 用它决定导出按钮可用性。 */
export function portfolioReviewHasContent(review: PortfolioReview): boolean {
  return review.projects.length > 0 || (review.usage?.requestCount ?? 0) > 0
}

// ---------------------------------------------------------------------------
// 展示文案（UI 预览与导出共用同一组 i18n 键，避免两处口径漂移）
// ---------------------------------------------------------------------------

export function formatAssumptionActivity(counts: ReviewCounts): string {
  return translate('portfolioReview.assumptionLine', {
    created: counts.assumptionsCreated,
    validated: counts.assumptionsValidated,
    invalidated: counts.assumptionsInvalidated,
  })
}

export function formatExperimentActivity(counts: ReviewCounts): string {
  return translate('portfolioReview.experimentLine', {
    created: counts.experimentsCreated,
    completed: counts.experimentsCompleted,
    supported: counts.experimentOutcomes.supported,
    refuted: counts.experimentOutcomes.refuted,
    inconclusive: counts.experimentOutcomes.inconclusive,
    unclassified: counts.experimentOutcomes.unclassified,
  })
}

export function formatDecisionActivity(counts: ReviewCounts): string {
  return translate('portfolioReview.decisionLine', {
    created: counts.decisionsCreated,
    superseded: counts.decisionsSuperseded,
  })
}

export function formatReportActivity(counts: ReviewCounts): string {
  return translate('portfolioReview.reportLine', { created: counts.reportsCreated })
}

/** `portfolio-review-30d-20270101.md`：日期取 now 的 UTC 日（导出文档用 generatedAt，结果一致）。 */
export function portfolioReviewFileName(days: number, ext: 'md' | 'html', now: Date = new Date()): string {
  const stamp = now.toISOString().slice(0, 10).replaceAll('-', '')
  return `portfolio-review-${days}d-${stamp}.${ext}`
}

function docTitle(review: PortfolioReview): string {
  return translate('portfolioReview.docTitle', { days: review.days })
}

function docWindow(review: PortfolioReview): string {
  return translate('portfolioReview.docWindow', {
    since: formatWhen(review.since),
    until: formatWhen(review.generatedAt),
  })
}

function docGeneratedAt(review: PortfolioReview): string {
  return translate('portfolioReview.docGeneratedAt', { when: formatWhen(review.generatedAt) })
}

function docFootnote(review: PortfolioReview): string {
  return translate('portfolioReview.docFootnote', { since: review.since })
}

/** Markdown 表格单元：压平换行并转义竖线，项目名不破坏表结构。 */
function mdCell(text: string): string {
  return text.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim()
}

/**
 * 纯文本 Markdown 导出：汇总清单 + 各项目活动表。项目名只进表格单元（mdCell），
 * 其余是应用翻译文案与数字。
 */
export function renderPortfolioReviewMarkdown(review: PortfolioReview): string {
  const lines: string[] = []
  lines.push(`# ${docTitle(review)}`)
  lines.push('')
  lines.push(`> ${docWindow(review)}`)
  lines.push(`> ${docGeneratedAt(review)}`)
  lines.push(`> ${docFootnote(review)}`)
  lines.push('')
  lines.push(`## ${translate('portfolioReview.summaryHeading')}`)
  lines.push('')
  lines.push(`- **${translate('portfolioReview.activeProjects')}**: ${review.projects.length}`)
  lines.push(`- **${translate('portfolioReview.idleProjects')}**: ${review.idleProjectCount}`)
  lines.push(`- **${translate('portfolioReview.assumptionLabel')}**: ${formatAssumptionActivity(review.totals)}`)
  lines.push(`- **${translate('portfolioReview.experimentLabel')}**: ${formatExperimentActivity(review.totals)}`)
  lines.push(`- **${translate('portfolioReview.decisionLabel')}**: ${formatDecisionActivity(review.totals)}`)
  lines.push(`- **${translate('portfolioReview.reportLabel')}**: ${formatReportActivity(review.totals)}`)
  if (review.usage) {
    lines.push(`- **${translate('portfolioReview.usageRequests')}**: ${review.usage.requestCount}`)
    lines.push(`- **${translate('portfolioReview.usageUsd')}**: ${formatUsd(review.usage.estimatedUsd)}`)
  }
  lines.push('')
  lines.push(`## ${translate('portfolioReview.projectsHeading')}`)
  lines.push('')
  if (review.projects.length === 0) {
    lines.push(translate('portfolioReview.docNoActivity'))
  } else {
    const headers = [
      translate('portfolioReview.colProject'),
      translate('portfolioReview.activityTotal'),
      translate('portfolioReview.assumptionLabel'),
      translate('portfolioReview.experimentLabel'),
      translate('portfolioReview.decisionLabel'),
      translate('portfolioReview.reportLabel'),
    ]
    lines.push(`| ${headers.join(' | ')} |`)
    lines.push('| --- | ---: | --- | --- | --- | --- |')
    for (const project of review.projects) {
      lines.push(
        `| ${[
          mdCell(project.projectName),
          String(project.totalActivity),
          mdCell(formatAssumptionActivity(project)),
          mdCell(formatExperimentActivity(project)),
          mdCell(formatDecisionActivity(project)),
          mdCell(formatReportActivity(project)),
        ].join(' | ')} |`,
      )
    }
  }
  if (review.idleProjectCount > 0) {
    lines.push('')
    lines.push(translate('portfolioReview.docIdleNote', { count: review.idleProjectCount }))
  }
  lines.push('')
  return lines.join('\n')
}

/**
 * 导出页面追加的少量版式规则：只做布局与对齐，颜色全部沿用 DOCUMENT_CSS
 * （该文件是独立导出样式表白名单）；本模块因此不出现任何实色值。
 */
const PORTFOLIO_REVIEW_CSS = `
.pr-scroll { overflow-x: auto; }
.doc-body table.pr-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.doc-body .pr-table th, .doc-body .pr-table td { vertical-align: top; }
.doc-body .pr-table .pr-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.doc-body .pr-kv th { width: 34%; text-align: left; font-weight: 600; vertical-align: top; }
.doc-body .pr-kv .pr-num { font-variant-numeric: tabular-nums; }
`

function htmlRow(label: string, value: string): string {
  return `<tr><th scope="row">${escapeHtml(label)}</th><td class="pr-num">${escapeHtml(value)}</td></tr>`
}

/**
 * 自包含 HTML 导出：与项目包 / 报告导出同一 CSP（`default-src 'none'`、无脚本）、
 * 同一 DOCUMENT_CSS；用户输入（项目名）一律 escapeHtml。logo 为可选 data URL。
 */
export function renderPortfolioReviewHtml(review: PortfolioReview, logoDataUrl?: string | null): string {
  const title = docTitle(review)

  const summaryRows = [
    htmlRow(translate('portfolioReview.activeProjects'), String(review.projects.length)),
    htmlRow(translate('portfolioReview.idleProjects'), String(review.idleProjectCount)),
    htmlRow(translate('portfolioReview.assumptionLabel'), formatAssumptionActivity(review.totals)),
    htmlRow(translate('portfolioReview.experimentLabel'), formatExperimentActivity(review.totals)),
    htmlRow(translate('portfolioReview.decisionLabel'), formatDecisionActivity(review.totals)),
    htmlRow(translate('portfolioReview.reportLabel'), formatReportActivity(review.totals)),
  ]
  if (review.usage) {
    summaryRows.push(htmlRow(translate('portfolioReview.usageRequests'), String(review.usage.requestCount)))
    summaryRows.push(htmlRow(translate('portfolioReview.usageUsd'), formatUsd(review.usage.estimatedUsd)))
  }

  let projectsBlock: string
  if (review.projects.length === 0) {
    projectsBlock = `<p>${escapeHtml(translate('portfolioReview.docNoActivity'))}</p>`
  } else {
    const headers = [
      `<th scope="col">${escapeHtml(translate('portfolioReview.colProject'))}</th>`,
      `<th scope="col" class="pr-num">${escapeHtml(translate('portfolioReview.activityTotal'))}</th>`,
      `<th scope="col">${escapeHtml(translate('portfolioReview.assumptionLabel'))}</th>`,
      `<th scope="col">${escapeHtml(translate('portfolioReview.experimentLabel'))}</th>`,
      `<th scope="col">${escapeHtml(translate('portfolioReview.decisionLabel'))}</th>`,
      `<th scope="col">${escapeHtml(translate('portfolioReview.reportLabel'))}</th>`,
    ].join('')
    const rows = review.projects
      .map(
        (project) =>
          `<tr><td>${escapeHtml(project.projectName)}</td><td class="pr-num">${project.totalActivity}</td><td>${escapeHtml(
            formatAssumptionActivity(project),
          )}</td><td>${escapeHtml(formatExperimentActivity(project))}</td><td>${escapeHtml(
            formatDecisionActivity(project),
          )}</td><td>${escapeHtml(formatReportActivity(project))}</td></tr>`,
      )
      .join('\n')
    projectsBlock = `<div class="pr-scroll"><table class="pr-table"><thead><tr>${headers}</tr></thead><tbody>
${rows}
</tbody></table></div>`
  }

  const idleNote =
    review.idleProjectCount > 0
      ? `<p>${escapeHtml(translate('portfolioReview.docIdleNote', { count: review.idleProjectCount }))}</p>`
      : ''

  const body = `<div class="doc-body">
<h2>${escapeHtml(translate('portfolioReview.summaryHeading'))}</h2>
<table class="pr-kv"><tbody>
${summaryRows.join('\n')}
</tbody></table>
<h2>${escapeHtml(translate('portfolioReview.projectsHeading'))}</h2>
${projectsBlock}
${idleNote}
<blockquote>${escapeHtml(docFootnote(review))}</blockquote>
</div>`

  return wrapExportDocument({
    title: escapeHtml(title),
    brandLabel: `DISCOVERY PORTFOLIO · ${escapeHtml(translate('portfolioReview.docBrand'))}`,
    brand: brandLogoHtml(logoDataUrl),
    metaLines: [escapeHtml(docWindow(review)), escapeHtml(docGeneratedAt(review))],
    extraCss: PORTFOLIO_REVIEW_CSS,
    body,
    footer: escapeHtml(translate('report.export.footer')),
  })
}
