import type { Report } from '@/schemas/entities'
import type { ReportBeforeExportPayload } from '@/plugins/hooks'
import { downloadFile } from '@/lib/download'
import {
  buildReportHtmlDocument,
  buildReportJson,
  buildReportMarkdown,
  loadBrandLogoDataUrl,
  reportFileName,
  type ReportJsonInput,
} from '@/lib/report-export'
import { buildReportToc } from '@/lib/report-toc'
import { redactReport, type ReportRedactTokens } from '@/lib/report-redact'
import { runPluginHook } from '@/services/plugins'

/**
 * 报告文本导出唯一编排入口：hook → 脱敏 → 目录 → 格式生成/下载。
 * PNG 是 UI 侧 DOM 捕获旁路（`toPng(docRef)`），不属于文本流水线，
 * 因此这里只接受 html / md / json，且不接收 PNG 开关。
 */
export const REPORT_TEXT_EXPORT_FORMATS = ['html', 'md', 'json'] as const
export type ReportTextExportFormat = (typeof REPORT_TEXT_EXPORT_FORMATS)[number]

export interface ReportTextExportEnhanceSwitches {
  redact: boolean
  toc: boolean
}

export interface ReportTextExportSwitches extends ReportTextExportEnhanceSwitches {
  /** 仅 HTML 使用：AI 章节边线 + 审阅页脚；与插件 export-watermark 是两套机制。 */
  watermark: boolean
}

export interface ReportTextExportTokens {
  redact: ReportRedactTokens
  tocHeading: string
  unnamedProject: string
}

export interface ReportTextExportAdapters {
  runHook(payload: ReportBeforeExportPayload): Promise<ReportBeforeExportPayload>
  download(filename: string, content: string, mime: string): void
  loadLogo(): Promise<string | null>
}

/** 生产 Adapter：真实插件 hook 总线 + 浏览器下载 + 品牌 logo 内联。 */
export const productionReportTextExportAdapters: ReportTextExportAdapters = {
  runHook: (payload) => runPluginHook('report:before-export', payload),
  download: downloadFile,
  loadLogo: loadBrandLogoDataUrl,
}

function assertTextExportFormat(format: string): asserts format is ReportTextExportFormat {
  if (!(REPORT_TEXT_EXPORT_FORMATS as readonly string[]).includes(format)) {
    throw new Error(`Unsupported report text export format: ${format}`)
  }
}

export interface ReportTextExportRequest {
  report: Report
  projectName?: string
  format: ReportTextExportFormat
  switches: ReportTextExportSwitches
  tokens: ReportTextExportTokens
}

/**
 * 文本三格式导出：页面只传入报告、格式、开关与 i18n token。
 * 生产调用默认使用真实 hook bus 与下载；测试可注入内存 hook 与下载 sink。
 */
export async function exportReportText(
  request: ReportTextExportRequest,
  adapters: ReportTextExportAdapters = productionReportTextExportAdapters,
): Promise<void> {
  assertTextExportFormat(request.format)
  const base: ReportJsonInput = {
    ...request.report,
    projectName: request.projectName ?? request.tokens.unnamedProject,
  }
  // 顺序固定：插件 hook → 脱敏（全格式）→ 目录（HTML/Markdown）→ 格式生成/下载。
  const hooked = await adapters.runHook({
    content: base.content,
    title: base.title,
    format: request.format,
  })
  let title = hooked.title
  let content = hooked.content
  if (request.switches.redact) {
    const redacted = redactReport({ title, content }, request.tokens.redact)
    title = redacted.title
    content = redacted.content
  }
  if (request.switches.toc && request.format !== 'json') {
    content = buildReportToc(content, request.tokens.tocHeading)
  }
  const input: ReportJsonInput = { ...base, title, content }

  if (request.format === 'html') {
    let logo: string | null
    try {
      logo = await adapters.loadLogo()
    } catch {
      // Logo 是可选装饰：异步加载失败时降级为无 logo 的 HTML，导出本身不失败。
      logo = null
    }
    adapters.download(
      reportFileName(input.title, 'html'),
      buildReportHtmlDocument(input, logo, { watermark: request.switches.watermark }),
      'text/html;charset=utf-8',
    )
    return
  }

  if (request.format === 'md') {
    adapters.download(
      reportFileName(input.title, 'md'),
      buildReportMarkdown(input),
      'text/markdown;charset=utf-8',
    )
    return
  }

  adapters.download(
    reportFileName(input.title, 'json'),
    buildReportJson(input),
    'application/json;charset=utf-8',
  )
}
