import { describe, expect, it } from 'vitest'
import { redactReport, redactReportText } from '@/lib/report-redact'

const tokens = { email: '[EMAIL]', phone: '[PHONE]', url: '[URL]' }

describe('report-redact', () => {
  it('替换 URL、邮箱与中国大陆手机号', () => {
    const text = '联系 alice@example.com 或 13800138000，详见 https://example.com/a?b=1。'
    expect(redactReportText(text, tokens)).toBe('联系 [EMAIL] 或 [PHONE]，详见 [URL]。')
  })

  it('URL 在右括号、竖线、尖括号、方括号与中文标点处停止', () => {
    expect(redactReportText('(https://a.example/x)', tokens)).toBe('([URL])')
    expect(redactReportText('链接：https://a.example/x，然后', tokens)).toBe('链接：[URL]，然后')
    expect(redactReportText('a|https://a.example/x|b', tokens)).toBe('a|[URL]|b')
    expect(redactReportText('<https://a.example/x>', tokens)).toBe('<[URL]>')
    expect(redactReportText('[https://a.example/x]', tokens)).toBe('[[URL]]')
  })

  it('句末 ASCII 标点不被 URL 吞掉，查询串里的 ? / : 仍属于 URL', () => {
    expect(redactReportText('见 https://a.com/x, 下一项', tokens)).toBe('见 [URL], 下一项')
    expect(redactReportText('见 https://a.com/x; 下一句', tokens)).toBe('见 [URL]; 下一句')
    expect(redactReportText('见 https://a.com/x!', tokens)).toBe('见 [URL]!')
    expect(redactReportText('见 https://a.com/x?', tokens)).toBe('见 [URL]?')
    expect(redactReportText('见 "https://a.com/x" 结束', tokens)).toBe('见 "[URL]" 结束')
    expect(redactReportText('https://a.com/x。.', tokens)).toBe('[URL]。.')
    // 查询串内部的 ? 与 : 不能被误当句末标点
    expect(redactReportText('见 https://a.com/x?q=a:b, 结束', tokens)).toBe('见 [URL], 结束')
  })

  it('先替换 URL，URL 内的邮箱/数字不会被二次误伤', () => {
    expect(redactReportText('https://example.com/u/alice@example.com/13800138000', tokens)).toBe('[URL]')
  })

  it('title 与 content 都脱敏', () => {
    const result = redactReport(
      { title: '报告 alice@example.com', content: '电话 13800138000 / https://example.com' },
      tokens,
    )
    expect(result).toEqual({
      title: '报告 [EMAIL]',
      content: '电话 [PHONE] / [URL]',
    })
  })

  it('输出幂等：同一结果再次脱敏不变', () => {
    const once = redactReportText(
      '邮箱 alice@example.com，手机 13800138000，链接 https://example.com/x',
      tokens,
    )
    expect(redactReportText(once, tokens)).toBe(once)
  })

  it('不误伤日期、小数、版本号与超长/过短数字串', () => {
    const text = '2026-12-23 发布 v1.2.3，价格 12.50 元，编号 138001380001 与 12800138000'
    expect(redactReportText(text, tokens)).toBe(text)
  })

  it('空文本与无命中保持不变', () => {
    expect(redactReportText('', tokens)).toBe('')
    expect(redactReportText('普通文本，没有敏感信息', tokens)).toBe('普通文本，没有敏感信息')
  })
})
