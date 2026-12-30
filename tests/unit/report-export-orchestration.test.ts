// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { Report } from '@/schemas/entities'
import type { ReportBeforeExportPayload } from '@/plugins/hooks'
import {
  exportReportText,
  prepareReportTextExport,
  REPORT_TEXT_EXPORT_FORMATS,
  type ReportTextExportAdapters,
  type ReportTextExportSwitches,
  type ReportTextExportTokens,
} from '@/services/report-export'

const report: Report = {
  id: 'report-1',
  projectId: 'project-1',
  title: '自动对账助手 · 发现报告',
  content: '## 背景\n面向中小企业主的自动对账助手。',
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

const defaultSwitches: ReportTextExportSwitches = {
  watermark: false,
  redact: false,
  toc: false,
}

interface DownloadCall {
  filename: string
  content: string
  mime: string
}

function memoryAdapters(
  transform?: (payload: ReportBeforeExportPayload) => ReportBeforeExportPayload | Promise<ReportBeforeExportPayload>,
) {
  const hookCalls: ReportBeforeExportPayload[] = []
  const downloads: DownloadCall[] = []
  let logoCalls = 0
  const adapters: ReportTextExportAdapters = {
    runHook: async (payload) => {
      hookCalls.push(payload)
      return transform ? transform(payload) : payload
    },
    download: (filename, content, mime) => {
      downloads.push({ filename, content, mime })
    },
    loadLogo: async () => {
      logoCalls += 1
      return 'data:image/png;base64,LOGO'
    },
  }
  return { adapters, hookCalls, downloads, logoCalls: () => logoCalls }
}

describe('report-export orchestration', () => {
  it('顺序不变量：hook 先追加含邮箱/电话/URL 的文本，再脱敏，最后生成已脱敏的目录', async () => {
    const memory = memoryAdapters((payload) => ({
      ...payload,
      title: `${payload.title} alice@example.com`,
      content:
        `${payload.content}\n\n## 联系 alice@example.com\n` +
        '电话 13800138000 网站 https://alice@example.com/13800138000',
    }))

    await exportReportText(
      {
        report,
        projectName: '自动对账助手',
        format: 'md',
        switches: { ...defaultSwitches, redact: true, toc: true },
        tokens,
      },
      memory.adapters,
    )

    expect(memory.hookCalls).toEqual([{ title: report.title, content: report.content, format: 'md' }])
    expect(memory.hookCalls[0]?.content).not.toContain('[EMAIL]')

    const download = memory.downloads[0]
    expect(memory.downloads).toHaveLength(1)
    expect(download?.mime).toBe('text/markdown;charset=utf-8')
    expect(download?.filename.endsWith('.md')).toBe(true)
    expect(download?.content).toContain('## 目录\n\n- 背景\n- 联系 [EMAIL]\n\n')
    expect(download?.content).toContain('## 联系 [EMAIL]')
    expect(download?.content).toContain('电话 [PHONE] 网站 [URL]')
    expect(download?.content).not.toContain('alice@example.com')
    expect(download?.content).not.toContain('13800138000')
    expect(download?.content).not.toContain('https://')
  })

  it('格式差异：HTML/Markdown 生成目录，JSON 无目录；MIME 与未命名项目 token 正确', async () => {
    const memory = memoryAdapters()
    for (const format of ['html', 'md', 'json'] as const) {
      await exportReportText(
        {
          report,
          format,
          switches: { ...defaultSwitches, toc: true },
          tokens,
        },
        memory.adapters,
      )
    }

    const [html, md, json] = memory.downloads
    expect(html?.mime).toBe('text/html;charset=utf-8')
    expect(html?.content).toContain('<h2>目录</h2>')
    expect(html?.content).toContain('<li>背景</li>')
    expect(html?.content).toContain('项目：未命名项目')

    expect(md?.mime).toBe('text/markdown;charset=utf-8')
    expect(md?.content).toContain('## 目录\n\n- 背景\n\n')
    expect(md?.content).toContain('> 项目：未命名项目')

    expect(json?.mime).toBe('application/json;charset=utf-8')
    const parsed = JSON.parse(json?.content ?? '') as {
      format: string
      projectName: string
      report: { content: string }
    }
    expect(parsed.format).toBe('discovery-copilot.report')
    expect(parsed.projectName).toBe('未命名项目')
    expect(parsed.report.content).toBe(report.content)
    expect(parsed.report.content).not.toContain('## 目录')
    expect(memory.logoCalls()).toBe(1)
  })

  it('水印开关只影响 HTML 的 AI 章节标注与页脚，保持自包含 CSP', async () => {
    const offMemory = memoryAdapters()
    await exportReportText(
      {
        report,
        projectName: '自动对账助手',
        format: 'html',
        switches: { ...defaultSwitches, watermark: false },
        tokens,
      },
      offMemory.adapters,
    )
    const offHtml = offMemory.downloads[0]?.content ?? ''
    expect(offHtml).not.toContain('class="ai-section"')
    expect(offHtml).not.toContain('审阅水印')

    const onMemory = memoryAdapters()
    await exportReportText(
      {
        report,
        projectName: '自动对账助手',
        format: 'html',
        switches: { ...defaultSwitches, watermark: true },
        tokens,
      },
      onMemory.adapters,
    )
    const onHtml = onMemory.downloads[0]?.content ?? ''
    expect(onHtml).toContain('class="ai-section"')
    expect(onHtml).toContain('审阅水印')
    expect(onHtml).toContain('Content-Security-Policy')
    expect(onHtml).toContain("default-src 'none'")
    expect(onHtml).toContain('img-src data: blob:')

    const mdMemory = memoryAdapters()
    await exportReportText(
      {
        report,
        projectName: '自动对账助手',
        format: 'md',
        switches: { ...defaultSwitches, watermark: true },
        tokens,
      },
      mdMemory.adapters,
    )
    const md = mdMemory.downloads[0]?.content ?? ''
    expect(md).not.toContain('ai-section')
    expect(md).not.toContain('审阅水印')
  })

  it('PNG 保持旁路：文本导出只接受 html/md/json，png 在 hook 与下载之前被拒绝', async () => {
    expect(REPORT_TEXT_EXPORT_FORMATS).toEqual(['html', 'md', 'json'])

    const memory = memoryAdapters()
    await expect(
      exportReportText(
        {
          report,
          projectName: '自动对账助手',
          format: 'png' as never,
          switches: defaultSwitches,
          tokens,
        },
        memory.adapters,
      ),
    ).rejects.toThrow(/Unsupported report text export format: png/)
    await expect(
      prepareReportTextExport(
        { title: report.title, content: report.content },
        { format: 'png' as never, switches: defaultSwitches, tokens },
        { runHook: memory.adapters.runHook },
      ),
    ).rejects.toThrow(/Unsupported report text export format: png/)
    expect(memory.hookCalls).toEqual([])
    expect(memory.downloads).toEqual([])
    expect(memory.logoCalls()).toBe(0)
  })
})
