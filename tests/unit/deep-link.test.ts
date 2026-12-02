import { describe, expect, it } from 'vitest'
import { safeStashTarget } from '@/lib/deep-link'

const ORIGIN = 'https://app.example'

describe('deep-link restore only accepts same-origin absolute paths', () => {
  it('accepts a normal path', () => {
    expect(safeStashTarget('/project/abc/assumptions?view=table', ORIGIN)).toBe(
      '/project/abc/assumptions?view=table',
    )
    expect(safeStashTarget('/', ORIGIN)).toBe('/')
  })

  const rejected: Array<string | null> = [
    '//evil.example/x',
    '/\\evil.example',
    'https://evil.example/x',
    'javascript:alert(1)',
    'project/abc',
    '',
    null,
  ]

  it('rejects non-same-origin targets', () => {
    for (const raw of rejected) expect(safeStashTarget(raw, ORIGIN), String(raw)).toBeNull()
  })

  /**
   * 这几个曾经能过前缀检查：URL 解析器会先把 \t \n 从任意位置删掉，
   * `/\t/evil.example` 于是变成 `//evil.example`。现在按解析结果判 origin。
   */
  it('rejects control characters that smuggle a protocol-relative URL', () => {
    for (const raw of [
      '/\t/evil.example',
      '/\n/evil.example',
      '/\r/evil.example',
      '/\t\t//evil.example',
      '/\u0000/evil.example',
    ]) {
      expect(safeStashTarget(raw, ORIGIN), JSON.stringify(raw)).toBeNull()
    }
  })

  it('没有基线 origin 时退回前缀检查（测试/SSR 环境）', () => {
    expect(safeStashTarget('/project/a', undefined)).toBe('/project/a')
    expect(safeStashTarget('//evil.example', undefined)).toBeNull()
  })
})
