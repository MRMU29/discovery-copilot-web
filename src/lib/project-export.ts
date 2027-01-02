import { renderMarkdown } from './markdown'
import { formatWhen } from './report-export'
import { brandLogoHtml, escapeHtml, wrapExportDocument } from './export-document'
import { safeCutIndex, truncate } from './text'
import { translate } from './i18n'
import { REVIEW_MANIFEST_ID, REVIEW_MANIFEST_VERSION } from './review-feedback'
import type { Assumption, Experiment, OstNode, Project, Report, ResearchSource } from '@/schemas/entities'

/**
 * Read-only project package (§v0.2.4): one self-contained HTML file with the
 * whole project. Pure function — the caller aggregates rows, this module only
 * formats. Every non-Markdown value is escaped; report bodies go through
 * renderMarkdown (marked → DOMPurify), and the document carries the same
 * `default-src 'none'` CSP as report export.
 */

export const PACKAGE_MAX_BYTES = 2 * 1024 * 1024

/**
 * `standard` = 分享用；`review` = 评审用（同一份文档 + 编号说明 + 意见回填模板）。
 * 编号（A-01 / E-02）两种模式都有：它便宜、且让任何一次口头讨论都有坐标。
 */
export type PackageMode = 'standard' | 'review'

const OST_NODE_WIDTH = 220
const OST_NODE_HEIGHT = 96
/** 导出时每条素材最多带一句短引用/要点，避免把整段访谈原文塞进只读文档。 */
const SOURCE_SNIPPET_MAX = 120

export interface ProjectPackageInput {
  project: Project
  assumptions: Assumption[]
  experiments: Experiment[]
  ostNodes: OstNode[]
  reports: Report[]
}

export function packageFileName(name: string, mode: PackageMode = 'standard'): string {
  const slug = name
    .trim()
    .replace(/[\\/:*?"<>|#%&{}$!'@+`=~^·•‧・–—…\s]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return `${slug || 'project'}-${mode === 'review' ? 'review' : 'package'}.html`
}

/** 稳定短编号：A-01 / E-02。按导出时的顺序（假设按优先分、实验按原序），不跟数据库 id 走。 */
function code(prefix: 'A' | 'E', index: number): string {
  return `${prefix}-${String(index + 1).padStart(2, '0')}`
}

/**
 * 编号排序的唯一来源：表格行 `id="a-01"`、`code()`、评审模板示例与 manifest
 * 必须用同一份顺序，否则输入未排序时模板编号会和表格行错位。
 * 假设按优先分降序（与既有表格一致）；实验保持传入顺序。
 */
function orderedAssumptions(assumptions: Assumption[]): Assumption[] {
  return [...assumptions].sort((a, b) => b.priorityScore - a.priorityScore)
}

function orderedExperiments(experiments: Experiment[]): Experiment[] {
  return [...experiments]
}

function typeLabel(type: Assumption['type']): string {
  return translate(type === 'go-to-market' ? 'assumption.type.goToMarket' : `assumption.type.${type}`)
}

function statusLabel(status: Experiment['status']): string {
  return translate(`experiment.status.${status}`)
}

function outcomeLabel(outcome: Experiment['outcome']): string {
  return outcome ? translate(`experiments.outcome.${outcome}`) : '—'
}

/** 证据 = 类型 · 强度；都没标就留破折号，不猜。 */
function evidenceLabel(row: Experiment): string {
  const type = row.evidenceType ? translate(`evidence.type.${row.evidenceType}`) : null
  const strength = row.evidenceStrength ? translate(`evidence.strength.${row.evidenceStrength}`) : null
  if (!type && !strength) return '—'
  return [type, strength].filter(Boolean).join(' · ')
}

function ostTypeLabel(type: OstNode['type']): string {
  return translate(`ost.type.${type}`)
}

function confidenceLabel(confidence: number | null): string {
  return confidence === null ? '—' : `${Math.round(confidence * 100)}%`
}

/** Wraps a title into at most two SVG lines of ~13 CJK characters (切点不劈代理对). */
function svgTitleLines(title: string): string[] {
  const clean = title.replace(/\s+/g, ' ').trim()
  if (clean.length <= 13) return [clean]
  const firstCut = safeCutIndex(clean, 13)
  const endCut = safeCutIndex(clean, 26)
  return [`${clean.slice(0, firstCut)}…`, clean.slice(firstCut, endCut) + (clean.length > 26 ? '…' : '')]
}

const PACKAGE_CSS = `
.pkg-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.pkg-counts { display: flex; flex-wrap: wrap; gap: 8px; margin: 18px 0 0; padding: 0; list-style: none; }
.pkg-counts li { border: 1px solid #d3dee4; border-radius: 999px; padding: 3px 10px; font-size: 12px; color: #494e62; }
.pkg-section { margin-top: 34px; }
.pkg-section > h2 { font-size: 19px; margin: 0 0 12px; padding-bottom: 6px; border-bottom: 1px solid #d3dee4; }
.pkg-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.pkg-table th, .pkg-table td { border: 1px solid #d3dee4; padding: 7px 9px; text-align: left; vertical-align: top; }
.pkg-table th { background: #f6fbfd; font-weight: 600; }
.pkg-muted { color: #5c6479; }
.pkg-ost { overflow-x: auto; border: 1px solid #d3dee4; border-radius: 10px; padding: 12px; background: #fbfdfe; }
.pkg-ost svg { display: block; max-width: none; }
.pkg-report { margin-top: 22px; padding-top: 18px; border-top: 1px dashed #d3dee4; }
.pkg-report h3 { margin: 0 0 4px; font-size: 17px; }
.pkg-empty { color: #5c6479; font-size: 13px; }
.pkg-code { font-variant-numeric: tabular-nums; white-space: nowrap; color: #5c6479; }
.pkg-void td { color: #5c6479; text-decoration: line-through; }
.pkg-void td.pkg-code { text-decoration: none; }
/* 1853 字的长假设曾把表格行撑成整屏色块，看起来像渲染坏了。
   折叠成 6 行，点开看全文——导出页无 JS，用 details 原生折叠。 */
.pkg-clamp { display: -webkit-box; -webkit-line-clamp: 6; -webkit-box-orient: vertical; overflow: hidden; }
.pkg-long details > summary { cursor: pointer; }
.pkg-long details[open] .pkg-clamp { display: block; -webkit-line-clamp: unset; overflow: visible; }
.pkg-review { margin: 26px 0 0; padding: 16px 18px; border: 1px solid #b1c0c8; border-radius: 10px; background: #fbfdfe; }
.pkg-review h2 { margin: 0 0 8px; font-size: 17px; }
.pkg-review p { margin: 0 0 10px; font-size: 13px; color: #35394c; }
.pkg-review pre { margin: 0; padding: 10px 12px; border: 1px solid #d3dee4; border-radius: 8px; background: #fff; font-size: 12.5px; line-height: 1.7; overflow-x: auto; }
.pkg-sources { margin: 0; padding: 0; list-style: none; display: grid; gap: 4px; }
.pkg-sources li { font-size: 12.5px; line-height: 1.5; }
.pkg-source-title { display: block; font-weight: 600; color: #35394c; }
.pkg-source-quote { display: block; color: #5c6479; }
.pkg-ost-sources { margin-top: 14px; }
.pkg-ost-sources > h3 { margin: 0 0 6px; font-size: 14px; color: #35394c; }
.pkg-ost-sources > ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 8px; }
.pkg-source-node { border: 1px solid #d3dee4; border-radius: 8px; padding: 8px 10px; background: #fbfdfe; }
.pkg-source-node-title { margin: 0 0 4px; font-size: 13px; font-weight: 600; color: #222435; }
`

/**
 * 每条素材只取一条短引用：优先逐字引用，其次要点，最后摘要/原文开头。
 * 所有文本在渲染时统一 escapeHtml——素材标题与引用都来自用户输入或导入的备份。
 */
function sourceSnippet(source: ResearchSource): string {
  const point = source.keyPoints.find((item) => item.quote.trim()) ?? source.keyPoints[0]
  const raw = point ? point.quote.trim() || point.text.trim() : (source.summary ?? source.excerpt)
  const flat = raw.replace(/\s+/g, ' ').trim()
  return truncate(flat, SOURCE_SNIPPET_MAX)
}

function renderSourceCitations(sources: ResearchSource[]): string {
  if (sources.length === 0) return '—'
  const items = sources
    .map((source) => {
      const snippet = sourceSnippet(source)
      return `<li><span class="pkg-source-title">${escapeHtml(source.title)}</span>${
        snippet ? `<span class="pkg-source-quote">“${escapeHtml(snippet)}”</span>` : ''
      }</li>`
    })
    .join('')
  return `<ul class="pkg-sources">${items}</ul>`
}

function renderOst(nodes: OstNode[]): string {
  if (nodes.length === 0) return `<p class="pkg-empty">${escapeHtml(translate('ost.emptyTitle'))}</p>`

  const allZero = nodes.every((node) => node.position.x === 0 && node.position.y === 0)
  const coords = new Map<string, { x: number; y: number }>()
  if (allZero) {
    // Never dragged: every node would stack at (0,0). Lay out a simple grid.
    nodes.forEach((node, index) => {
      coords.set(node.id, { x: (index % 3) * (OST_NODE_WIDTH + 60), y: Math.floor(index / 3) * (OST_NODE_HEIGHT + 70) })
    })
  } else {
    const minX = Math.min(...nodes.map((node) => node.position.x))
    const minY = Math.min(...nodes.map((node) => node.position.y))
    for (const node of nodes) {
      coords.set(node.id, { x: node.position.x - minX, y: node.position.y - minY })
    }
  }

  const padding = 20
  const width = Math.max(...[...coords.values()].map((c) => c.x)) + OST_NODE_WIDTH + padding * 2
  const height = Math.max(...[...coords.values()].map((c) => c.y)) + OST_NODE_HEIGHT + padding * 2
  const byId = new Map(nodes.map((node) => [node.id, node] as const))

  const edges: string[] = []
  for (const node of nodes) {
    const parent = node.parentId ? byId.get(node.parentId) : undefined
    const from = parent ? coords.get(parent.id) : undefined
    const to = coords.get(node.id)
    if (!from || !to) continue
    const x1 = from.x + OST_NODE_WIDTH / 2 + padding
    const y1 = from.y + OST_NODE_HEIGHT + padding
    const x2 = to.x + OST_NODE_WIDTH / 2 + padding
    const y2 = to.y + padding
    const mid = (y1 + y2) / 2
    edges.push(`<path d="M${x1} ${y1} C${x1} ${mid} ${x2} ${mid} ${x2} ${y2}" fill="none" stroke="#c2cede" stroke-width="1.5" />`)
  }

  const boxes = nodes.map((node) => {
    const at = coords.get(node.id)!
    const x = at.x + padding
    const y = at.y + padding
    const lines = svgTitleLines(node.title)
    const text = lines
      .map(
        (line, index) =>
          `<text x="${x + 14}" y="${y + 46 + index * 18}" fill="#222435" font-size="13" font-family="inherit">${escapeHtml(line)}</text>`,
      )
      .join('')
    return [
      `<g>`,
      `<rect x="${x}" y="${y}" width="${OST_NODE_WIDTH}" height="${OST_NODE_HEIGHT}" rx="10" fill="#ffffff" stroke="#c2cede" />`,
      `<text x="${x + 14}" y="${y + 24}" fill="#5c6479" font-size="11" font-family="inherit">${escapeHtml(ostTypeLabel(node.type))}</text>`,
      text,
      `<title>${escapeHtml(node.title)}</title>`,
      `</g>`,
    ].join('')
  })

  const citedNodes = nodes.filter((node) => node.sources.length > 0)
  const citations = citedNodes
    .map(
      (node) => `<li class="pkg-source-node">
<p class="pkg-source-node-title">${escapeHtml(node.title)}</p>
${renderSourceCitations(node.sources)}
</li>`,
    )
    .join('')
  const citationBlock =
    citedNodes.length > 0
      ? `<div class="pkg-ost-sources"><h3>${escapeHtml(translate('package.colSources'))}</h3><ul>${citations}</ul></div>`
      : ''

  return `<div class="pkg-ost"><svg role="img" aria-label="${escapeHtml(
    translate('ost.canvasAria'),
  )}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">${edges.join('')}${boxes.join('')}</svg></div>${citationBlock}`
}

/**
 * 长文本单元格：超过阈值就折到 6 行 + 折叠展开。
 * 导出的是只读 HTML，不能靠 JS，所以用 `<details>` 原生折叠。
 */
function longCell(text: string, threshold = 220): string {
  const html = escapeHtml(text)
  if (text.length <= threshold) return `<td>${html}</td>`
  return `<td class="pkg-long"><details><summary><span class="pkg-clamp">${html}</span></summary>${html}</details></td>`
}

/** 传入的必须已按 orderedAssumptions 排好（编号只由这一处顺序决定）。 */
function renderAssumptions(assumptions: Assumption[]): string {
  if (assumptions.length === 0) return `<p class="pkg-empty">${escapeHtml(translate('assumptions.emptyTitle'))}</p>`
  // 没有任何素材时保持原表结构，不显示一列全是破折号的空列。
  const hasSources = assumptions.some((row) => row.sources.length > 0)
  const rows = assumptions
    .map((row, index) => {
      const id = code('A', index)
      // 已排除的假设不删（那是「为什么不做了」的档案），但必须看得出它不再有效。
      const struck = row.status === 'invalidated' ? ' class="pkg-void"' : ''
      return `<tr id="${id.toLowerCase()}"${struck}><td class="pkg-code">${id}</td>${longCell(row.statement)}<td>${escapeHtml(
        typeLabel(row.type),
      )}</td><td>${row.impact}</td><td>${row.risk}</td><td>${confidenceLabel(row.confidence)}</td><td>${
        row.priorityScore
      }</td>${hasSources ? `<td>${renderSourceCitations(row.sources)}</td>` : ''}</tr>`
    })
    .join('')
  return `<table class="pkg-table"><thead><tr><th>${escapeHtml(translate('package.colCode'))}</th><th>${escapeHtml(
    translate('package.colStatement'),
  )}</th><th>${escapeHtml(
    translate('package.colType'),
  )}</th><th>${escapeHtml(translate('package.colImpact'))}</th><th>${escapeHtml(
    translate('package.colRisk'),
  )}</th><th>${escapeHtml(translate('package.colConfidence'))}</th><th>${escapeHtml(
    translate('package.colScore'),
  )}</th>${hasSources ? `<th>${escapeHtml(translate('package.colSources'))}</th>` : ''}</tr></thead><tbody>${rows}</tbody></table>`
}

function renderExperiments(experiments: Experiment[]): string {
  if (experiments.length === 0) return `<p class="pkg-empty">${escapeHtml(translate('experiments.emptyTitle'))}</p>`
  const rows = experiments
    .map((row, index) => {
      const id = code('E', index)
      return `<tr id="${id.toLowerCase()}"><td class="pkg-code">${id}</td><td>${escapeHtml(row.hypothesis)}</td><td>${escapeHtml(
        row.method,
      )}</td><td>${escapeHtml(statusLabel(row.status))}</td><td>${escapeHtml(
        outcomeLabel(row.outcome),
      )}</td><td>${escapeHtml(evidenceLabel(row))}</td><td>${escapeHtml(row.metric || '—')}</td><td>${escapeHtml(
        row.result || '—',
      )}</td></tr>`
    })
    .join('')
  return `<table class="pkg-table"><thead><tr><th>${escapeHtml(translate('package.colCode'))}</th><th>${escapeHtml(
    translate('package.colHypothesis'),
  )}</th><th>${escapeHtml(
    translate('package.colMethod'),
  )}</th><th>${escapeHtml(translate('package.colStatus'))}</th><th>${escapeHtml(
    translate('package.colOutcome'),
  )}</th><th>${escapeHtml(translate('package.colEvidence'))}</th><th>${escapeHtml(
    translate('package.colMetric'),
  )}</th><th>${escapeHtml(
    translate('package.colResult'),
  )}</th></tr></thead><tbody>${rows}</tbody></table>`
}

function renderReports(reports: Report[]): string {
  if (reports.length === 0) return `<p class="pkg-empty">${escapeHtml(translate('report.emptyTitle'))}</p>`
  return reports
    .map(
      (report) => `<article class="pkg-report">
<h3>${escapeHtml(report.title)}</h3>
<p class="pkg-muted">${escapeHtml(formatWhen(report.createdAt))}</p>
<div class="doc-body">${renderMarkdown(report.content)}</div>
</article>`,
    )
    .join('')
}

/**
 * 评审模式在正文前加一块「怎么给反馈」+ 一张可直接复制的回填模板。
 * 模板里的编号是真编号（前两条假设 + 第一条实验），评审者不用自己去查。
 */
function renderReviewGuide(assumptions: Assumption[], experiments: Experiment[]): string {
  const sample: string[] = []
  if (assumptions.length > 0) sample.push(`${code('A', 0)} |  | `)
  if (assumptions.length > 1) sample.push(`${code('A', 1)} |  | `)
  if (experiments.length > 0) sample.push(`${code('E', 0)} |  | `)
  const template = [translate('package.reviewTemplateHead'), ...sample].join('\n')
  return `<section class="pkg-review">
<h2>${escapeHtml(translate('package.reviewTitle'))}</h2>
<p>${escapeHtml(translate('package.reviewBody'))}</p>
<pre>${escapeHtml(template)}</pre>
</section>`
}

/**
 * 评审回填锚点：把编号 → 项目条目 id 的映射作为 JSON 数据块嵌进评审包 HTML。
 * 只在 review 模式输出；`<` `>` `&` 转成 Unicode 转义，防止内容提前闭合
 * `</script>`（JSON.parse 仍还原为原文）。应用层内容，不改 CSP / 格式版本。
 */
function renderReviewManifest(assumptions: Assumption[], experiments: Experiment[]): string {
  const manifest = {
    version: REVIEW_MANIFEST_VERSION,
    assumptions: assumptions.map((row, index) => ({ code: code('A', index), id: row.id })),
    experiments: experiments.map((row, index) => ({ code: code('E', index), id: row.id })),
  }
  const json = JSON.stringify(manifest)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
  return `<script type="application/json" id="${REVIEW_MANIFEST_ID}">${json}</script>`
}

export function buildProjectPackageDocument(
  input: ProjectPackageInput,
  logoDataUrl?: string | null,
  mode: PackageMode = 'standard',
): string {
  const { project, experiments, ostNodes, reports } = input
  // 同一份排序喂给评审模板、表格编号与 manifest，三处编号永远指向同一行。
  const assumptions = orderedAssumptions(input.assumptions)
  const orderedExps = orderedExperiments(experiments)
  const title = escapeHtml(project.name)
  const counts = [
    translate('package.countAssumptions', { count: assumptions.length }),
    translate('package.countExperiments', { count: experiments.length }),
    translate('package.countNodes', { count: ostNodes.length }),
    translate('package.countReports', { count: reports.length }),
  ]
    .map((line) => `<li>${escapeHtml(line)}</li>`)
    .join('\n')
  const body = [
    mode === 'review' ? renderReviewGuide(assumptions, orderedExps) : '',
    `<section class="pkg-section"><h2>${escapeHtml(translate('assumptions.title'))}</h2>${renderAssumptions(assumptions)}</section>`,
    `<section class="pkg-section"><h2>${escapeHtml(translate('experiments.title'))}</h2>${renderExperiments(orderedExps)}</section>`,
    `<section class="pkg-section"><h2>${escapeHtml(translate('ost.title'))}</h2>${renderOst(ostNodes)}</section>`,
    `<section class="pkg-section"><h2>${escapeHtml(translate('report.title'))}</h2>${renderReports(reports)}</section>`,
  ].join('\n')
  const trailingHtml = `${mode === 'review' ? renderReviewManifest(assumptions, orderedExps) : ''}\n`
  return wrapExportDocument({
    title,
    brandLabel: `DISCOVERY PACKAGE · ${escapeHtml(translate('package.readOnly'))}`,
    brand: brandLogoHtml(logoDataUrl),
    heading: `<div class="pkg-head">\n<h1>${title}</h1>\n</div>`,
    metaLines: [
      escapeHtml(project.description || '—'),
      escapeHtml(translate('package.generatedAt', { when: formatWhen(new Date().toISOString()) })),
    ],
    beforeRule: `<ul class="pkg-counts">\n${counts}\n</ul>`,
    extraCss: PACKAGE_CSS,
    body,
    footer: escapeHtml(translate('report.export.footer')),
    trailingHtml,
  })
}
