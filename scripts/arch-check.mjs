#!/usr/bin/env node
/**
 * Architecture layering gate (B0).
 *
 * Scans src/**\/*.{ts,tsx}, resolves every internal import specifier (static,
 * type-only, re-export, dynamic import and require), checks the layer
 * allow-matrix and the hard rules, and compares against
 * scripts/arch-baseline.json. Unknown violations fail the run (exit 1);
 * baseline hits are reported but tolerated until their planned batch removes
 * them.
 *
 * Usage:
 *   node scripts/arch-check.mjs                   # check against the baseline
 *   node scripts/arch-check.mjs --verbose         # + layer matrix, all edges, SCC members
 *   node scripts/arch-check.mjs --write-baseline  # initialise the baseline (B0 only)
 *   node scripts/arch-check.mjs --prune-baseline  # drop baseline entries that no longer violate
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

const ROOT = process.cwd()
const SRC = join(ROOT, 'src')
const BASELINE_PATH = join(ROOT, 'scripts', 'arch-baseline.json')
const FLAGS = new Set(process.argv.slice(2))
const VERBOSE = FLAGS.has('--verbose')
const WRITE_BASELINE = FLAGS.has('--write-baseline')
const PRUNE_BASELINE = FLAGS.has('--prune-baseline')

const LAYERS = ['schemas', 'lib', 'domain', 'plugins', 'db', 'ai', 'services', 'app', 'ui', 'dev']
const ALLOWED = {
  schemas: ['schemas'],
  lib: ['schemas', 'lib'],
  domain: ['schemas', 'lib', 'domain'],
  // 插件内核只依赖契约/纯库（与 domain 并列，不访问 db/ai/react/dexie）。
  plugins: ['schemas', 'lib', 'domain', 'plugins'],
  db: ['schemas', 'lib', 'db'],
  ai: ['schemas', 'lib', 'ai'],
  services: ['schemas', 'lib', 'domain', 'plugins', 'db', 'ai', 'services'],
  app: ['schemas', 'lib', 'domain', 'plugins', 'db', 'services', 'app', 'ui', 'dev'],
  // ui → plugins 仅开放到 src/plugins/text.ts（硬规则见下）。
  ui: ['schemas', 'lib', 'domain', 'services', 'ui'],
  dev: ['schemas', 'lib', 'domain', 'services', 'ui', 'dev'],
}
const EXTERNAL_CHECKS = new Set(['dexie', 'dexie-react-hooks', 'react', 'react-dom'])
/** 插件内核唯一允许的外部包（L0 契约也是 zod）。 */
const PLUGIN_EXTERNAL_ALLOW = new Set(['zod'])
/** Registered exceptions that never enter the baseline and must not move. */
const REACT_EXCEPTIONS = new Set(['src/lib/i18n/index.ts', 'src/lib/theme.ts', 'src/lib/pointer-glow.ts'])

const toPosix = (p) => p.split('\\').join('/')
const rel = (p) => toPosix(relative(ROOT, p))

function collectFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) collectFiles(full, out)
    else if (/\.tsx?$/.test(entry.name)) out.push(full)
  }
  return out
}

function layerOf(relPath) {
  const match = /^src\/([^/]+)\//.exec(relPath)
  if (!match) return 'other'
  const segment = match[1]
  if (segment === 'pages' || segment === 'components') return 'ui'
  return LAYERS.includes(segment) ? segment : 'other'
}

/** Remove // and /* *\/ comments while leaving string and template literals intact. */
function stripComments(code) {
  let out = ''
  let i = 0
  const n = code.length
  let quote = null
  while (i < n) {
    const ch = code[i]
    const next = code[i + 1]
    if (quote) {
      out += ch
      if (ch === '\\' && i + 1 < n) {
        out += code[i + 1]
        i += 2
        continue
      }
      if (ch === quote) quote = null
      i += 1
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch
      out += ch
      i += 1
      continue
    }
    if (ch === '/' && next === '/') {
      while (i < n && code[i] !== '\n') i += 1
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i < n && !(code[i] === '*' && code[i + 1] === '/')) i += 1
      i += 2
      continue
    }
    out += ch
    i += 1
  }
  return out
}

function extractSpecs(source) {
  const text = stripComments(source)
  const specs = new Set()
  const patterns = [
    /\bimport\s+(?:type\s+)?(?:[\w$\s{},*]+?\bfrom\s*)?['"]([^'"\n]+)['"]/g,
    /\bexport\s+(?:type\s+)?(?:\*(?:\s+as\s+[\w$]+)?|\{[^}]*\})\s*from\s*['"]([^'"\n]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"\n]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"\n]+)['"]\s*\)/g,
  ]
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) specs.add(match[1])
  }
  return specs
}

/** Resolve an @/ or relative specifier to a repo-relative file path, or null when unresolved. */
function resolveInternal(fromRel, spec) {
  const base = spec.startsWith('@/')
    ? join(ROOT, 'src', spec.slice(2))
    : resolve(dirname(join(ROOT, fromRel)), spec)
  const candidates = [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return rel(candidate)
  }
  return null
}

const files = collectFiles(SRC).map(rel).sort()
const unresolved = []
/** @type {Map<string, { from: string, to: string, rules: string[] }>} */
const internalEdges = new Map()
/** @type {Map<string, { from: string, spec: string, rule: string }>} */
const externalViolations = new Map()
const layerMatrix = new Map()
let edgeCount = 0

for (const fromRel of files) {
  if (fromRel === 'src/main.tsx') continue
  if (layerOf(fromRel) === 'other') continue
  const text = readFileSync(join(ROOT, fromRel), 'utf8')
  for (const spec of extractSpecs(text)) {
    if (spec.startsWith('@/') || spec.startsWith('.')) {
      const toRel = resolveInternal(fromRel, spec)
      if (!toRel) {
        unresolved.push(`${spec} ← ${fromRel}`)
        continue
      }
      if (layerOf(toRel) === 'other') continue
      const key = `${fromRel} -> ${toRel}`
      if (!internalEdges.has(key)) {
        const fromLayer = layerOf(fromRel)
        const toLayer = layerOf(toRel)
        const rules = []
        // B2: `src/app/hooks/**` is the sanctioned bridge the UI consumes for
        // Dexie live queries (the only dexie-react-hooks location outside db).
        // UI/dev may import hooks; every other `src/app/**` stays app-only.
        const hooksBridge = toRel.startsWith('src/app/hooks/') && (fromLayer === 'ui' || fromLayer === 'dev')
        const pluginTextBridge = toLayer === 'plugins' && fromLayer === 'ui' && toRel === 'src/plugins/text.ts'
        if (!ALLOWED[fromLayer].includes(toLayer) && !hooksBridge && !pluginTextBridge) {
          rules.push(`matrix(${fromLayer}→${toLayer})`)
        }
        if (toLayer === 'plugins' && fromLayer === 'ui' && toRel !== 'src/plugins/text.ts') {
          rules.push('hard:ui-plugin-text-only')
        }
        if (toRel.startsWith('src/app/') && !fromRel.startsWith('src/app/') && !hooksBridge) rules.push('hard:app-only-self')
        if (toRel.startsWith('src/lib/i18n/dictionaries/') && !fromRel.startsWith('src/lib/i18n/')) {
          rules.push('hard:i18n-dictionary')
        }
        if (toRel.startsWith('src/pages/') && /^src\/(components|services|db|ai)\//.test(fromRel)) {
          rules.push('hard:no-pages-from-lower')
        }
        internalEdges.set(key, { from: fromRel, to: toRel, rules })
        edgeCount += 1
        const bucket = `${fromLayer}→${toLayer}`
        layerMatrix.set(bucket, (layerMatrix.get(bucket) ?? 0) + 1)
      }
    } else {
      if (fromRel.startsWith('src/plugins/') && !PLUGIN_EXTERNAL_ALLOW.has(spec)) {
        externalViolations.set(`${fromRel} -> ${spec}`, {
          from: fromRel,
          spec,
          rule: 'hard:plugins-external',
        })
      }
      if (!EXTERNAL_CHECKS.has(spec)) continue
      let rule = null
      if (spec === 'dexie' || spec === 'dexie-react-hooks') {
        if (!fromRel.startsWith('src/db/') && !fromRel.startsWith('src/app/hooks/')) rule = 'hard:dexie-location'
      } else if (spec === 'react' || spec === 'react-dom') {
        if (!/^src\/(app|pages|components|dev)\//.test(fromRel) && !REACT_EXCEPTIONS.has(fromRel)) {
          rule = 'hard:react-location'
        }
      }
      if (rule) externalViolations.set(`${fromRel} -> ${spec}`, { from: fromRel, spec, rule })
    }
  }
}

if (unresolved.length > 0) {
  for (const line of unresolved) console.error(`UNRESOLVED ${line}`)
  process.exit(1)
}

/** All current violations keyed exactly as in the baseline. */
const violations = new Map()
for (const [key, edge] of internalEdges) {
  if (edge.rules.length > 0) violations.set(key, { rules: edge.rules, plan: planFor(key) })
}
for (const [key, ext] of externalViolations) violations.set(key, { rules: [ext.rule], plan: planFor(key) })

function planFor(key) {
  const [from, to] = key.split(' -> ')
  if (to.startsWith('src/lib/i18n/dictionaries/')) return 'B5'
  if (from.startsWith('src/ai/')) return 'B1'
  if (to === 'dexie-react-hooks') return 'B2'
  if (to === 'src/db/quota.ts') return 'B6'
  if (to.startsWith('src/db/') || to.startsWith('src/ai/')) return 'B2'
  if (to.startsWith('src/app/') || to.startsWith('src/pages/')) return 'B3'
  return 'keep'
}

/** Tarjan SCC over the internal graph (type-only edges included); count SCCs with size > 1. */
function computeSccs() {
  const adjacency = new Map()
  for (const edge of internalEdges.values()) {
    if (!adjacency.has(edge.from)) adjacency.set(edge.from, [])
    adjacency.get(edge.from).push(edge.to)
  }
  const index = new Map()
  const low = new Map()
  const onStack = new Set()
  const stack = []
  const groups = []
  let counter = 0
  const strongConnect = (node) => {
    index.set(node, counter)
    low.set(node, counter)
    counter += 1
    stack.push(node)
    onStack.add(node)
    for (const next of adjacency.get(node) ?? []) {
      if (!index.has(next)) {
        strongConnect(next)
        low.set(node, Math.min(low.get(node), low.get(next)))
      } else if (onStack.has(next)) {
        low.set(node, Math.min(low.get(node), index.get(next)))
      }
    }
    if (low.get(node) === index.get(node)) {
      const group = []
      let member
      do {
        member = stack.pop()
        onStack.delete(member)
        group.push(member)
      } while (member !== node)
      if (group.length > 1) groups.push(group.sort())
    }
  }
  for (const node of adjacency.keys()) {
    if (!index.has(node)) strongConnect(node)
  }
  return groups.sort((a, b) => a[0].localeCompare(b[0]))
}

function readBaseline() {
  if (!existsSync(BASELINE_PATH)) return {}
  return JSON.parse(readFileSync(BASELINE_PATH, 'utf8'))
}

function writeBaseline(map) {
  const sorted = Object.fromEntries(Object.entries(map).sort(([a], [b]) => a.localeCompare(b)))
  writeFileSync(BASELINE_PATH, `${JSON.stringify(sorted, null, 2)}\n`, 'utf8')
}

if (WRITE_BASELINE) {
  const map = {}
  for (const [key, info] of [...violations].sort(([a], [b]) => a.localeCompare(b))) map[key] = info.plan
  writeBaseline(map)
  console.log(`baseline written: ${Object.keys(map).length} entries → scripts/arch-baseline.json`)
  process.exit(0)
}

let baseline = readBaseline()
if (PRUNE_BASELINE) {
  const kept = {}
  let removed = 0
  for (const [key, tag] of Object.entries(baseline)) {
    if (violations.has(key)) kept[key] = tag
    else removed += 1
  }
  writeBaseline(kept)
  baseline = kept
  console.log(`baseline pruned: removed ${removed}, kept ${Object.keys(kept).length}`)
}

const sccs = computeSccs()
const newViolations = []
let baselineHits = 0

for (const [key, info] of [...violations].sort(([a], [b]) => a.localeCompare(b))) {
  if (Object.prototype.hasOwnProperty.call(baseline, key)) {
    baselineHits += 1
    console.log(`[baseline] ${key}  (${info.rules.join(', ')}; plan=${baseline[key]})`)
  } else {
    newViolations.push(key)
    console.error(`[NEW] ${key}  (${info.rules.join(', ')})`)
  }
}

if (VERBOSE) {
  console.log('--- layer matrix (from → to: edges) ---')
  for (const [bucket, count] of [...layerMatrix].sort(([a], [b]) => a.localeCompare(b))) {
    console.log(`  ${bucket}: ${count}`)
  }
  console.log('--- edges ---')
  for (const key of [...internalEdges.keys()].sort()) console.log(`  ${key}`)
  console.log('--- SCC (>1) ---')
  for (const group of sccs) console.log(`  [${group.length}] ${group.join(', ')}`)
}

console.log(
  `layers=${LAYERS.length} edges=${edgeCount} violations=new ${newViolations.length} baseline ${baselineHits} scc=${sccs.length}`,
)
if (newViolations.length > 0) process.exit(1)
