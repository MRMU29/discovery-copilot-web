import { describe, expect, it } from 'vitest'
import {
  DUPLICATE_MIN_LENGTH,
  isLikelyDuplicate,
  markDuplicates,
  normalizeForMatch,
} from '@/lib/source-extract'

describe('normalizeForMatch', () => {
  it('统一全半角与大小写，去掉空白与标点', () => {
    expect(normalizeForMatch('用户 愿意付费！')).toBe('用户愿意付费')
    expect(normalizeForMatch('ＡＢＣ　ｄｅｆ')).toBe('abcdef')
    expect(normalizeForMatch('Go-To-Market：渠道?')).toBe('gotomarket渠道')
    expect(normalizeForMatch('   ')).toBe('')
  })
})

describe('isLikelyDuplicate', () => {
  const existing = ['想喂鲜食但没时间每周备餐', '用户愿意为按周配送的鲜食支付每月 300 元']

  it('归一化后相同即判重复（忽略大小写、空白与标点）', () => {
    expect(isLikelyDuplicate(' 想喂鲜食但没时间每周备餐！', existing)).toBe(true)
    expect(isLikelyDuplicate('用户愿意为按周配送的鲜食支付每月300元', existing)).toBe(true)
  })

  it('包含关系双向判定：候选包含已有、或已有包含候选', () => {
    // 候选更短，被已有标题包含
    expect(isLikelyDuplicate('没时间每周备餐', existing)).toBe(true)
    // 候选更长，包含已有标题
    expect(isLikelyDuplicate('养宠家庭想喂鲜食但没时间每周备餐（工作日）', existing)).toBe(true)
  })

  it('不相关或过短的包含不算重复', () => {
    expect(isLikelyDuplicate('希望有按周配送的鲜食订阅', existing)).toBe(false)
    // 短于门槛的文本即使在长句里出现也不判重
    expect('没时间每周备餐'.length).toBeGreaterThanOrEqual(DUPLICATE_MIN_LENGTH)
    expect(isLikelyDuplicate('鲜食', existing)).toBe(false)
    expect(isLikelyDuplicate('', existing)).toBe(false)
    expect(isLikelyDuplicate('任意内容', [])).toBe(false)
    expect(isLikelyDuplicate('任意内容', ['  ', ''])).toBe(false)
  })
})

describe('isLikelyDuplicate · 中文短句阈值（L16）', () => {
  it('较短方不足 6 字时不参与包含判定，「用户会付费」不再误伤更长候选', () => {
    expect(DUPLICATE_MIN_LENGTH).toBe(6)
    expect(isLikelyDuplicate('用户会付费只要每月低于 30 元', ['用户会付费'])).toBe(false)
    // 5 字以下（含 4 字）都不再触发
    expect(isLikelyDuplicate('多数用户会付费', ['用户付费'])).toBe(false)
  })

  it('归一化后恰好 6 字仍参与包含判定（双向）', () => {
    expect(isLikelyDuplicate('用户愿意付费只要每月低于三十元', ['用户愿意付费'])).toBe(true)
    expect(isLikelyDuplicate('希望按周配送', ['希望按周配送的鲜食订阅每月 300 元'])).toBe(true)
    // 5 字候选被长句包含不算重复
    expect(isLikelyDuplicate('希望按周送', ['希望按周配送的鲜食订阅每月 300 元'])).toBe(false)
  })

  it('归一化后相同仍判重复（与长度门槛无关）', () => {
    expect(isLikelyDuplicate('用户付费！', ['用户付费'])).toBe(true)
  })
})

describe('markDuplicates', () => {
  it('重复项默认不勾选，新条目默认勾选', () => {
    const candidates = [
      { title: '想喂鲜食但没时间每周备餐' },
      { title: '希望按周送到家' },
    ]
    const marks = markDuplicates(candidates, (item) => item.title, ['想喂鲜食但没时间每周备餐'])
    expect(marks.map((mark) => mark.duplicate)).toEqual([true, false])
    expect(marks.map((mark) => mark.defaultChecked)).toEqual([false, true])
    expect(marks.map((mark) => mark.value)).toEqual(candidates)
  })
})
