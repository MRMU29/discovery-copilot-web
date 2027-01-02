import { translate } from './i18n'
import { truncate } from './text'

/**
 * 评审回填解析（纯函数层，无 React / DB）：
 *
 *   评审包 HTML（含 manifest 数据块） ──extractReviewManifest──▶ ReviewManifest
 *   评审者回填文本                    ──parseReviewFeedback────▶ items
 *   items + manifest                  ──resolveReviewFeedback──▶ 带目标 id 的结果
 *   已匹配结果                        ──buildFeedbackDecisions─▶ 决策输入
 *
 * 锚定不建表、不升 DB / `.dcopilot` 格式：manifest 随评审包 HTML 一起走，
 * 编号（A-01 / E-02）只在那一份导出文件里有意义，写入时靠它找回项目条目。
 */

export const REVIEW_MANIFEST_ID = 'dcp-review-manifest'
export const REVIEW_MANIFEST_VERSION = 1

/** 决策日志 schema 上限（见 src/schemas/entities.ts decisionSchema）。 */
export const FEEDBACK_STATEMENT_MAX = 200
export const FEEDBACK_RATIONALE_MAX = 2000

export interface ReviewManifestEntry {
  code: string
  id: string
}

export interface ReviewManifest {
  version: typeof REVIEW_MANIFEST_VERSION
  assumptions: ReviewManifestEntry[]
  experiments: ReviewManifestEntry[]
}

/** 编号规范化：`A-1` / `a-01` / `E1` → `A-01` / `A-01` / `E-01`；数字段折算后补零，`A-001` → `A-01`。无法识别返回 null。 */
export function normalizeFeedbackCode(raw: string): string | null {
  const match = /^([AaEe])\s*[-–—−]?\s*(\d{1,4})$/.exec(raw.trim())
  if (!match) return null
  const number = String(Number(match[2]))
  return `${match[1].toUpperCase()}-${number.padStart(2, '0')}`
}

function readManifestEntries(value: unknown, seen: Set<string>): ReviewManifestEntry[] | null {
  if (!Array.isArray(value)) return null
  const out: ReviewManifestEntry[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    const { code, id } = raw as { code?: unknown; id?: unknown }
    if (typeof code !== 'string' || typeof id !== 'string') return null
    const normalized = normalizeFeedbackCode(code)
    const trimmedId = id.trim()
    if (!normalized || !trimmedId || seen.has(normalized)) return null
    seen.add(normalized)
    out.push({ code: normalized, id: trimmedId })
  }
  return out
}

/**
 * 从评审包 HTML 里找出 `<script type="application/json" id="dcp-review-manifest">`
 * 并解析。缺失、JSON 损坏、版本不符、编号重复或 id 为空一律返回 null——
 * 调用方据此给出「未识别到评审清单」的明确提示。
 */
export function extractReviewManifest(html: string): ReviewManifest | null {
  if (typeof html !== 'string' || html.length === 0) return null
  const match =
    /<script\b[^>]*\sid\s*=\s*(?:"dcp-review-manifest"|'dcp-review-manifest'|dcp-review-manifest(?=[\s>]))[^>]*>([\s\S]*?)<\/script\s*>/i.exec(
      html,
    )
  if (!match) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(match[1])
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const record = parsed as Record<string, unknown>
  if (record.version !== REVIEW_MANIFEST_VERSION) return null
  const seen = new Set<string>()
  const assumptions = readManifestEntries(record.assumptions, seen)
  const experiments = readManifestEntries(record.experiments, seen)
  if (!assumptions || !experiments) return null
  return { version: REVIEW_MANIFEST_VERSION, assumptions, experiments }
}

export interface ParsedFeedbackItem {
  code: string
  judgment: string
  basis: string
}

export interface ParsedFeedback {
  items: ParsedFeedbackItem[]
  ignoredLines: string[]
}

/** 下一个分隔符（半角 `|` 或全角 `｜`）；只用于前两刀，依据段原样保留。 */
function nextSeparator(line: string, from: number): number {
  const ascii = line.indexOf('|', from)
  const fullWidth = line.indexOf('\uFF5C', from)
  if (ascii < 0) return fullWidth
  if (fullWidth < 0) return ascii
  return Math.min(ascii, fullWidth)
}

/** 把一行切成最多三段：编号 | 判断 | 依据（依据里允许再有 `|` / `｜`，原样保留）。 */
function splitFeedbackLine(line: string): [string, string, string] {
  const cut1 = nextSeparator(line, 0)
  if (cut1 < 0) return [line, '', '']
  const cut2 = nextSeparator(line, cut1 + 1)
  if (cut2 < 0) return [line.slice(0, cut1), line.slice(cut1 + 1), '']
  return [line.slice(0, cut1), line.slice(cut1 + 1, cut2), line.slice(cut2 + 1)]
}

/**
 * 解析评审者按模板填回的文本。每行 `A-01 | 判断 | 依据`。
 *
 * 容忍：BOM、CRLF、全角 `｜` 作分隔符（依据段里的 `｜` 不改写）、markdown
 * 表格行首尾的 `|` / `｜`、多余空格、依据里出现 `|`（最多切两刀）、
 * 编号写法 `A-1` → `A-01`（多位前导零折算）。
 * 空行静默跳过；表头 / 分隔行 / 非编号行计入 ignoredLines。
 * 同一编号多行全部保留；判断或依据为空（包括两者都空）也保留原行。
 */
export function parseReviewFeedback(text: string): ParsedFeedback {
  const items: ParsedFeedbackItem[] = []
  const ignoredLines: string[] = []
  if (typeof text !== 'string' || text.length === 0) return { items, ignoredLines }

  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  for (const rawLine of normalized.split('\n')) {
    let line = rawLine.trim()
    if (!line) continue
    // markdown 表格行：`| A-01 | 同意 | 依据 |`（全角作分隔符时也容忍首尾包裹）
    if (line.startsWith('|') || line.startsWith('\uFF5C')) line = line.slice(1).trim()
    if (line.endsWith('|') || line.endsWith('\uFF5C')) line = line.slice(0, -1).trim()
    if (!line) continue

    const [rawCode, judgment, basis] = splitFeedbackLine(line)
    const code = normalizeFeedbackCode(rawCode)
    if (!code) {
      ignoredLines.push(rawLine.trim())
      continue
    }
    items.push({ code, judgment: judgment.trim(), basis: basis.trim() })
  }
  return { items, ignoredLines }
}

export type FeedbackItemKind = 'assumption' | 'experiment'
export type FeedbackUnmatchedReason = 'no-manifest' | 'unknown-code'

export interface ResolvedFeedbackItem extends ParsedFeedbackItem {
  kind: FeedbackItemKind
  targetId: string | null
  matched: boolean
  reason: FeedbackUnmatchedReason | null
}

/**
 * 按编号把回填项映射回 manifest 里的项目条目 id。
 * 未匹配项保留在结果里（界面要显示原因），但不参与写入。
 */
export function resolveReviewFeedback(
  items: ParsedFeedbackItem[],
  manifest: ReviewManifest | null,
): ResolvedFeedbackItem[] {
  const index = new Map<string, { kind: FeedbackItemKind; id: string }>()
  if (manifest) {
    for (const entry of manifest.assumptions) index.set(entry.code, { kind: 'assumption', id: entry.id })
    for (const entry of manifest.experiments) index.set(entry.code, { kind: 'experiment', id: entry.id })
  }
  return items.map((item) => {
    const fallbackKind: FeedbackItemKind = item.code.startsWith('E') ? 'experiment' : 'assumption'
    if (!manifest) {
      return { ...item, kind: fallbackKind, targetId: null, matched: false, reason: 'no-manifest' }
    }
    const hit = index.get(item.code)
    if (!hit) {
      return { ...item, kind: fallbackKind, targetId: null, matched: false, reason: 'unknown-code' }
    }
    return { ...item, kind: hit.kind, targetId: hit.id, matched: true, reason: null }
  })
}

/** 决策正文：`评审 A-01：判断`（按当前语言）；判断为空时用兜底文案，总长 ≤ 200。 */
export function feedbackStatement(item: { code: string; judgment: string }): string {
  const judgment = item.judgment.trim() || translate('package.feedbackEmptyJudgment')
  return truncate(translate('package.feedbackStatement', { code: item.code, judgment }), FEEDBACK_STATEMENT_MAX)
}

/** 决策依据：回填的「依据」原文，≤ 2000。 */
export function feedbackRationale(basis: string): string {
  return truncate(basis.trim(), FEEDBACK_RATIONALE_MAX)
}

export interface FeedbackDecision {
  code: string
  kind: FeedbackItemKind
  targetId: string
  statement: string
  rationale: string
  linkedAssumptionIds: string[]
  linkedExperimentIds: string[]
  /** 应用时的「现在」；createDecision 自身也会用 nowIso() 落 decidedAt。 */
  decidedAt: string
}

/**
 * 已匹配结果 → 决策输入（纯函数，便于单测）。未匹配 / 无目标 id 的条目跳过。
 * 产出与 `DecisionInput` 兼容，额外带 code/kind/targetId/decidedAt 供界面回显。
 */
export function buildFeedbackDecisions(items: ResolvedFeedbackItem[], now: string): FeedbackDecision[] {
  const out: FeedbackDecision[] = []
  for (const item of items) {
    if (!item.matched || !item.targetId) continue
    out.push({
      code: item.code,
      kind: item.kind,
      targetId: item.targetId,
      statement: feedbackStatement(item),
      rationale: feedbackRationale(item.basis),
      linkedAssumptionIds: item.kind === 'assumption' ? [item.targetId] : [],
      linkedExperimentIds: item.kind === 'experiment' ? [item.targetId] : [],
      decidedAt: now,
    })
  }
  return out
}
