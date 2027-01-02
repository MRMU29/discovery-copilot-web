import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'

interface SizeEntry {
  kind: 'entry' | 'modulepreload' | 'stylesheet' | 'css-asset' | 'font'
  href: string
  file: string
  rawBytes: number
  gzipBytes: number
}

interface AuxiliaryEntry {
  kind: 'icon' | 'theme-init' | 'classic-script'
  href: string
  file: string
  rawBytes: number
  gzipBytes: number
  budgetBytes: number
  ok: boolean
}

interface SizeCheckModule {
  BYTES_PER_KB: number
  BUDGET_KB: number
  BUDGET_BYTES: number
  AUX_BUDGET_KB: number
  AUX_BUDGET_BYTES: number
  parseFirstScreenRefs(html: string): { kind: SizeEntry['kind']; href: string }[]
  parseAuxiliaryRefs(html: string): { kind: AuxiliaryEntry['kind']; href: string }[]
  parseStylesheetAssetRefs(css: string, stylesheetHref?: string): { href: string; fontFace: boolean }[]
  parseInlineStyleRefs(html: string): { href: string; fontFace: boolean }[]
  resolveAssetFile(distDir: string, href: string): string | null
  checkFirstScreenSize(options: {
    distDir: string
    budgetBytes?: number
    auxBudgetBytes?: number
  }): {
    ok: boolean
    indexHtml: string
    budgetBytes: number
    auxBudgetBytes: number
    totalBytes: number
    entries: SizeEntry[]
    auxiliary: AuxiliaryEntry[]
  }
  formatKb(bytes: number): string
}

// Plain `.mjs` gate script has no type declarations; load it by URL so the test
// exercises the real file that `pnpm size:check` runs (pure functions only).
const sizeCheck = (await import(
  new URL('../../scripts/size-check.mjs', import.meta.url).href
)) as SizeCheckModule

const tempDirs: string[] = []

function makeDist(files: Record<string, string | Buffer>): string {
  const dir = mkdtempSync(join(tmpdir(), 'dc-size-check-'))
  tempDirs.push(dir)
  for (const [name, content] of Object.entries(files)) {
    const full = join(dir, name)
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, content)
  }
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('size-check：首屏引用解析', () => {
  it('只取 entry module script、modulepreload 与 stylesheet，忽略 icon、经典脚本、外链与重复项', () => {
    const html = `<!doctype html><html><head>
      <link rel="icon" href="/brand-icon.svg" />
      <script src="/theme-init.js"></script>
      <link rel="modulepreload" crossorigin href="/assets/vendor-react-abc.js">
      <link rel="modulepreload" href="/assets/vendor-react-abc.js">
      <link rel="modulepreload" href="https://cdn.example.com/x.js">
      <link rel="preload" as="font" href="/assets/font.woff2">
      <script type="module" crossorigin src="/assets/index-xyz.js"></script>
      <link rel="stylesheet" crossorigin href="/assets/index-xyz.css">
    </head></html>`
    expect(sizeCheck.parseFirstScreenRefs(html)).toEqual([
      { kind: 'modulepreload', href: '/assets/vendor-react-abc.js' },
      { kind: 'entry', href: '/assets/index-xyz.js' },
      { kind: 'stylesheet', href: '/assets/index-xyz.css' },
    ])
  })

  it('非根 base（PAGES_BASE_PATH）引用可回落到 dist/assets/', () => {
    const dir = makeDist({ 'assets/a.js': 'x' })
    expect(sizeCheck.resolveAssetFile(dir, '/discovery-copilot/assets/a.js')).toBe(join(dir, 'assets', 'a.js'))
    expect(sizeCheck.resolveAssetFile(dir, '/missing/assets/none.js')).toBeNull()
  })
})

describe('size-check：gzip 合计与预算判定', () => {
  it('逐文件 gzipSync(默认级别) 求和，1 KB = 1024 字节；未超预算为 ok', () => {
    const entry = 'console.log("entry")'.repeat(40)
    const css = '.a{color:red}'.repeat(40)
    const dir = makeDist({
      'index.html': `<script type="module" src="/assets/index-1.js"></script>
        <link rel="modulepreload" href="/assets/vendor-1.js">
        <link rel="stylesheet" href="/assets/index-1.css">`,
      'assets/index-1.js': entry,
      'assets/vendor-1.js': entry,
      'assets/index-1.css': css,
    })
    const expected = [entry, entry, css].reduce((sum, text) => sum + gzipSync(text).length, 0)
    const result = sizeCheck.checkFirstScreenSize({ distDir: dir })
    expect(result.totalBytes).toBe(expected)
    expect(result.entries).toHaveLength(3)
    expect(result.ok).toBe(true)
    expect(sizeCheck.BUDGET_BYTES).toBe(sizeCheck.BUDGET_KB * sizeCheck.BYTES_PER_KB)
    expect(sizeCheck.formatKb(sizeCheck.BYTES_PER_KB)).toBe('1.0 KB')

    const tight = sizeCheck.checkFirstScreenSize({ distDir: dir, budgetBytes: expected - 1 })
    expect(tight.ok).toBe(false)
    const exact = sizeCheck.checkFirstScreenSize({ distDir: dir, budgetBytes: expected })
    expect(exact.ok).toBe(true)
  })

  it('缺少 dist/index.html 或引用文件缺失时抛出可读错误', () => {
    const empty = makeDist({})
    expect(() => sizeCheck.checkFirstScreenSize({ distDir: empty })).toThrow(/pnpm build/)
    const broken = makeDist({
      'index.html': '<script type="module" src="/assets/gone.js"></script>',
    })
    expect(() => sizeCheck.checkFirstScreenSize({ distDir: broken })).toThrow(/gone\.js/)
  })
})

describe('size-check：样式表 url 与 @font-face', () => {
  it('提取本地 url()、标记 @font-face、解析相对路径，并跳过注释/外链/data URL', () => {
    const css = `
      /* .ghost { background: url(/ignored.png) } */
      @font-face { font-family: Demo; src: url('../fonts/demo.woff2') format('woff2'); }
      .a { background: url("/assets/a.png"); }
      .b { background: url(/assets/a.png); }
      .c { background: url(data:image/png;base64,AAAA); }
      .d { background: url(https://cdn.example.com/x.png); }
      .e { background: url(#fragment); }
    `
    expect(sizeCheck.parseStylesheetAssetRefs(css, '/assets/index.css')).toEqual([
      { href: '/fonts/demo.woff2', fontFace: true },
      { href: '/assets/a.png', fontFace: false },
    ])
    expect(sizeCheck.parseStylesheetAssetRefs(css, '/discovery-copilot/assets/index.css')[0]!.href).toBe(
      '/discovery-copilot/fonts/demo.woff2',
    )
  })

  it('checkFirstScreenSize 计入样式表引用的图片/字体与内联 style 的 url，缺失时抛错', () => {
    const entry = 'console.log("entry")'.repeat(20)
    const css = '@font-face{src:url(./font.woff2)}.bg{background:url(images/bg.png)}'
    const font = 'font-bytes'
    const bg = 'bg-bytes'
    const splash = 'splash-svg-bytes'
    const dir = makeDist({
      'index.html': `<script type="module" src="/assets/index.js"></script>
        <link rel="stylesheet" href="/assets/index.css">
        <style>.splash{mask:url('/splash.svg')}</style>`,
      'assets/index.js': entry,
      'assets/index.css': css,
      'assets/font.woff2': font,
      'assets/images/bg.png': bg,
      'splash.svg': splash,
    })
    const result = sizeCheck.checkFirstScreenSize({ distDir: dir })
    const expected = [entry, css, font, bg, splash].reduce((sum, text) => sum + gzipSync(text).length, 0)
    expect(result.totalBytes).toBe(expected)
    expect(result.entries.map((row) => row.kind)).toEqual(['entry', 'stylesheet', 'font', 'css-asset', 'css-asset'])
    expect(result.entries.map((row) => row.href)).toEqual([
      '/assets/index.js',
      '/assets/index.css',
      '/assets/font.woff2',
      '/assets/images/bg.png',
      '/splash.svg',
    ])
    expect(result.auxiliary).toEqual([])

    const missingCssAsset = makeDist({
      'index.html': '<link rel="stylesheet" href="/assets/index.css">',
      'assets/index.css': '.x{background:url(./missing.png)}',
    })
    expect(() => sizeCheck.checkFirstScreenSize({ distDir: missingCssAsset })).toThrow(/missing\.png/)
  })
})

describe('size-check：icon 与 theme-init 小预算', () => {
  it('parseAuxiliaryRefs 取出 icon 与经典脚本，忽略 module script/外链/重复项', () => {
    const html = `<link rel="icon" href="/brand-icon.svg">
      <link rel="shortcut icon" href="/brand-icon.svg">
      <link rel="icon" href="https://cdn.example.com/favicon.ico">
      <script src="/theme-init.js"></script>
      <script src="/legacy.js"></script>
      <script type="module" src="/assets/entry.js"></script>
    `
    expect(sizeCheck.parseAuxiliaryRefs(html)).toEqual([
      { kind: 'icon', href: '/brand-icon.svg' },
      { kind: 'theme-init', href: '/theme-init.js' },
      { kind: 'classic-script', href: '/legacy.js' },
    ])
  })

  it('单独核算并限制预算，且与主表按文件去重；超预算时 ok=false', () => {
    const css = '.a{color:red}'
    const icon = '<svg viewBox="0 0 1 1"></svg>'
    const themeInit = 'document.documentElement.dataset.theme = "light"'
    const dir = makeDist({
      'index.html': `<link rel="icon" href="/brand-icon.svg">
        <script src="/theme-init.js"></script>
        <link rel="stylesheet" href="/assets/index.css">
        <style>.splash{mask:url(/brand-icon.svg)}</style>`,
      'assets/index.css': css,
      'brand-icon.svg': icon,
      'theme-init.js': themeInit,
    })
    const result = sizeCheck.checkFirstScreenSize({ distDir: dir })
    expect(result.entries.map((row) => row.kind)).toEqual(['stylesheet'])
    expect(result.totalBytes).toBe(gzipSync(css).length)
    expect(result.auxiliary.map((row) => [row.kind, row.href, row.ok])).toEqual([
      ['icon', '/brand-icon.svg', true],
      ['theme-init', '/theme-init.js', true],
    ])
    expect(result.auxiliary.every((row) => row.budgetBytes === sizeCheck.AUX_BUDGET_BYTES)).toBe(true)
    expect(result.ok).toBe(true)

    const tight = sizeCheck.checkFirstScreenSize({ distDir: dir, auxBudgetBytes: 1 })
    expect(tight.ok).toBe(false)
    expect(tight.auxiliary.every((row) => !row.ok)).toBe(true)

    const missing = makeDist({
      'index.html': '<script src="/theme-init.js"></script>',
    })
    expect(() => sizeCheck.checkFirstScreenSize({ distDir: missing })).toThrow(/theme-init\.js/)
  })
})
