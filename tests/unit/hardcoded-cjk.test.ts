import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * A4 · 硬编码中文静态门禁（零新依赖，纯 Node）。
 *
 * 扫描 `src/**.ts|.tsx` 的字符串字面量（单引号 / 双引号 / 模板字符串），
 * 注释与代码标识符不算。现有中文文案基线按文件白名单收口，后续新增
 * 文件命中即失败；白名单只在本常量单点维护，批次 D 清理后逐项删除。
 *
 * 目录/整文件豁免：
 *   - src/lib/i18n/**         词典本体
 *   - src/ai/prompts/**       中文 Prompt 模板
 *   - src/services/sample-content.ts  示例数据
 *   - src/plugins/bundled/**  内置插件的中文元数据/模板
 *   - src/dev/**              开发探针
 *   - src/app/TokensPreview.tsx 原白名单文件已在 main 1770469 清理删除，无需再列
 *   - src/lib/review-feedback.ts 只有中文注释，无中文字符串字面量，扫描器已忽略注释
 */
const CJK_EXEMPT_PREFIXES = [
  'src/lib/i18n/',
  'src/ai/prompts/',
  'src/plugins/bundled/',
  'src/dev/',
]

const CJK_EXEMPT_FILES = new Set(['src/services/sample-content.ts'])

const CJK_BASELINE_WHITELIST: Record<string, string> = {
  'src/ai/providers/json-repair.ts': 'AI 修复重试提示词（发给模型的指令，非 UI 文案）',
  'src/components/relay/RelayPanel.tsx': 'Relay 面板内置示例 Prompt/回答演示文本（既有基线）',
  'src/lib/input-quality.ts': '中文口语模糊词检测词典（数据，不是 UI 文案）',
  'src/lib/project-export.ts': '独立导出 HTML 内嵌样式表中的中文 CSS 注释（非界面文案）',
  'src/pages/project/Report.tsx': '报告页 Markdown 示例占位文本（既有基线）',
  'src/pages/project/assumptions/AIIdentifyDialog.tsx': 'AI 识别对话框示例 JSON 占位文本（既有基线）',
  'src/pages/project/experiments/AIExperimentDialog.tsx': 'AI 实验对话框示例 JSON 占位文本（既有基线）',
  'src/pages/project/experiments/SourceExtractDialog.tsx': '素材抽取对话框示例 JSON 占位文本（既有基线）',
  'src/pages/project/experiments/source-extract-apply.ts': 'DomainError 中文 message fallback（UI 走 key 翻译）',
  'src/pages/project/report/AIReportDialog.tsx': 'AI 报告对话框示例 JSON 占位文本（既有基线）',
  'src/schemas/entities.ts': '既有 schema 校验中文错误文案（批次 D 统一转 i18n Key）',
  'src/schemas/plugin.ts': '既有插件 schema 校验中文错误文案（批次 D 统一转 i18n Key）',
  'src/services/ai-providers.ts': '既有 DomainError / readRow 中文标签（批次 D 统一转 i18n Key）',
  'src/services/assumption-ai.ts': '既有 DomainError 中文 message（批次 D 统一转 i18n Key）',
  'src/services/assumptions.ts': '既有 DomainError / readRow 中文标签（批次 D 统一转 i18n Key）',
  'src/services/backup/import/parse.ts': '既有字段根占位符中文展示（批次 D 统一转 i18n Key）',
  'src/services/decisions.ts': '既有 DomainError / readRow 中文标签（批次 D 统一转 i18n Key）',
  'src/services/experiments.ts': '既有 DomainError / readRow 中文标签（批次 D 统一转 i18n Key）',
  'src/services/health.ts': '既有 DomainError / readRow 中文标签（批次 D 统一转 i18n Key）',
  'src/services/ost.ts': '既有 DomainError / readRow 中文标签（批次 D 统一转 i18n Key）',
  'src/services/plugin-metrics.ts': '既有 DomainError 中文 message（批次 D 统一转 i18n Key）',
  'src/services/projects.ts': '既有 DomainError 中文 message（批次 D 统一转 i18n Key）',
  'src/services/report-ai.ts': '既有报告上下文中文状态标签（批次 D 统一转 i18n Key）',
  'src/services/reports.ts': '既有 DomainError / readRow 中文标签（批次 D 统一转 i18n Key）',
  'src/services/research.ts': '既有 DomainError / readRow 中文标签（批次 D 统一转 i18n Key）',
  'src/services/row-codec.ts': '既有 DomainError 中文 message（批次 D 统一转 i18n Key）',
  'src/services/settings.ts': '既有 DomainError 中文 message（批次 D 统一转 i18n Key）',
}

export interface CjkHit {
  line: number
  text: string
}

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/
const REGEX_PREV_RE = /[([{,;:=!&|?+\-*%~^<>]$/
const REGEX_KEYWORD_RE =
  /(?:^|[^\w$])(?:return|case|throw|else|do|typeof|void|delete|in|of|yield|await|new)$/

/**
 * 词法扫描字符串字面量里的 CJK（跳过注释、正则字面量；模板字符串的
 * `${...}` 表达式按 JS 代码递归扫描，避免把表达式内注释当成内容）。
 */
export function scanSourceForCjk(source: string): CjkHit[] {
  const hits: CjkHit[] = []
  let i = 0
  let line = 1
  const len = source.length

  function advance(): void {
    if (source[i] === '\n') line += 1
    i += 1
  }

  function isRegexStartAt(pos: number): boolean {
    let p = pos - 1
    while (p >= 0 && /\s/.test(source[p])) p -= 1
    if (p < 0) return true
    const before = source.slice(0, pos).trimEnd()
    if (REGEX_PREV_RE.test(before)) return true
    return REGEX_KEYWORD_RE.test(before)
  }

  function pushHit(hitLine: number, text: string): void {
    if (CJK_RE.test(text)) hits.push({ line: hitLine, text: text.replace(/\s+/g, ' ').slice(0, 100) })
  }

  function scanComment(): void {
    // called at '/'
    if (source[i + 1] === '/') {
      while (i < len && source[i] !== '\n') advance()
      return
    }
    // block comment
    advance()
    advance()
    while (i < len && !(source[i] === '*' && source[i + 1] === '/')) advance()
    if (i < len) {
      advance()
      advance()
    }
  }

  function scanRegex(): void {
    // called at '/'
    advance()
    let inClass = false
    while (i < len) {
      const c = source[i]
      if (c === '\\') {
        advance()
        if (i < len) advance()
        continue
      }
      if (c === '\n') return
      if (c === '[') inClass = true
      else if (c === ']') inClass = false
      else if (c === '/' && !inClass) {
        advance()
        break
      }
      advance()
    }
    while (i < len && /[a-z]/i.test(source[i])) advance()
  }

  function scanQuoted(quote: string): void {
    const hitLine = line
    advance() // opening quote
    let text = ''
    while (i < len) {
      const c = source[i]
      if (c === '\\') {
        text += c
        advance()
        if (i < len) {
          text += source[i]
          advance()
        }
        continue
      }
      if (c === quote) {
        advance()
        break
      }
      if (c === '\n') break
      text += c
      advance()
    }
    pushHit(hitLine, text)
  }

  function scanTemplate(): void {
    const hitLine = line
    advance() // opening backtick
    let raw = ''
    let rawCjkLine: number | null = null
    while (i < len) {
      const c = source[i]
      if (c === '\\') {
        const before = line
        advance()
        if (i < len) {
          raw += source[i]
          if (rawCjkLine === null && CJK_RE.test(source[i])) rawCjkLine = before
          advance()
        }
        continue
      }
      if (c === '`') {
        advance()
        break
      }
      if (c === '$' && source[i + 1] === '{') {
        advance()
        advance()
        scanCode(true)
        continue
      }
      if (rawCjkLine === null && CJK_RE.test(c)) rawCjkLine = line
      raw += c
      advance()
    }
    if (rawCjkLine !== null) pushHit(rawCjkLine, raw)
    // 如果整段模板开头就含 CJK 但 rawCjkLine 未设（仅含空白?）兜底用 hitLine
    void hitLine
  }

  function scanCode(stopAtTemplateExprBrace: boolean): void {
    let braceDepth = 0
    while (i < len) {
      const c = source[i]
      const n = source[i + 1]
      if (c === '/' && n === '/') {
        scanComment()
        continue
      }
      if (c === '/' && n === '*') {
        scanComment()
        continue
      }
      if (c === '/' && isRegexStartAt(i)) {
        scanRegex()
        continue
      }
      if (c === "'" || c === '"') {
        // JSX 文本里的 don't / it's：前一个字符是字母数字时不当字符串起点
        const prev = i > 0 ? source[i - 1] : ''
        if (c === "'" && /[A-Za-z0-9]/.test(prev)) {
          advance()
          continue
        }
        scanQuoted(c)
        continue
      }
      if (c === '`') {
        scanTemplate()
        continue
      }
      if (stopAtTemplateExprBrace) {
        if (c === '{') braceDepth += 1
        else if (c === '}') {
          if (braceDepth === 0) {
            advance()
            return
          }
          braceDepth -= 1
        }
      }
      advance()
    }
  }

  scanCode(false)
  return hits
}

function walkSourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walkSourceFiles(full))
    else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) out.push(full)
  }
  return out.sort()
}

describe('hardcoded-cjk scanner — self-tests', () => {
  it('finds CJK only in string literals and template strings, not comments or identifiers', () => {
    const source = `
      // 注释里的中文不算
      /* 块注释里的中文也不算 */
      const code = some中文标识符
      const a = '单引号中文'
      const b = "双引号中文"
      const c = \`模板中文 \${/* 表达式注释中文 */ 1 + 2}\`
    `
    const hits = scanSourceForCjk(source)
    expect(hits.map((h) => h.text)).toEqual(['单引号中文', '双引号中文', '模板中文 '])
    expect(hits.map((h) => h.line)).toEqual([5, 6, 7])
  })

  it('does not treat regex literals or JSX apostrophes as string starts', () => {
    const source = `
      const re = /中文'/
      const jsx = <p>it's fine</p>
    `
    expect(scanSourceForCjk(source)).toEqual([])
  })
})

describe('hardcoded-cjk gate — src baseline', () => {
  const root = process.cwd()
  const srcDir = join(root, 'src')

  it('new string literals with CJK are blocked unless the file is in the baseline whitelist', () => {
    const failures: string[] = []
    for (const file of walkSourceFiles(srcDir)) {
      const rel = relative(root, file).split(sep).join('/')
      if (CJK_EXEMPT_FILES.has(rel) || CJK_EXEMPT_PREFIXES.some((prefix) => rel.startsWith(prefix))) {
        continue
      }
      const hits = scanSourceForCjk(readFileSync(file, 'utf8'))
      if (hits.length === 0) continue
      if (rel in CJK_BASELINE_WHITELIST) continue
      for (const hit of hits.slice(0, 5)) {
        failures.push(`${rel}:${hit.line}  硬编码中文「${hit.text}」——请走 i18n 词典或加入白名单说明理由`)
      }
      if (hits.length > 5) failures.push(`${rel}  ... 另有 ${hits.length - 5} 处`)
    }
    expect(failures).toEqual([])
  })

  it('every whitelist entry has a non-empty reason', () => {
    const empty = Object.entries(CJK_BASELINE_WHITELIST).filter(([, reason]) => reason.trim().length === 0)
    expect(empty).toEqual([])
  })
})
