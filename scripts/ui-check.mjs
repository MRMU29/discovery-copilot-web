#!/usr/bin/env node
/**
 * Design-system gate（设计系统静态门禁）. Run via `pnpm ui:check` — wired into
 * CI right after lint. No dependencies: plain fs walk over `src/`.
 *
 * Rules (each one guards a decision that was made once and kept drifting back):
 *   R1  no hard-coded colours in production TS/TSX — use the semantic tokens in
 *       tokens.css. Only files that legitimately cannot use CSS variables
 *       (palette preview, dev probe, standalone export stylesheets, canvas
 *       paint, browser theme-color) are whitelisted, each with its reason.
 *   R2  no arbitrary font-size utilities (`text-[11px]` / `text-[0.7rem]`) —
 *       the type scale lives in @theme; use text-caption / text-body-sm / …
 *   R3  no bare z-index utilities (`z-10` … `z-50`) — use the --z-* layers so
 *       Dialog always sits above the mobile drawer.
 *   R4  tokens.css keeps the global prefers-reduced-motion fallback (compresses
 *       duration, never `animation: none`).
 *   R5  `.dc-page-enter` keeps animation-fill-mode: backwards (never `both`, which
 *       traps position: fixed dialogs inside the page container).
 *   R6  tokens.css keeps a prefers-reduced-transparency fallback that turns off
 *       backdrop-filter.
 *   R7  touch targets: TSX `min-h-9` / `h-9` usages must be upgraded to
 *       min-h-11, or listed in SIZE_WHITELIST with a per-file reason/count.
 *
 * Exit codes: 0 = clean, 1 = at least one hit (printed as `path:line  message`).
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const ROOT = process.cwd()
const SRC = join(ROOT, 'src')
const TOKENS = join(SRC, 'styles', 'tokens.css')

/** R1 白名单：文件路径 → 为什么这里的实色不算绕过设计令牌。 */
const COLOR_WHITELIST = {
  'src/dev/ExportProbe.tsx': '开发探针页（生产路由不可达）：导出探针的自测样例',
  'src/lib/export-document.ts': '独立导出 HTML 的共用外壳样式表：脱离应用 CSS，只能是实色',
  'src/lib/project-export.ts': '独立导出 HTML 的内联样式表：脱离应用 CSS，只能是实色',
  'src/lib/report-export.ts': '独立导出 HTML 的内联样式表：脱离应用 CSS，只能是实色',
  'src/components/layout/theme-switch-engine.ts': 'Canvas 绘制主题切换动画，需要实色',
  'src/lib/theme.ts': '浏览器 chrome 的 <meta name="theme-color"> 取值，不是页面样式',
}

const HEX_OR_FUNC_COLOR = /(?<![&\w])#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b|\brgba?\s*\(|\bhsla?\s*\(/
const ARBITRARY_TEXT_SIZE = /\btext-\[(?:\d+(?:\.\d+)?)(?:px|rem)\]/
const BARE_Z_UTILITY = /\bz-(?:10|20|30|40|50)\b/
const SIZE_UTILITY = /(?<![A-Za-z0-9_-])(?:[A-Za-z0-9-]+:)*(?:min-h|h)-9(?![A-Za-z0-9_-])/g

/**
 * R7 尺寸基线白名单：文件路径 → { count, reason }。
 * 只允许既有基线（2027-01-01 实测 13 处 min-h-9）；白名单文件内新增命中
 * 仍会失败。批次 A 报告的 10 处「待升级」已升级为 min-h-11 并移除本白名单。
 */
const SIZE_WHITELIST = {
  'src/pages/project/assumptions/AssumptionCard.tsx': {
    count: 1,
    reason: '状态选择器移动端 min-h-11、桌面 md:min-h-9 紧凑卡片行控件（有意保留）',
  },
  'src/pages/project/Decisions.tsx': {
    count: 1,
    reason: '清除筛选按钮移动端 min-h-11、桌面 md:min-h-9 紧凑筛选条（有意保留）',
  },
  'src/pages/project/Assumptions.tsx': {
    count: 3,
    reason: '视图切换/状态筛选 3 处移动端 min-h-11、桌面 md:min-h-9 紧凑工具栏（有意保留）',
  },
  'src/pages/project/Ost.tsx': {
    count: 2,
    reason: '视图切换/排序按钮 2 处移动端 min-h-11、桌面 md:min-h-9 紧凑工具栏（有意保留）',
  },
  'src/pages/project/ost/OstCanvas.tsx': {
    count: 2,
    reason: '画布缩放工具条 2 处移动端 min-h-11、桌面 md:min-h-9 紧凑画布控件（有意保留）',
  },
  'src/pages/project/experiments/ExperimentCard.tsx': {
    count: 1,
    reason: '状态选择器移动端 min-h-11、桌面 md:min-h-9 紧凑卡片行控件（有意保留）',
  },
  'src/pages/project/ost/OstNodeCard.tsx': {
    count: 3,
    reason: 'OST 节点卡编辑/换父/删除 3 处 36px 紧凑操作区，低缩放走 dc-ost-actions-compact 浮层放大（有意保留）',
  },
}

/** `src/` 下全部 .ts/.tsx（含未跟踪的新文件——门禁不能等 commit 才生效）。 */
function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.(ts|tsx)$/.test(entry.name))
    .map((entry) => join(entry.parentPath ?? dir, entry.name))
    .sort()
}

const rel = (full) => relative(ROOT, full).split(sep).join('/')
const failures = []
const hit = (file, line, message) => failures.push({ file: rel(file), line, message })

const files = sourceFiles(SRC)
let scanned = 0
const sizeHitsByFile = new Map()
for (const file of files) {
  const isTsx = file.endsWith('.tsx')
  const path = rel(file)
  const lines = readFileSync(file, 'utf8').split('\n')
  scanned += 1
  lines.forEach((text, index) => {
    const line = index + 1
    // R1 — 硬编码颜色（白名单文件整文件豁免）
    if (!(path in COLOR_WHITELIST) && HEX_OR_FUNC_COLOR.test(text)) {
      hit(file, line, 'R1 硬编码颜色：改用 tokens.css 里的语义令牌（bg-surface-1 / text-ink / border-hairline …）')
    }
    if (!isTsx) return
    // R2 — 任意值字号
    if (ARBITRARY_TEXT_SIZE.test(text)) {
      hit(file, line, 'R2 任意值字号：改用字阶令牌 text-caption / text-eyebrow / text-body-sm …')
    }
    // R3 — 裸 z-index 工具类
    if (BARE_Z_UTILITY.test(text)) {
      hit(file, line, 'R3 裸 z-index：改用 z-[var(--z-raised|--z-sticky|--z-tabbar|--z-drawer|--z-modal)]')
    }
    // R7 — 触控目标尺寸基线：min-h-9 / h-9 需升级 min-h-11 或白名单说明
    const sizeMatches = [...text.matchAll(SIZE_UTILITY)]
    if (sizeMatches.length > 0) {
      const list = sizeHitsByFile.get(path) ?? []
      for (const match of sizeMatches) {
        list.push({ file, line, token: match[0] })
      }
      sizeHitsByFile.set(path, list)
    }
  })
}

// R7 — 非白名单文件命中即失败；白名单文件内超出基线 count 的新增命中失败
let sizeHitTotal = 0
for (const [path, hits] of sizeHitsByFile) {
  sizeHitTotal += hits.length
  const entry = SIZE_WHITELIST[path]
  if (!entry) {
    for (const item of hits) {
      hit(item.file, item.line, `R7 触控目标不足（${item.token}）：改为 min-h-11，或在 SIZE_WHITELIST 说明紧凑场景理由`)
    }
    continue
  }
  if (hits.length > entry.count) {
    for (const item of hits.slice(entry.count)) {
      hit(item.file, item.line, `R7 白名单文件新增 ${item.token}（基线 ${entry.count} 处）：升级 min-h-11 或更新白名单理由`)
    }
  }
}

// R4 — tokens.css 必须保留全局 reduced-motion 兜底（压时长，不销毁 animation）
const tokensText = readFileSync(TOKENS, 'utf8')
scanned += 1
const REDUCED_QUERY = '@media (prefers-reduced-motion: reduce)'
let hasGlobalFallback = false
for (let at = tokensText.indexOf(REDUCED_QUERY); at !== -1; at = tokensText.indexOf(REDUCED_QUERY, at + 1)) {
  // 括号配平截出该 @media 块（CSS 注释已在块外，不会干扰计数）
  const open = tokensText.indexOf('{', at)
  if (open === -1) continue
  let depth = 0
  let end = open
  for (; end < tokensText.length; end += 1) {
    if (tokensText[end] === '{') depth += 1
    else if (tokensText[end] === '}') {
      depth -= 1
      if (depth === 0) break
    }
  }
  const block = tokensText.slice(open, end + 1)
  const global = /\*\s*,\s*\*::before\s*,\s*\*::after/.test(block)
  if (global && block.includes('animation-duration') && block.includes('transition-duration')) {
    hasGlobalFallback = true
    break
  }
}
if (!hasGlobalFallback) {
  failures.push({
    file: rel(TOKENS),
    line: 1,
    message: 'R4 缺少全局 prefers-reduced-motion 兜底：需要 *, *::before, *::after 同时压 animation-duration 与 transition-duration',
  })
}

/** CSS 注释替换为空格，保留块级选择器/声明解析的稳定性。 */
const cssNoComments = tokensText.replace(/\/\*[\s\S]*?\*\//g, '')

/** 找到第一个 selector 规则块（括号配平）并返回块内文本；找不到返回 null。 */
function cssRuleBlock(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`${escaped}\\s*\\{`)
  const match = re.exec(css)
  if (!match) return null
  const open = match.index + match[0].length - 1
  let depth = 0
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1
    else if (css[i] === '}') {
      depth -= 1
      if (depth === 0) return css.slice(open + 1, i)
    }
  }
  return null
}

// R5 — .dc-page-enter 的 animation-fill-mode 必须是 backwards（不能是 both）
const pageEnterBlock = cssRuleBlock(cssNoComments, '.dc-page-enter')
const pageEnterBackwards =
  pageEnterBlock !== null &&
  /\banimation(?:-fill-mode)?\s*:[^;]*\bbackwards\b/.test(pageEnterBlock) &&
  !/\banimation(?:-fill-mode)?\s*:[^;]*\bboth\b/.test(pageEnterBlock)
if (!pageEnterBackwards) {
  failures.push({
    file: rel(TOKENS),
    line: 1,
    message: 'R5 .dc-page-enter 的 animation-fill-mode 必须是 backwards（both 会让 position: fixed 弹窗被困在文档底部）',
  })
}

// R6 — 必须保留 prefers-reduced-transparency: reduce 兜底（关掉 backdrop-filter）
const REDUCED_TRANSPARENCY_QUERY = '@media (prefers-reduced-transparency: reduce)'
let hasReducedTransparencyFallback = false
for (
  let at = cssNoComments.indexOf(REDUCED_TRANSPARENCY_QUERY);
  at !== -1;
  at = cssNoComments.indexOf(REDUCED_TRANSPARENCY_QUERY, at + 1)
) {
  const open = cssNoComments.indexOf('{', at)
  if (open === -1) continue
  let depth = 0
  let end = open
  for (; end < cssNoComments.length; end += 1) {
    if (cssNoComments[end] === '{') depth += 1
    else if (cssNoComments[end] === '}') {
      depth -= 1
      if (depth === 0) break
    }
  }
  const block = cssNoComments.slice(open, end + 1)
  if (/backdrop-filter\s*:\s*none/.test(block)) {
    hasReducedTransparencyFallback = true
    break
  }
}
if (!hasReducedTransparencyFallback) {
  failures.push({
    file: rel(TOKENS),
    line: 1,
    message: 'R6 缺少 prefers-reduced-transparency: reduce 兜底：需要含 backdrop-filter: none（或等价关闭背景模糊的回退）',
  })
}

if (failures.length > 0) {
  console.error(`\n[ui:check] FAIL — ${failures.length} 处命中：\n`)
  for (const f of failures) console.error(`  ✗ ${f.file}:${f.line}  ${f.message}`)
  process.exit(1)
}

const whitelisted = Object.keys(COLOR_WHITELIST).filter((p) => files.some((f) => rel(f) === p)).length
const whitelistedSizeFiles = Object.keys(SIZE_WHITELIST).filter((p) => sizeHitsByFile.has(p)).length
console.log(
  `[ui:check] OK — ${scanned} 个文件（R1 白名单 ${whitelisted} 个文件有实色的正当理由；R2/R3 0 命中；R4 reduced-motion 兜底在位；R5 page-enter backwards 在位；R6 reduced-transparency 兜底在位；R7 触控尺寸基线 ${sizeHitTotal} 处/白名单 ${whitelistedSizeFiles} 个文件）`,
)
