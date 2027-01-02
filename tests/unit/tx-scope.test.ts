import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * A1 · 事务作用域静态自检（零新依赖，纯 Node）。
 *
 * Dexie 的 rw 事务只能访问 scope 声明的表；漏声明会在运行时抛
 * NotFoundError（H1 类缺陷）。这里用正则 + 括号配对扫描
 * `src/services/**.ts` 中每个 `db.transaction(...)`，收集回调体内所有
 * `db.<table>` 访问并断言 scope 覆盖它们。
 *
 * 白名单单点维护：目前只允许 `health.ts` 的动态 `db.table(issue.table)`。
 * 新增动态表访问必须在此说明理由，否则门禁失败。
 */
const DYNAMIC_TABLE_ALLOWLIST: Record<string, string> = {
  'src/services/health.ts': 'repairHealthIssue 按 HealthIssue.table 动态选择孤儿行所在表修复',
}

const NON_TABLE_NAMES = new Set([
  'transaction',
  'table',
  'tables',
  'close',
  'name',
  'version',
  'stores',
  'open',
  'delete',
  'backendDB',
  'dynamicallyOpened',
])

type SourceArg = { text: string; start: number }

export interface TxViolation {
  file: string
  line: number
  table?: string
  message: string
}

export interface TxRecord {
  file: string
  line: number
  scope: string[]
  accessed: string[]
  dynamicScope: boolean
  dynamicBody: boolean
}

export interface TxAnalysis {
  transactions: TxRecord[]
  violations: TxViolation[]
}

function lineOf(source: string, index: number): number {
  let line = 1
  for (let i = 0; i < index && i < source.length; i += 1) {
    if (source[i] === '\n') line += 1
  }
  return line
}

/** 把注释替换成空格（保留换行与字符位置），字符串/模板保持原样。 */
function stripComments(source: string): string {
  let out = ''
  let i = 0
  while (i < source.length) {
    const c = source[i]
    const n = source[i + 1]
    if (c === '/' && n === '/') {
      while (i < source.length && source[i] !== '\n') {
        out += ' '
        i += 1
      }
      continue
    }
    if (c === '/' && n === '*') {
      out += '  '
      i += 2
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        out += source[i] === '\n' ? '\n' : ' '
        i += 1
      }
      if (i < source.length) {
        out += '  '
        i += 2
      }
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      const quote = c
      out += c
      i += 1
      while (i < source.length) {
        if (source[i] === '\\') {
          out += source[i] + (source[i + 1] ?? '')
          i += 2
          continue
        }
        out += source[i]
        if (source[i] === quote) {
          i += 1
          break
        }
        i += 1
      }
      continue
    }
    out += c
    i += 1
  }
  return out
}

function skipQuoted(source: string, start: number): number {
  const quote = source[start]
  let i = start + 1
  while (i < source.length) {
    if (source[i] === '\\') {
      i += 2
      continue
    }
    if (source[i] === quote) return i + 1
    i += 1
  }
  return i
}

function isRegexStart(source: string, slashIndex: number): boolean {
  const before = source.slice(0, slashIndex).trimEnd()
  if (before.length === 0) return true
  if (/[([{,;:=!&|?+\-*%~^<>]$/.test(before)) return true
  return /(?:^|[^\w$])(?:return|case|throw|else|do|typeof|void|delete|in|of|yield|await|new)$/.test(
    before,
  )
}

function skipRegex(source: string, start: number): number {
  let i = start + 1
  let inClass = false
  while (i < source.length) {
    const c = source[i]
    if (c === '\\') {
      i += 2
      continue
    }
    if (c === '\n') return i
    if (c === '[') inClass = true
    else if (c === ']') inClass = false
    else if (c === '/' && !inClass) {
      i += 1
      break
    }
    i += 1
  }
  while (i < source.length && /[a-z]/i.test(source[i])) i += 1
  return i
}

/** 括号配对（跳过字符串/模板/注释/正则里的括号）。 */
function findMatching(source: string, openIndex: number): number {
  const open = source[openIndex]
  const close = open === '(' ? ')' : open === '[' ? ']' : '}'
  let depth = 0
  let i = openIndex
  while (i < source.length) {
    const c = source[i]
    const n = source[i + 1]
    if (c === '/' && n === '/') {
      while (i < source.length && source[i] !== '\n') i += 1
      continue
    }
    if (c === '/' && n === '*') {
      i += 2
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1
      i += 2
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      i = skipQuoted(source, i)
      continue
    }
    if (c === '/' && isRegexStart(source, i)) {
      i = skipRegex(source, i)
      continue
    }
    if (c === open) depth += 1
    else if (c === close) {
      depth -= 1
      if (depth === 0) return i
    }
    i += 1
  }
  return -1
}

/** 顶层逗号切分调用实参，保留各参数在源串里的偏移。 */
function splitTopLevel(source: string, start: number, end: number): SourceArg[] {
  const args: SourceArg[] = []
  let argStart = start
  let round = 0
  let square = 0
  let curly = 0
  let i = start
  while (i < end) {
    const c = source[i]
    const n = source[i + 1]
    if (c === '/' && n === '/') {
      while (i < end && source[i] !== '\n') i += 1
      continue
    }
    if (c === '/' && n === '*') {
      i += 2
      while (i < end && !(source[i] === '*' && source[i + 1] === '/')) i += 1
      i += 2
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      i = skipQuoted(source, i)
      continue
    }
    if (c === '/' && isRegexStart(source, i)) {
      i = skipRegex(source, i)
      continue
    }
    if (c === '(') round += 1
    else if (c === ')') round -= 1
    else if (c === '[') square += 1
    else if (c === ']') square -= 1
    else if (c === '{') curly += 1
    else if (c === '}') curly -= 1
    else if (c === ',' && round === 0 && square === 0 && curly === 0) {
      args.push({ text: source.slice(argStart, i), start: argStart })
      argStart = i + 1
    }
    i += 1
  }
  if (argStart < end) args.push({ text: source.slice(argStart, end), start: argStart })
  return args
}

/** 收集文件内 `const NAME = [...]`，供 scope 里的 `...NAME` 解析。 */
function collectConstArrays(source: string): Map<string, string[]> {
  const map = new Map<string, string[]>()
  const re = /\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*\[/g
  let match: RegExpExecArray | null
  while ((match = re.exec(source)) !== null) {
    const open = match.index + match[0].length - 1
    const close = findMatching(source, open)
    if (close === -1) continue
    const content = source.slice(open + 1, close)
    const list = map.get(match[1]) ?? []
    list.push(content)
    map.set(match[1], list)
  }
  return map
}

interface ScopeResolution {
  tables: Set<string>
  dynamic: boolean
  unresolved: string[]
}

function resolveArrayElements(
  content: string,
  constants: Map<string, string[]>,
  out: ScopeResolution,
  seen: Set<string>,
): void {
  // 直接复用带偏移的切分器：把数组内容当成从 0 开始的片段
  const elements = splitTopLevel(content, 0, content.length)
  for (const element of elements) {
    const text = element.text.trim()
    if (!text) continue
    resolveScopeExpr(text, constants, out, seen)
  }
}

function resolveIdentifier(
  name: string,
  constants: Map<string, string[]>,
  out: ScopeResolution,
  seen: Set<string>,
): boolean {
  if (seen.has(name)) return true
  const contents = constants.get(name)
  if (!contents) return false
  seen.add(name)
  for (const content of contents) resolveArrayElements(content, constants, out, seen)
  seen.delete(name)
  return true
}

function resolveScopeExpr(
  raw: string,
  constants: Map<string, string[]>,
  out: ScopeResolution,
  seen: Set<string>,
): void {
  let text = raw.trim()
  if (!text) return
  text = text.replace(/\s+as\s+const\s*$/g, '').trim()
  if (text.startsWith('[')) {
    const close = findMatching(text, 0)
    if (close === text.length - 1) {
      resolveArrayElements(text.slice(1, close), constants, out, seen)
      return
    }
  }
  if (text.startsWith('...')) {
    const rest = text.slice(3).trim()
    if (/^[A-Za-z_$][\w$]*$/.test(rest)) {
      if (!resolveIdentifier(rest, constants, out, seen)) out.unresolved.push(text)
      return
    }
    resolveScopeExpr(rest, constants, out, seen)
    return
  }
  const literalTable = /^db\s*\.\s*table\s*\(\s*(['"])([A-Za-z_$][\w$]*)\1\s*\)$/.exec(text)
  if (literalTable) {
    out.tables.add(literalTable[2])
    return
  }
  if (/^db\s*\.\s*table\s*\(/.test(text)) {
    out.dynamic = true
    return
  }
  const dbProp = /^db\s*\.\s*([A-Za-z_$][\w$]*)$/.exec(text)
  if (dbProp) {
    if (!NON_TABLE_NAMES.has(dbProp[1])) out.tables.add(dbProp[1])
    return
  }
  if (/^[A-Za-z_$][\w$]*$/.test(text)) {
    if (!resolveIdentifier(text, constants, out, seen)) out.unresolved.push(text)
    return
  }
  out.unresolved.push(text)
}

/** 把字符串与注释内容替换为空格（保留换行），用于扫描回调体里的代码引用。 */
function maskStringsAndComments(source: string): string {
  let out = ''
  let i = 0
  while (i < source.length) {
    const c = source[i]
    const n = source[i + 1]
    if (c === '/' && n === '/') {
      while (i < source.length && source[i] !== '\n') {
        out += ' '
        i += 1
      }
      continue
    }
    if (c === '/' && n === '*') {
      out += '  '
      i += 2
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        out += source[i] === '\n' ? '\n' : ' '
        i += 1
      }
      if (i < source.length) {
        out += '  '
        i += 2
      }
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      const end = skipQuoted(source, i)
      for (let j = i; j < end; j += 1) out += source[j] === '\n' ? '\n' : ' '
      i = end
      continue
    }
    out += c
    i += 1
  }
  return out
}

function callbackBody(callbackArg: SourceArg): { body: string; offset: number } {
  const text = callbackArg.text
  const brace = text.indexOf('{')
  const arrow = text.indexOf('=>')
  if (brace !== -1 && (arrow === -1 || brace > arrow)) {
    const close = findMatching(text, brace)
    if (close !== -1) {
      return { body: text.slice(brace + 1, close), offset: callbackArg.start + brace + 1 }
    }
  }
  if (arrow !== -1) {
    return { body: text.slice(arrow + 2), offset: callbackArg.start + arrow + 2 }
  }
  return { body: text, offset: callbackArg.start }
}

function analyzeTransactionCall(
  file: string,
  source: string,
  match: RegExpExecArray,
  constants: Map<string, string[]>,
  allowlist: Record<string, string>,
): { record: TxRecord; violations: TxViolation[] } {
  const open = match.index + match[0].length - 1
  const close = findMatching(source, open)
  const callLine = lineOf(source, match.index)
  const violations: TxViolation[] = []
  const emptyRecord: TxRecord = {
    file,
    line: callLine,
    scope: [],
    accessed: [],
    dynamicScope: false,
    dynamicBody: false,
  }
  if (close === -1) {
    violations.push({ file, line: callLine, message: 'db.transaction 调用缺少闭合括号，无法分析' })
    return { record: emptyRecord, violations }
  }
  const args = splitTopLevel(source, open + 1, close)
  if (args.length < 3) {
    violations.push({ file, line: callLine, message: `db.transaction 参数不足（${args.length}），无法分析` })
    return { record: emptyRecord, violations }
  }
  const scopeRes: ScopeResolution = { tables: new Set(), dynamic: false, unresolved: [] }
  resolveScopeExpr(args[1].text, constants, scopeRes, new Set())
  const resolved = { ...scopeRes, tables: new Set(scopeRes.tables) }

  const bodyInfo = callbackBody(args[2])
  const bodyStripped = stripComments(bodyInfo.body)
  const accessed = new Set<string>()
  let dynamicBody = false

  // db.table('literal') vs 动态 db.table(issue.table)
  const tableCallRe = /\bdb\s*\.\s*table\s*\(/g
  let tableCall: RegExpExecArray | null
  while ((tableCall = tableCallRe.exec(bodyStripped)) !== null) {
    const parenOpen = tableCall.index + tableCall[0].length - 1
    const parenClose = findMatching(bodyStripped, parenOpen)
    if (parenClose === -1) continue
    const inner = bodyStripped.slice(parenOpen + 1, parenClose).trim()
    const literal = /^(['"])([A-Za-z_$][\w$]*)\1$/.exec(inner)
    if (literal) accessed.add(literal[2])
    else dynamicBody = true
  }

  const masked = maskStringsAndComments(bodyInfo.body)
  const dbPropRe = /\bdb\s*\.\s*([A-Za-z_$][\w$]*)/g
  let dbProp: RegExpExecArray | null
  while ((dbProp = dbPropRe.exec(masked)) !== null) {
    const name = dbProp[1]
    if (NON_TABLE_NAMES.has(name)) continue
    accessed.add(name)
  }

  const record: TxRecord = {
    file,
    line: callLine,
    scope: [...resolved.tables].sort(),
    accessed: [...accessed].sort(),
    dynamicScope: resolved.dynamic,
    dynamicBody,
  }

  for (const missing of [...accessed].sort()) {
    if (!resolved.tables.has(missing)) {
      violations.push({
        file,
        line: callLine,
        table: missing,
        message: `事务作用域缺少表 ${missing}（scope: [${[...resolved.tables].sort().join(', ')}]）`,
      })
    }
  }
  if (resolved.unresolved.length > 0) {
    violations.push({
      file,
      line: callLine,
      message: `无法解析事务表作用域：${resolved.unresolved.join(' / ')}`,
    })
  }
  if ((resolved.dynamic || dynamicBody) && !(file in allowlist)) {
    violations.push({
      file,
      line: callLine,
      message: '事务中出现动态表访问 db.table(...)，未在 DYNAMIC_TABLE_ALLOWLIST 中豁免',
    })
  }
  // 让位置偏移变量被类型系统保留（callbackBody offset 目前只用于未来扩展诊断）
  void bodyInfo.offset
  return { record, violations }
}

/**
 * 对单份源码执行事务作用域分析；导出供自测直接喂入临时源码字符串。
 */
export function analyzeSource(
  file: string,
  source: string,
  allowlist: Record<string, string> = DYNAMIC_TABLE_ALLOWLIST,
): TxAnalysis {
  const stripped = stripComments(source)
  const constants = collectConstArrays(stripped)
  const transactions: TxRecord[] = []
  const violations: TxViolation[] = []
  const re = /\bdb\s*\.\s*transaction\s*\(/g
  let match: RegExpExecArray | null
  while ((match = re.exec(stripped)) !== null) {
    const result = analyzeTransactionCall(file, stripped, match, constants, allowlist)
    transactions.push(result.record)
    violations.push(...result.violations)
  }
  return { transactions, violations }
}

function listServiceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...listServiceFiles(full))
    else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
      out.push(full)
    }
  }
  return out.sort()
}

describe('tx-scope static analysis — parser self-tests', () => {
  it('catches a callback that reads a table missing from the scope', () => {
    const source = `
      async function bad() {
        return db.transaction('rw', [db.projects], async () => {
          await db.projects.get('p')
          await db.assumptions.toArray()
        })
      }
    `
    const result = analyzeSource('src/services/fake.ts', source)
    expect(result.transactions).toHaveLength(1)
    expect(result.violations).toHaveLength(1)
    expect(result.violations[0].table).toBe('assumptions')
  })

  it('resolves spread constants and single-table scopes', () => {
    const source = `
      const CHILD_TABLES = [db.projects, db.assumptions] as const
      async function ok() {
        return db.transaction('rw', [...CHILD_TABLES, db.decisions], async () => {
          await db.decisions.put({})
          await db.projects.get('p')
          await db.assumptions.get('a')
        })
      }
      async function single() {
        return db.transaction('rw', db.settings, async () => {
          await db.settings.get('app')
        })
      }
    `
    const result = analyzeSource('src/services/fake.ts', source)
    expect(result.transactions).toHaveLength(2)
    expect(result.violations).toEqual([])
    expect(result.transactions[0].scope).toEqual(['assumptions', 'decisions', 'projects'])
  })

  it('flags dynamic db.table access unless the file is allowlisted', () => {
    const source = `
      async function dynamic(name, id) {
        return db.transaction('rw', db.table(name), async () => {
          await db.table(name).delete(id)
        })
      }
    `
    expect(analyzeSource('src/services/fake.ts', source).violations.length).toBeGreaterThan(0)
    expect(
      analyzeSource('src/services/health.ts', source, { 'src/services/health.ts': 'test' }).violations,
    ).toEqual([])
  })

  it('ignores commented-out transaction code and strings containing db refs', () => {
    const source = `
      // db.transaction('rw', [db.projects], async () => { await db.assumptions.toArray() })
      async function ok() {
        return db.transaction('rw', db.projects, async () => {
          const label = 'db.assumptions'
          await db.projects.get(label)
        })
      }
    `
    const result = analyzeSource('src/services/fake.ts', source)
    expect(result.transactions).toHaveLength(1)
    expect(result.violations).toEqual([])
  })
})

describe('tx-scope static analysis — current services', () => {
  const root = process.cwd()
  const servicesDir = join(root, 'src', 'services')
  const files = listServiceFiles(servicesDir)

  it('finds every db.transaction call and all scopes cover their callback accesses', () => {
    expect(files.length).toBeGreaterThan(10)
    const allViolations: TxViolation[] = []
    const allTransactions: TxRecord[] = []
    for (const file of files) {
      const rel = relative(root, file).split(sep).join('/')
      const analysis = analyzeSource(rel, readFileSync(file, 'utf8'))
      allViolations.push(...analysis.violations)
      allTransactions.push(...analysis.transactions)
    }
    expect(allViolations).toEqual([])
    expect(allTransactions.length).toBeGreaterThan(20)
    // 当前只有 health.ts 使用动态 db.table(...)，且已在顶部白名单说明理由
    const dynamicFiles = [...new Set(allTransactions.filter((t) => t.dynamicScope || t.dynamicBody).map((t) => t.file))]
    expect(dynamicFiles.sort()).toEqual(['src/services/health.ts'])
  })
})
