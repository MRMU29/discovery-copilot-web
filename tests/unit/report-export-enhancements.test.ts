import { describe, expect, it } from 'vitest'
import { enhanceReportExport } from '@/lib/report-export-enhancements'

const tokens = { email: '[EMAIL]', phone: '[PHONE]', url: '[URL]' }
const input = {
  title: '报告 alice@example.com',
  content: '## 背景\n联系 13800138000 或 https://example.com/x',
}

describe('report-export-enhancements', () => {
  it('默认关闭时输出与输入深相等且不是同一对象', () => {
    const out = enhanceReportExport(input, { format: 'html' })
    expect(out).toEqual(input)
    expect(out).not.toBe(input)
  })

  it('仅脱敏：HTML / Markdown / JSON 都生效', () => {
    for (const format of ['html', 'md', 'json'] as const) {
      const out = enhanceReportExport(input, {
        format,
        redact: { enabled: true, tokens },
        toc: { enabled: false, heading: '目录' },
      })
      expect(out.title).toBe('报告 [EMAIL]')
      expect(out.content).toBe('## 背景\n联系 [PHONE] 或 [URL]')
    }
  })

  it('仅目录：HTML / Markdown 生成，JSON 不生成', () => {
    const html = enhanceReportExport(input, { format: 'html', toc: { enabled: true, heading: '目录' } })
    expect(html.content).toMatch(/^## 目录\n\n- 背景\n\n/)
    const md = enhanceReportExport(input, { format: 'md', toc: { enabled: true, heading: '目录' } })
    expect(md.content).toBe(html.content)
    const json = enhanceReportExport(input, { format: 'json', toc: { enabled: true, heading: '目录' } })
    expect(json.content).toBe(input.content)
  })

  it('同时开启：先脱敏再生成目录，目录条目也被脱敏', () => {
    const out = enhanceReportExport(input, {
      format: 'md',
      redact: { enabled: true, tokens },
      toc: { enabled: true, heading: '目录' },
    })
    expect(out.content).toBe(
      '## 目录\n\n- 背景\n\n## 背景\n联系 [PHONE] 或 [URL]',
    )
  })
})
