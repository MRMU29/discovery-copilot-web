import { renderMarkdown } from './markdown'
import { BRAND_ICON_URL } from './brand'
import { LOCALE_TAGS, getLocale, translate } from './i18n'
import { brandLogoHtml, escapeHtml, wrapExportDocument } from './export-document'

/**
 * Report export + shared report display helpers (AC-07 / AC-13). HTML export
 * is the fidelity-guaranteed path: a single self-contained file with inlined
 * CSS (Notion light reading rules, matching the app's reading-* tokens) so it
 * renders identically offline in any browser. PNG stays best-effort via
 * html-to-image at the call site (known limits: exotic CSS/fonts).
 */

export interface ReportDisplayFields {
  generatedAt: string | null
  generatedSections: string[]
  createdAt: string
  updatedAt: string
}

/** AC-07 区分 AI 生成与用户确认：编辑时间晚于生成（或手动创建）时间即用户确认过。
 * 1s 容差吸收同一动作内两次 nowIso() 的毫秒偏差（应用草稿时 updatedAt/generatedAt 同秒）。 */
export function isUserEdited(report: ReportDisplayFields): boolean {
  return Date.parse(report.updatedAt) > Date.parse(report.generatedAt ?? report.createdAt) + 1000
}

export function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString(LOCALE_TAGS[getLocale()], {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * One-line provenance, in the *current UI locale* (§audit: the exported
 * document used to be hard-coded Chinese even with an English interface).
 */
export function reportMetaLine(report: ReportDisplayFields): string {
  const edited = isUserEdited(report)
    ? translate('report.meta.edited', { when: formatWhen(report.updatedAt) })
    : ''
  if (report.generatedAt) {
    const listSeparator = getLocale().startsWith('zh') ? '、' : ', '
    const sections =
      report.generatedSections.length > 0
        ? translate('report.meta.sections', { list: report.generatedSections.join(listSeparator) })
        : ''
    return `${translate('report.meta.aiGenerated', { when: formatWhen(report.generatedAt) })}${sections}${edited}`
  }
  return `${translate('report.meta.manual', { when: formatWhen(report.createdAt) })}${edited}`
}

/** Filesystem-safe name segment; CJK is kept (Windows/Android handle it fine). */
export function fileNameSlug(name: string, fallback: string): string {
  const slug = name
    .trim()
    .replace(/[\\/:*?"<>|#%&{}$!'@+`=~^·•‧・–—…\s]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return slug || fallback
}

export function reportFileName(title: string, ext: string): string {
  return `${fileNameSlug(title, 'report')}.${ext}`
}

export interface ReportExportInput extends ReportDisplayFields {
  title: string
  content: string
  projectName: string
}

export interface ReportExportOptions {
  /** Adds the review footer and the left rule around AI-generated sections. */
  watermark?: boolean
}

/**
 * Wraps the sections whose `## ` heading is listed in `generatedSections`.
 * Runs *after* renderMarkdown's DOMPurify pass: sanitizing after wrapping would
 * strip the class attribute. The preamble (before the first h2) stays unwrapped.
 */
export function annotateAiSections(html: string, sections: string[]): string {
  if (sections.length === 0) return html
  const wanted = new Set(sections.map((section) => section.trim()))
  const doc = new DOMParser().parseFromString(`<div id="dc-annotate-root">${html}</div>`, 'text/html')
  const root = doc.getElementById('dc-annotate-root')
  if (!root) return html

  let current: HTMLElement | null = null
  for (const child of Array.from(root.children)) {
    if (child.tagName === 'H2') {
      current = null
      const title = child.textContent?.trim() ?? ''
      if (wanted.has(title)) {
        const section = doc.createElement('section')
        section.className = 'ai-section'
        root.replaceChild(section, child)
        section.appendChild(child)
        current = section
      }
      continue
    }
    if (current) current.appendChild(child)
  }
  return root.innerHTML
}

/**
 * Self-contained share file: sanitized body + inlined styles + provenance
 * header. Nothing external is referenced, so the file renders offline.
 */
export function buildReportHtmlDocument(
  input: ReportExportInput,
  logoDataUrl?: string | null,
  options: ReportExportOptions = {},
): string {
  const watermark = options.watermark === true
  const title = escapeHtml(input.title)
  const meta = escapeHtml(reportMetaLine(input))
  const rendered = renderMarkdown(input.content)
  const body = watermark ? annotateAiSections(rendered, input.generatedSections) : rendered
  const extraCss = watermark
    ? `\n.ai-section { border-left: 3px solid #b8c4dd; padding-left: 14px; margin-left: -17px; }\n`
    : ''
  const watermarkFooter = watermark
    ? `<p class="footer">${escapeHtml(translate('report.export.watermark'))}</p>`
    : ''
  return wrapExportDocument({
    title,
    brandLabel: 'DISCOVERY REPORT',
    brand: brandLogoHtml(logoDataUrl),
    metaLines: [escapeHtml(translate('report.export.project', { name: input.projectName })), meta],
    extraCss,
    body: `<div class="doc-body">\n${body}\n</div>`,
    footer: escapeHtml(translate('report.export.footer')),
    extraFooter: watermarkFooter,
  })
}

/**
 * Plain-Markdown export (§roadmap 3.4): the fidelity path for re-editing in
 * Obsidian/Typora rather than for pixel-perfect sharing. Front matter is
 * deliberately avoided — YAML with arbitrary user titles is easy to break —
 * so provenance lives in a blockquote instead.
 */
export function buildReportMarkdown(input: ReportExportInput): string {
  const body = input.content.trim()
  return [
    `# ${input.title}`,
    '',
    `> ${translate('report.export.project', { name: input.projectName })}`,
    `> ${reportMetaLine(input)}`,
    '',
    '---',
    '',
    body,
    '',
  ].join('\n')
}

export interface ReportJsonInput extends ReportExportInput {
  id: string
  projectId: string
}

/**
 * Machine-readable export: the `report` key is a verbatim `reportSchema` row,
 * so the file round-trips through the same validation as a `.dcopilot` row
 * instead of inventing a second shape. `exportedAt` is the only derived field.
 */
export function buildReportJson(input: ReportJsonInput): string {
  return JSON.stringify(
    {
      format: 'discovery-copilot.report',
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      projectName: input.projectName,
      report: {
        id: input.id,
        projectId: input.projectId,
        title: input.title,
        content: input.content,
        generatedAt: input.generatedAt,
        generatedSections: input.generatedSections,
        createdAt: input.createdAt,
        updatedAt: input.updatedAt,
      },
    },
    null,
    2,
  )
}

let logoCache: string | null | undefined
/** Inlines the app brand icon into the exported HTML; failures degrade to text-only. */
export async function loadBrandLogoDataUrl(): Promise<string | null> {
  if (logoCache !== undefined) return logoCache
  try {
    const res = await fetch(BRAND_ICON_URL)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const blob = await res.blob()
    logoCache = await new Promise<string | null>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
  } catch {
    logoCache = null
  }
  return logoCache
}
