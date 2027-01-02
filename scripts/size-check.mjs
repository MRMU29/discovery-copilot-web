#!/usr/bin/env node
/**
 * First-screen size gate（首屏体积门禁）. Run via `pnpm size:check` right after
 * `pnpm build`; wired into CI after the build step.
 *
 * What is measured (same口径 as the 2027-01-01 first-screen audit):
 *   every local asset `dist/index.html` makes the browser fetch before first
 *   paint — the entry `<script type="module" src>`, every
 *   `<link rel="modulepreload" href>`, every `<link rel="stylesheet" href>`,
 *   and every local `url(...)` referenced from those stylesheets or inline
 *   `<style>` blocks (including `@font-face` src fonts). Each file is gzipped
 *   with node:zlib `gzipSync` (default level) and the byte lengths are summed;
 *   1 KB = 1024 bytes.
 *
 * Auxiliary first-paint assets — classic blocking scripts (`/theme-init.js`)
 * and `<link rel="icon">` — used to sit outside the budget entirely. They now
 * have their own explicit small budget (4 KB each) so they cannot grow into a
 * bypass; a file already covered by an auxiliary budget is not double-counted
 * in the main table.
 *
 * Budget: 260 KB = 266240 bytes (the historical first-screen target). Exceeding
 * it exits 1 so a regression cannot slip past CI; lowering it needs a new
 * measured baseline, raising it needs the same kind of justification.
 *
 * No dependencies: node built-ins only.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join, posix, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'

export const BYTES_PER_KB = 1024
export const BUDGET_KB = 260
export const BUDGET_BYTES = BUDGET_KB * BYTES_PER_KB
export const AUX_BUDGET_KB = 4
export const AUX_BUDGET_BYTES = AUX_BUDGET_KB * BYTES_PER_KB

const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i

/** Reads attributes off the inside of a `<script …>` / `<link …>` tag. */
function parseAttrs(body) {
  const attrs = {}
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let match
  while ((match = re.exec(body)) !== null) {
    attrs[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? ''
  }
  return attrs
}

/**
 * Pure: extracts the local first-screen references from an HTML document.
 * Only the three kinds above count; external URLs are ignored.
 *
 * @param {string} html
 * @returns {{ kind: 'entry' | 'modulepreload' | 'stylesheet', href: string }[]}
 */
export function parseFirstScreenRefs(html) {
  const refs = []
  const seen = new Set()
  const add = (kind, href) => {
    if (!href || EXTERNAL.test(href)) return
    const key = `${kind}\u0000${href}`
    if (seen.has(key)) return
    seen.add(key)
    refs.push({ kind, href })
  }
  const tagRe = /<(script|link)\b([^>]*)>/gi
  let match
  while ((match = tagRe.exec(html)) !== null) {
    const tag = match[1].toLowerCase()
    const attrs = parseAttrs(match[2])
    if (tag === 'script') {
      if ((attrs.type ?? '').toLowerCase() === 'module' && attrs.src) add('entry', attrs.src)
      continue
    }
    const rel = (attrs.rel ?? '').toLowerCase().split(/\s+/)
    if (rel.includes('modulepreload') && attrs.href) add('modulepreload', attrs.href)
    if (rel.includes('stylesheet') && attrs.href) add('stylesheet', attrs.href)
  }
  return refs
}

/**
 * Pure: extracts auxiliary first-paint references that have their own small
 * budgets: `<link rel="icon">` and classic (non-module) external scripts such
 * as `/theme-init.js`. Module scripts are the entry kind above.
 *
 * @param {string} html
 * @returns {{ kind: 'icon' | 'theme-init' | 'classic-script', href: string }[]}
 */
export function parseAuxiliaryRefs(html) {
  const refs = []
  const seen = new Set()
  const add = (kind, href) => {
    if (!href || EXTERNAL.test(href)) return
    const key = `${kind}\u0000${href}`
    if (seen.has(key)) return
    seen.add(key)
    refs.push({ kind, href })
  }
  const tagRe = /<(script|link)\b([^>]*)>/gi
  let match
  while ((match = tagRe.exec(html)) !== null) {
    const tag = match[1].toLowerCase()
    const attrs = parseAttrs(match[2])
    if (tag === 'script') {
      const type = (attrs.type ?? '').toLowerCase()
      if (!attrs.src || type === 'module') continue
      const isThemeInit = /(?:^|\/)theme-init\.js(?:[?#]|$)/i.test(attrs.src)
      add(isThemeInit ? 'theme-init' : 'classic-script', attrs.src)
      continue
    }
    const rel = (attrs.rel ?? '').toLowerCase().split(/\s+/)
    if (rel.includes('icon') && attrs.href) add('icon', attrs.href)
  }
  return refs
}

/**
 * Pure-ish: maps an href from index.html to the built file in `distDir`.
 * Handles both `/assets/x.js` and a non-root `base` such as
 * `/discovery-copilot/assets/x.js` (PAGES_BASE_PATH).
 *
 * @param {string} distDir
 * @param {string} href
 * @returns {string | null}
 */
export function resolveAssetFile(distDir, href) {
  const clean = href.split(/[?#]/)[0]
  let decoded
  try {
    decoded = decodeURIComponent(clean)
  } catch {
    decoded = clean
  }
  const relative = decoded.replace(/^\.?\//, '')
  const direct = join(distDir, relative)
  if (existsSync(direct)) return direct
  // Non-root base: drop everything before the `assets/` segment.
  const marker = decoded.lastIndexOf('/assets/')
  if (marker >= 0) {
    const underAssets = join(distDir, decoded.slice(marker + 1))
    if (existsSync(underAssets)) return underAssets
  }
  return null
}

/** Resolves a CSS `url(...)` target against the stylesheet (or document) URL. */
function resolveCssHref(ref, stylesheetHref) {
  const cleanRef = ref.trim()
  if (!cleanRef || EXTERNAL.test(cleanRef)) return null
  if (cleanRef.startsWith('/')) return posix.normalize(cleanRef)
  const basePath = (stylesheetHref ?? '/').split(/[?#]/)[0]
  const baseDir = basePath.endsWith('/') ? basePath : posix.dirname(basePath)
  return posix.normalize(posix.join(baseDir, cleanRef))
}

/**
 * Pure: extracts local `url(...)` targets from a stylesheet body, including
 * `@font-face` src fonts. Comments are ignored; `data:` / `http:` / `//` and
 * fragment-only URLs are skipped. Targets are resolved to root-relative hrefs
 * against `stylesheetHref` (or `/` for inline `<style>` blocks).
 *
 * @param {string} css
 * @param {string} [stylesheetHref]
 * @returns {{ href: string, fontFace: boolean }[]}
 */
export function parseStylesheetAssetRefs(css, stylesheetHref = '/') {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, ' ')
  const fontFaces = []
  const fontRe = /@font-face\s*\{[^}]*\}/gi
  let fontMatch
  while ((fontMatch = fontRe.exec(withoutComments)) !== null) {
    fontFaces.push([fontMatch.index, fontMatch.index + fontMatch[0].length])
  }
  const refs = []
  const seen = new Set()
  const urlRe = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi
  let match
  while ((match = urlRe.exec(withoutComments)) !== null) {
    const raw = match[1] ?? match[2] ?? match[3] ?? ''
    const href = resolveCssHref(raw, stylesheetHref)
    if (!href || seen.has(href)) continue
    seen.add(href)
    const fontFace = fontFaces.some(([start, end]) => match.index >= start && match.index < end)
    refs.push({ href, fontFace })
  }
  return refs
}

/** Pure-ish: CSS `url(...)` references inside inline `<style>` blocks. */
export function parseInlineStyleRefs(html) {
  const refs = []
  const seen = new Set()
  const styleRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi
  let match
  while ((match = styleRe.exec(html)) !== null) {
    for (const ref of parseStylesheetAssetRefs(match[1], '/')) {
      if (seen.has(ref.href)) continue
      seen.add(ref.href)
      refs.push(ref)
    }
  }
  return refs
}

/**
 * Measures the first-screen payload of a build directory.
 *
 * @param {{ distDir: string, budgetBytes?: number, auxBudgetBytes?: number }} options
 * @returns {{
 *   ok: boolean,
 *   indexHtml: string,
 *   budgetBytes: number,
 *   auxBudgetBytes: number,
 *   totalBytes: number,
 *   entries: { kind: string, href: string, file: string, rawBytes: number, gzipBytes: number }[],
 *   auxiliary: { kind: string, href: string, file: string, rawBytes: number, gzipBytes: number, budgetBytes: number, ok: boolean }[],
 * }}
 */
export function checkFirstScreenSize({
  distDir,
  budgetBytes = BUDGET_BYTES,
  auxBudgetBytes = AUX_BUDGET_BYTES,
}) {
  const indexHtml = join(distDir, 'index.html')
  if (!existsSync(indexHtml)) {
    throw new Error(`dist/index.html not found at ${indexHtml} — run \`pnpm build\` first`)
  }
  const html = readFileSync(indexHtml, 'utf8')
  const measure = (href, kind) => {
    const file = resolveAssetFile(distDir, href)
    if (!file) {
      throw new Error(`index.html references ${href} (${kind}) but the file is missing from ${distDir}`)
    }
    const raw = readFileSync(file)
    return { href, file, rawBytes: raw.length, gzipBytes: gzipSync(raw).length }
  }

  // Auxiliary assets first: a file covered here (e.g. the icon referenced by
  // both <link rel="icon"> and the splash CSS mask) is not double-counted.
  const auxiliary = parseAuxiliaryRefs(html).map((ref) => {
    const measured = measure(ref.href, ref.kind)
    const gzipBytes = measured.gzipBytes
    return {
      kind: ref.kind,
      ...measured,
      budgetBytes: auxBudgetBytes,
      ok: gzipBytes <= auxBudgetBytes,
    }
  })
  const seenFiles = new Set(auxiliary.map((row) => row.file))
  const entries = []
  const addEntry = (kind, href) => {
    const measured = measure(href, kind)
    if (seenFiles.has(measured.file)) return
    seenFiles.add(measured.file)
    entries.push({ kind, ...measured })
  }

  for (const ref of parseFirstScreenRefs(html)) {
    addEntry(ref.kind, ref.href)
    if (ref.kind !== 'stylesheet') continue
    const cssFile = resolveAssetFile(distDir, ref.href)
    if (!cssFile) continue // addEntry already threw the precise missing-file error
    for (const cssRef of parseStylesheetAssetRefs(readFileSync(cssFile, 'utf8'), ref.href)) {
      addEntry(cssRef.fontFace ? 'font' : 'css-asset', cssRef.href)
    }
  }
  for (const cssRef of parseInlineStyleRefs(html)) {
    addEntry(cssRef.fontFace ? 'font' : 'css-asset', cssRef.href)
  }

  const totalBytes = entries.reduce((sum, entry) => sum + entry.gzipBytes, 0)
  const mainOk = totalBytes <= budgetBytes
  const auxOk = auxiliary.every((row) => row.ok)
  return { ok: mainOk && auxOk, indexHtml, budgetBytes, auxBudgetBytes, totalBytes, entries, auxiliary }
}

/** Formats a byte count as KiB with one decimal (1 KB = 1024 bytes). */
export function formatKb(bytes) {
  return `${(bytes / BYTES_PER_KB).toFixed(1)} KB`
}

function main() {
  const distDir = resolve(process.cwd(), 'dist')
  try {
    const result = checkFirstScreenSize({ distDir })
    const counts = { entry: 0, modulepreload: 0, stylesheet: 0, 'css-asset': 0, font: 0 }
    for (const entry of result.entries) counts[entry.kind] += 1
    const rows = [...result.entries].sort((a, b) => b.gzipBytes - a.gzipBytes)
    const cssRefs = counts['css-asset'] + counts.font
    console.log(
      `[size:check] ${result.entries.length} first-screen assets in dist/index.html ` +
        `(${counts.entry} entry, ${counts.modulepreload} modulepreload, ${counts.stylesheet} stylesheet` +
        `${cssRefs > 0 ? `, ${cssRefs} css-url` : ''})`,
    )
    console.log(`  ${'gzip KB'.padStart(8)}  ${'raw KB'.padStart(8)}  asset`)
    for (const row of rows) {
      console.log(
        `  ${formatKb(row.gzipBytes).padStart(8)}  ${formatKb(row.rawBytes).padStart(8)}  ${row.href}`,
      )
    }
    if (result.auxiliary.length > 0) {
      console.log(
        `[size:check] ${result.auxiliary.length} auxiliary first-paint assets ` +
          `(budget ${formatKb(result.auxBudgetBytes)} each, not included in the main total):`,
      )
      for (const row of [...result.auxiliary].sort((a, b) => b.gzipBytes - a.gzipBytes)) {
        console.log(
          `  ${formatKb(row.gzipBytes).padStart(8)}  ${formatKb(row.rawBytes).padStart(8)}  ` +
            `${row.href} [${row.kind}] ${row.ok ? 'PASS' : 'FAIL'}`,
        )
      }
    }
    const margin = result.budgetBytes - result.totalBytes
    console.log(
      `[size:check] total gzip ${result.totalBytes} B = ${formatKb(result.totalBytes)} ` +
        `(budget ${formatKb(result.budgetBytes)} = ${result.budgetBytes} B, 1 KB = 1024 B)`,
    )
    const mainOk = result.totalBytes <= result.budgetBytes
    const failedAux = result.auxiliary.filter((row) => !row.ok)
    if (result.ok) {
      console.log(`[size:check] PASS — ${formatKb(margin)} under budget`)
    } else {
      if (!mainOk) {
        console.error(`[size:check] FAIL — over budget by ${formatKb(-margin)}; trim or split lazy-only deps`)
      }
      for (const row of failedAux) {
        console.error(
          `[size:check] FAIL — auxiliary ${row.href} (${row.kind}) is ${formatKb(row.gzipBytes)}, ` +
            `over its ${formatKb(row.budgetBytes)} budget`,
        )
      }
      process.exitCode = 1
    }
  } catch (error) {
    console.error(`[size:check] FAIL — ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
