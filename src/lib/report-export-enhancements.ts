import { redactReport, type ReportRedactTokens } from '@/lib/report-redact'
import { buildReportToc } from '@/lib/report-toc'

export interface ReportExportEnhanceOptions {
  format: 'html' | 'md' | 'json'
  redact?: { enabled: boolean; tokens: ReportRedactTokens }
  toc?: { enabled: boolean; heading: string }
}

export interface ReportExportEnhanceInput {
  title: string
  content: string
}

/**
 * Compose export-time enhancements without touching the stored report:
 * redaction runs first (all formats), then TOC for HTML/Markdown only.
 * With both options disabled the returned object is deep-equal to the input.
 */
export function enhanceReportExport(
  input: ReportExportEnhanceInput,
  opts: ReportExportEnhanceOptions,
): ReportExportEnhanceInput {
  let title = input.title
  let content = input.content

  if (opts.redact?.enabled) {
    const redacted = redactReport({ title, content }, opts.redact.tokens)
    title = redacted.title
    content = redacted.content
  }

  if (opts.toc?.enabled && opts.format !== 'json') {
    content = buildReportToc(content, opts.toc.heading)
  }

  return { title, content }
}
