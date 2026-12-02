// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { renderMarkdown } from '@/lib/markdown'

/**
 * 报告正文既可能来自 AI，也可能来自别人发来的 `.dcopilot`——两者都不受本机控制。
 * 这里钉住的是「渲染结果里不可能执行脚本、也不可能伪装成应用界面」。
 *
 * 注意：CSP 已经用 `img-src 'self'` 挡掉了外部图片（追踪像素），
 * 所以下面只测 DOM 层面还能做手脚的东西。
 */
describe('renderMarkdown — 注入面', () => {
  const payloads = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '<a href="javascript:alert(1)">x</a>',
    '<a href="JaVaScRiPt:alert(1)">x</a>',
    '<svg onload=alert(1)>',
    '<iframe src="https://evil"></iframe>',
    '<object data="javascript:alert(1)"></object>',
    '<details open ontoggle=alert(1)>',
    '<math><mtext><script>alert(1)</script></mtext></math>',
    '<form action="https://evil"><input name="key"></form>',
    '<div style="position:fixed;inset:0;z-index:9999">假界面</div>',
    '[x](javascript:alert(1))',
    '<a href="data:text/html,<script>alert(1)</script>">x</a>',
  ]

  for (const payload of payloads) {
    it(`清理 ${payload.slice(0, 36)}`, () => {
      const html = renderMarkdown(payload)
      expect(html).not.toMatch(/<script/i)
      expect(html.toLowerCase()).not.toContain('javascript:')
      expect(html).not.toMatch(/\son[a-z]+\s*=/i)
      expect(html).not.toMatch(/<iframe|<object|<form|<input/i)
      expect(html).not.toMatch(/style=/i)
    })
  }

  it('正常报告元素仍然保留', () => {
    const html = renderMarkdown(
      ['## 结论', '', '阈值写的是 `≥ 23 / 24`。', '', '- 支持：A', '- 推翻：B', '', '| 列 | 值 |', '| --- | --- |', '| a | 1 |', '', '[出处](https://example.com/x)'].join(
        '\n',
      ),
    )
    expect(html).toContain('<h2')
    expect(html).toContain('<ul>')
    expect(html).toContain('<table>')
    expect(html).toContain('<code>')
    expect(html).toContain('href="https://example.com/x"')
  })
})
