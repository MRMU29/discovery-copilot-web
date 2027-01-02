// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { Report } from '@/schemas/entities'
import type { ReportBeforeExportPayload } from '@/plugins/hooks'
import {
  exportReportText,
  REPORT_TEXT_EXPORT_FORMATS,
  type ReportTextExportAdapters,
  type ReportTextExportFormat,
  type ReportTextExportSwitches,
  type ReportTextExportTokens,
} from '@/services/report-export'

const report: Report = {
  id: 'report-1',
  projectId: 'project-1',
  title: '报告 alice@example.com',
  content: '## 背景\n联系 13800138000 或 https://example.com/x',
  generatedAt: '2026-10-04T08:00:00.000Z',
  generatedSections: ['背景'],
  createdAt: '2026-10-04T08:00:00.000Z',
  updatedAt: '2026-10-04T08:00:00.000Z',
}

const tokens: ReportTextExportTokens = {
  redact: { email: '[EMAIL]', phone: '[PHONE]', url: '[URL]' },
  tocHeading: '目录',
  unnamedProject: '未命名项目',
}

const switchesOff: ReportTextExportSwitches = { watermark: false, redact: false, toc: false }

interface DownloadCall {
  filename: string
  content: string
  mime: string
}

function memoryAdapters(overrides: Partial<ReportTextExportAdapters> = {}) {
  const hookCalls: ReportBeforeExportPayload[] = []
  const downloads: DownloadCall[] = []
  let logoCalls = 0
  const adapters: ReportTextExportAdapters = {
    runHook: async (payload) => {
      hookCalls.push(payload)
      return overrides.runHook ? overrides.runHook(payload) : payload
    },
    download: (filename, content, mime) => {
      downloads.push({ filename, content, mime })
      overrides.download?.(filename, content, mime)
    },
    loadLogo: async () => {
      logoCalls += 1
      return overrides.loadLogo ? overrides.loadLogo() : 'data:image/png;base64,LOGO'
    },
  }
  return { adapters, hookCalls, downloads, logoCalls: () => logoCalls }
}

function req(format: ReportTextExportFormat, switches: Partial<ReportTextExportSwitches> = {}) {
  return { report, format, switches: { ...switchesOff, ...switches }, tokens }
}

function jsonReport(download: DownloadCall | undefined): { title: string; content: string } {
  const parsed = JSON.parse(download?.content ?? '') as {
    report: { title: string; content: string }
  }
  return parsed.report
}

describe('report-export enhancements（经 exportReportText 接口）', () => {
  it('默认关闭时输出与输入深相等且不改写入参', async () => {
    const memory = memoryAdapters()
    await exportReportText(req('json'), memory.adapters)

    expect(memory.hookCalls).toEqual([{ title: report.title, content: report.content, format: 'json' }])
    expect(memory.downloads).toHaveLength(1)
    expect(jsonReport(memory.downloads[0])).toMatchObject({
      title: report.title,
      content: report.content,
    })
    expect(report.title).toBe('报告 alice@example.com')
    expect(report.content).toBe('## 背景\n联系 13800138000 或 https://example.com/x')
  })

  it('仅脱敏：HTML / Markdown / JSON 都生效', async () => {
    for (const format of ['html', 'md', 'json'] as const) {
      const memory = memoryAdapters()
      await exportReportText(req(format, { redact: true }), memory.adapters)
      const downloaded = memory.downloads[0]
      expect(downloaded?.content).toContain('[EMAIL]')
      expect(downloaded?.content).toContain('[PHONE]')
      expect(downloaded?.content).toContain('[URL]')
      expect(downloaded?.content).not.toContain('alice@example.com')
      expect(downloaded?.content).not.toContain('13800138000')
      expect(downloaded?.content).not.toContain('https://example.com')
    }
  })

  it('仅目录：HTML / Markdown 生成，JSON 不生成', async () => {
    const htmlMemory = memoryAdapters()
    await exportReportText(req('html', { toc: true }), htmlMemory.adapters)
    expect(htmlMemory.downloads[0]?.content).toContain('<h2>目录</h2>')
    expect(htmlMemory.downloads[0]?.content).toContain('<li>背景</li>')

    const mdMemory = memoryAdapters()
    await exportReportText(req('md', { toc: true }), mdMemory.adapters)
    expect(mdMemory.downloads[0]?.content).toContain('## 目录\n\n- 背景\n\n')

    const jsonMemory = memoryAdapters()
    await exportReportText(req('json', { toc: true }), jsonMemory.adapters)
    expect(jsonReport(jsonMemory.downloads[0]).content).toBe(report.content)
  })

  it('同时开启：先脱敏再生成目录，目录条目也被脱敏', async () => {
    const memory = memoryAdapters()
    await exportReportText(req('md', { redact: true, toc: true }), memory.adapters)
    const downloaded = memory.downloads[0]

    // hook 先看到原文；脱敏发生在其后。
    expect(memory.hookCalls[0]?.content).toContain('13800138000')
    expect(downloaded?.content).toContain('## 目录\n\n- 背景\n\n## 背景\n联系 [PHONE] 或 [URL]')
    expect(downloaded?.content).toContain('# 报告 [EMAIL]')
  })

  it('format 三分支：分别走 HTML / Markdown / JSON 生成并下载', async () => {
    const memory = memoryAdapters()
    for (const format of REPORT_TEXT_EXPORT_FORMATS) {
      await exportReportText(req(format), memory.adapters)
    }

    expect(memory.downloads).toHaveLength(3)
    const [html, md, json] = memory.downloads
    expect(html?.filename).toMatch(/\.html$/)
    expect(html?.mime).toBe('text/html;charset=utf-8')
    expect(html?.content).toContain('<!doctype html>')

    expect(md?.filename).toMatch(/\.md$/)
    expect(md?.mime).toBe('text/markdown;charset=utf-8')
    expect(md?.content).toContain(`# ${report.title}`)

    expect(json?.filename).toMatch(/\.json$/)
    expect(json?.mime).toBe('application/json;charset=utf-8')
    expect(JSON.parse(json?.content ?? '')).toMatchObject({
      format: 'discovery-copilot.report',
      report: { title: report.title, content: report.content },
    })
    expect(memory.logoCalls()).toBe(1)
  })

  it('PNG 在 hook 与下载之前被显式拒绝', async () => {
    const memory = memoryAdapters()
    await expect(
      exportReportText(req('png' as never), memory.adapters),
    ).rejects.toThrow(/Unsupported report text export format: png/)
    expect(memory.hookCalls).toEqual([])
    expect(memory.downloads).toEqual([])
    expect(memory.logoCalls()).toBe(0)
  })

  it('logo 异步加载失败时降级为无 logo 的 HTML，导出仍完成', async () => {
    const memory = memoryAdapters({
      loadLogo: async () => {
        throw new Error('logo network failed')
      },
    })
    await expect(exportReportText(req('html'), memory.adapters)).resolves.toBeUndefined()

    expect(memory.logoCalls()).toBe(1)
    expect(memory.downloads).toHaveLength(1)
    const html = memory.downloads[0]?.content ?? ''
    expect(html).toContain('<!doctype html>')
    expect(html).toContain(report.title)
    expect(html).not.toContain('<img')
    expect(memory.downloads[0]?.mime).toBe('text/html;charset=utf-8')
  })

  it('hook 抛错时中断导出：不下载、不加载 logo', async () => {
    const memory = memoryAdapters({
      runHook: async () => {
        throw new Error('hook blocked export')
      },
    })
    await expect(exportReportText(req('html', { redact: true, toc: true }), memory.adapters)).rejects.toThrow(
      'hook blocked export',
    )
    expect(memory.hookCalls).toHaveLength(1)
    expect(memory.downloads).toEqual([])
    expect(memory.logoCalls()).toBe(0)
  })
})
