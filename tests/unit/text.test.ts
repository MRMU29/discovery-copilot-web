import { describe, expect, it } from 'vitest'
import { safeCutIndex, truncate } from '@/lib/text'

/** 字符串里是否残留孤立代理项（高代理后面必须跟低代理，反之亦然）。 */
function hasLoneSurrogate(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1)
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true
      i += 1
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true
    }
  }
  return false
}

describe('truncate（max 为含省略号的总长上限）', () => {
  it('未超长原样返回（不 trim）', () => {
    expect(truncate('  短文本  ', 20)).toBe('  短文本  ')
    expect(truncate('abc', 3)).toBe('abc')
    expect(truncate('', 5)).toBe('')
  })

  it('恰好等于 max 不截断', () => {
    expect(truncate('abcde', 5)).toBe('abcde')
  })

  it('max + 1 时截到 max - 1 再补省略号，总长 ≤ max', () => {
    const out = truncate('abcdef', 5)
    expect(out).toBe('abcd…')
    expect(out.length).toBe(5)
    expect(truncate('abcdef', 1)).toBe('…')
  })

  it('空串与 max ≤ 0 / 1 的安全行为', () => {
    expect(truncate('', 0)).toBe('')
    expect(truncate('abc', 0)).toBe('')
    expect(truncate('abc', -3)).toBe('')
    expect(truncate('abc', 1)).toBe('…')
    expect(truncate('a', 1)).toBe('a')
    expect(truncate('ab', 1)).toBe('…')
  })

  it('切点落在 emoji 中间时退一位，不留下孤立代理项', () => {
    // 'a😀b' = a + 高代理 + 低代理 + b（4 个 UTF-16 单元）；max=3 的切点在代理对中间
    const out = truncate('a😀b', 3)
    expect(out).toBe('a…')
    expect(out.length).toBeLessThanOrEqual(3)
    expect(hasLoneSurrogate(out)).toBe(false)

    // 整串 emoji 开头的文本：上限 2 只能放下省略号；上限 3 恰好放下一个 emoji + 省略号
    expect(truncate('😀😀😀', 2)).toBe('…')
    expect(truncate('😀😀😀', 3)).toBe('😀…')
    expect(truncate('😀x', 2)).toBe('…')
    expect(truncate('😀x', 2).length).toBeLessThanOrEqual(2)
    expect(hasLoneSurrogate(truncate('😀x', 2))).toBe(false)

    // 任意上限下都不劈开代理对
    const sample = '标题😀表情🎯穿插🫶文本'
    for (let max = 1; max <= sample.length + 2; max += 1) {
      const cut = truncate(sample, max)
      expect(cut.length).toBeLessThanOrEqual(max)
      expect(hasLoneSurrogate(cut)).toBe(false)
      if (sample.length > max) expect(cut.endsWith('…')).toBe(true)
    }
  })
})

describe('safeCutIndex', () => {
  it('落在高代理之后时退一位，其余原样', () => {
    const text = 'a😀b' // a(0) 高(1) 低(2) b(3)
    expect(safeCutIndex(text, 0)).toBe(0)
    expect(safeCutIndex(text, -1)).toBe(0)
    expect(safeCutIndex(text, 1)).toBe(1)
    expect(safeCutIndex(text, 2)).toBe(1) // 2 在高代理之后 → 退到 1
    expect(safeCutIndex(text, 3)).toBe(3)
    expect(safeCutIndex(text, 4)).toBe(4)
  })
})
