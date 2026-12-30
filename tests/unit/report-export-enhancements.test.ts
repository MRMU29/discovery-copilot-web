import { describe, expect, it } from 'vitest'
import { prepareReportTextExport } from '@/services/report-export'

const tokens = { email: '[EMAIL]', phone: '[PHONE]', url: '[URL]' }
const input = {
  title: '报告 alice@example.com',
  content: '## 背景\n联系 13800138000 或 https://example.com/x',
}
const noHook = { runHook: async (payload: { content: string; title: string }) => payload }
const exportTokens = { redact: tokens, tocHeading: '目录' }

describe('report-export-enhancements', () => {
  it('默认关闭时输出与输入深相等且不是同一对象', async () => {
    const out = await prepareReportTextExport(
      input,
      { format: 'html', switches: { redact: false, toc: false }, tokens: exportTokens },
      noHook,
    )
    expect(out).toEqual(input)
    expect(out).not.toBe(input)
  })

  it('仅脱敏：HTML / Markdown / JSON 都生效', async () => {
    for (const format of ['html', 'md', 'json'] as const) {
      const out = await prepareReportTextExport(
        input,
        { format, switches: { redact: true, toc: false }, tokens: exportTokens },
        noHook,
      )
      expect(out.title).toBe('报告 [EMAIL]')
      expect(out.content).toBe('## 背景\n联系 [PHONE] 或 [URL]')
    }
  })

  it('仅目录：HTML / Markdown 生成，JSON 不生成', async () => {
    const html = await prepareReportTextExport(
      input,
      { format: 'html', switches: { redact: false, toc: true }, tokens: exportTokens },
      noHook,
    )
    expect(html.content).toMatch(/^## 目录\n\n- 背景\n\n/)
    const md = await prepareReportTextExport(
      input,
      { format: 'md', switches: { redact: false, toc: true }, tokens: exportTokens },
      noHook,
    )
    expect(md.content).toBe(html.content)
    const json = await prepareReportTextExport(
      input,
      { format: 'json', switches: { redact: false, toc: true }, tokens: exportTokens },
      noHook,
    )
    expect(json.content).toBe(input.content)
  })

  it('同时开启：先脱敏再生成目录，目录条目也被脱敏', async () => {
    const out = await prepareReportTextExport(
      input,
      { format: 'md', switches: { redact: true, toc: true }, tokens: exportTokens },
      noHook,
    )
    expect(out.content).toBe(
      '## 目录\n\n- 背景\n\n## 背景\n联系 [PHONE] 或 [URL]',
    )
  })
})
