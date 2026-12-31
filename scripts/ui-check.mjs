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
  'src/app/TokensPreview.tsx': '调色板预览页：刻意列出原始色值供肉眼比对',
  'src/dev/ExportProbe.tsx': '开发探针页（生产路由不可达）：导出探针的自测样例',
  'src/lib/project-export.ts': '独立导出 HTML 的内联样式表：脱离应用 CSS，只能是实色',
  'src/lib/report-export.ts': '独立导出 HTML 的内联样式表：脱离应用 CSS，只能是实色',
  'src/components/layout/theme-switch-engine.ts': 'Canvas 绘制主题切换动画，需要实色',
  'src/lib/theme.ts': '浏览器 chrome 的 <meta name="theme-color"> 取值，不是页面样式',
}

const HEX_OR_FUNC_COLOR = /(?<![&\w])#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b|\brgba?\s*\(|\bhsla?\s*\(/
const ARBITRARY_TEXT_SIZE = /\btext-\[(?:\d+(?:\.\d+)?)(?:px|rem)\]/
const BARE_Z_UTILITY = /\bz-(?:10|20|30|40|50)\b/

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
  })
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

if (failures.length > 0) {
  console.error(`\n[ui:check] FAIL — ${failures.length} 处命中：\n`)
  for (const f of failures) console.error(`  ✗ ${f.file}:${f.line}  ${f.message}`)
  process.exit(1)
}

const whitelisted = Object.keys(COLOR_WHITELIST).filter((p) => files.some((f) => rel(f) === p)).length
console.log(`[ui:check] OK — ${scanned} 个文件（R1 白名单 ${whitelisted} 个文件有实色的正当理由；R2/R3 0 命中；R4 reduced-motion 兜底在位）`)
