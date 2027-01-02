// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { setLocale } from '@/lib/i18n'
import { projectSchema } from '@/schemas/entities'
import {
  DOCUMENT_CSS,
  EXPORT_CSP,
  brandLogoHtml,
  escapeHtml,
  sanitizeLogoDataUrl,
  wrapExportDocument,
} from '@/lib/export-document'
import { buildReportHtmlDocument } from '@/lib/report-export'
import { buildProjectPackageDocument } from '@/lib/project-export'
import { buildPortfolioReview, renderPortfolioReviewHtml } from '@/lib/portfolio-review'

afterEach(async () => {
  await setLocale('zh-Hans')
})

const TS = '2026-11-25T00:00:00.000Z'
const project = projectSchema.parse({ id: 'p1', name: '项目', createdAt: TS, updatedAt: TS })
const logoSvg = 'data:image/svg+xml;base64,AAAA'

const reportInput = {
  title: '报告',
  content: '正文',
  projectName: '项目',
  generatedAt: null,
  generatedSections: [],
  createdAt: TS,
  updatedAt: TS,
}

const review = buildPortfolioReview({
  projects: [project],
  assumptions: [],
  experiments: [],
  decisions: [],
  reports: [],
  days: 30,
  now: new Date('2027-01-01T00:00:00.000Z'),
})

/** 文档里所有 CSP meta 的 content 值（按出现顺序）。 */
function cspContents(html: string): string[] {
  return [...html.matchAll(/http-equiv="Content-Security-Policy" content="([^"]*)"/g)].map((m) => m[1])
}

describe('EXPORT_CSP', () => {
  it('is the exact locked-down policy string (安全基线逐字锁定)', () => {
    expect(EXPORT_CSP).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'",
    )
  })

  it('wrapExportDocument 输出里带且只带这一份 CSP', () => {
    const html = wrapExportDocument({
      title: 'T',
      brandLabel: 'DISCOVERY REPORT',
      body: '<p>x</p>',
      footer: 'F',
    })
    expect(cspContents(html)).toEqual([EXPORT_CSP])
    expect(html).not.toContain("<script")
  })

  it('三处导出（报告 / 项目包 / 阶段复盘）的 CSP 完全一致，各只有一份', () => {
    const reportHtml = buildReportHtmlDocument(reportInput, null)
    const packageHtml = buildProjectPackageDocument({
      project,
      assumptions: [],
      experiments: [],
      ostNodes: [],
      reports: [],
    })
    const reviewHtml = renderPortfolioReviewHtml(review, null)
    for (const html of [reportHtml, packageHtml, reviewHtml]) {
      expect(cspContents(html)).toEqual([EXPORT_CSP])
    }
  })
})

describe('sanitizeLogoDataUrl', () => {
  it('只接受 data:image/ 前缀', () => {
    expect(sanitizeLogoDataUrl('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA')
    expect(sanitizeLogoDataUrl('data:image/svg+xml;base64,AAAA')).toBe('data:image/svg+xml;base64,AAAA')
    expect(sanitizeLogoDataUrl('https://evil.example/x.png')).toBe('')
    expect(sanitizeLogoDataUrl('javascript:alert(1)')).toBe('')
    expect(sanitizeLogoDataUrl('data:text/html,<script>x</script>')).toBe('')
    expect(sanitizeLogoDataUrl('')).toBe('')
    expect(sanitizeLogoDataUrl(null)).toBe('')
    expect(sanitizeLogoDataUrl(undefined)).toBe('')
  })
})

describe('brandLogoHtml', () => {
  it('合法 data URL 渲染成品牌 img', () => {
    expect(brandLogoHtml(logoSvg)).toBe(`<img src="${logoSvg}" alt="Discovery Copilot" />`)
  })

  it('非法前缀不产生 img 标签', () => {
    expect(brandLogoHtml('https://evil.example/x.png')).toBe('')
    expect(brandLogoHtml('data:text/html,x')).toBe('')
    expect(brandLogoHtml(null)).toBe('')
  })

  it('值含双引号时属性不被破坏（转义后仍只是 src 的值）', () => {
    const hostile = 'data:image/png," onerror="alert(1)'
    const img = brandLogoHtml(hostile)
    expect(img).toContain('&quot;')
    expect(img).not.toContain('" onerror="')
    const parsed = new DOMParser().parseFromString(img, 'text/html').querySelector('img')
    expect(parsed).not.toBeNull()
    expect(parsed?.getAttribute('src')).toBe(hostile)
    expect(parsed?.getAttribute('onerror')).toBeNull()
    expect(parsed?.getAttribute('alt')).toBe('Discovery Copilot')
  })
})

describe('三处导出的 logo 口径统一（L10）', () => {
  const pkgInput = { project, assumptions: [], experiments: [], ostNodes: [], reports: [] }

  it('非 data:image 的 logo 在三处都被忽略', () => {
    expect(buildReportHtmlDocument(reportInput, 'https://evil.example/x.png')).not.toContain('<img')
    expect(buildProjectPackageDocument(pkgInput, 'https://evil.example/x.png')).not.toContain('<img')
    expect(renderPortfolioReviewHtml(review, 'https://evil.example/x.png')).not.toContain('<img')
    expect(buildReportHtmlDocument(reportInput, 'data:text/html,<script>')).not.toContain('<img')
    expect(buildProjectPackageDocument(pkgInput, 'javascript:alert(1)')).not.toContain('<img')
    expect(renderPortfolioReviewHtml(review, 'data:text/html,x')).not.toContain('<img')
  })

  it('合法 logo 在三处都内联，且含引号时同样被转义', () => {
    const hostile = 'data:image/png," onerror="alert(1)'
    for (const html of [
      buildReportHtmlDocument(reportInput, logoSvg),
      buildProjectPackageDocument(pkgInput, logoSvg),
      renderPortfolioReviewHtml(review, logoSvg),
    ]) {
      expect(html).toContain(`<img src="${logoSvg}" alt="Discovery Copilot" />`)
    }
    for (const html of [
      buildReportHtmlDocument(reportInput, hostile),
      buildProjectPackageDocument(pkgInput, hostile),
      renderPortfolioReviewHtml(review, hostile),
    ]) {
      expect(html).toContain('<img src="data:image/png,&quot; onerror=&quot;alert(1)"')
      expect(html).not.toContain('" onerror="')
    }
  })
})

describe('wrapExportDocument', () => {
  it('默认用当前界面语言，显式 lang 优先', async () => {
    const base = { title: 'T', brandLabel: 'B', body: 'x', footer: 'F' }
    expect(wrapExportDocument(base)).toContain('<html lang="zh-CN">')
    await setLocale('en')
    expect(wrapExportDocument(base)).toContain('<html lang="en">')
    expect(wrapExportDocument({ ...base, lang: 'fr' })).toContain('<html lang="fr">')
  })

  it('拼出外壳：DOCTYPE、charset、viewport、内联 DOCUMENT_CSS、品牌行、页脚', () => {
    const html = wrapExportDocument({
      title: `A &amp; B`,
      brandLabel: 'DISCOVERY REPORT',
      brand: brandLogoHtml(logoSvg),
      metaLines: ['m1', 'm2'],
      extraCss: '\n.x{}',
      heading: '<div class="pkg-head">\n<h1>A &amp; B</h1>\n</div>',
      beforeRule: '<ul class="pkg-counts"></ul>',
      body: '<p>body</p>',
      footer: 'footer',
      extraFooter: '<p class="footer">w</p>',
      trailingHtml: '{"manifest":1}\n',
    })
    expect(html.startsWith('<!doctype html>\n<html lang="zh-CN">')).toBe(true)
    expect(html).toContain('<meta charset="utf-8" />')
    expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1" />')
    expect(html).toContain(`<style>${DOCUMENT_CSS}\n.x{}</style>`)
    expect(html).toContain(
      `<div class="brand">${brandLogoHtml(logoSvg)}<span>DISCOVERY REPORT</span></div>`,
    )
    expect(html).toContain('<div class="pkg-head">\n<h1>A &amp; B</h1>\n</div>')
    expect(html.match(/<h1>/g)).toHaveLength(1) // 自定义 heading 替换了默认 h1，不重复
    expect(html).toContain('<p class="meta">m1</p>\n<p class="meta">m2</p>\n<ul class="pkg-counts"></ul>')
    expect(html).toContain('<hr class="rule" />\n<p>body</p>\n</article>')
    expect(html).toContain('<p class="footer">footer</p><p class="footer">w</p>\n</div>\n{"manifest":1}\n</body>')
  })

  it('默认 heading 是 `<h1>${title}</h1>`，无 logo 时品牌行只有文案', () => {
    const html = wrapExportDocument({ title: escapeHtml('T<'), brandLabel: 'B', body: 'x', footer: 'F' })
    expect(html).toContain('<div class="brand"><span>B</span></div>\n<h1>T&lt;</h1>')
    expect(html).not.toContain('<img')
  })
})
