import { describe, expect, it } from 'vitest'
import { SAMPLE_PROJECT_NAMES, sampleContentFor } from '@/services/sample-content'

const CJK = /[\u4e00-\u9fff]/

/** 递归收集一个对象里所有字符串，用来做「英文版不能夹中文」的硬检查。 */
function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) value.forEach((item) => strings(item, out))
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => strings(item, out))
  return out
}

describe('示例内容（中英两套）', () => {
  it('中文给简体与繁体，其余语言回落英文', () => {
    expect(sampleContentFor('zh-Hans').name).toContain('示例')
    expect(sampleContentFor('zh-Hant').name).toContain('示例')
    expect(sampleContentFor('en').name).toContain('Sample')
    for (const locale of ['ja', 'ko', 'ru', 'de', 'fr'] as const) {
      expect(sampleContentFor(locale).name).toBe(sampleContentFor('en').name)
    }
  })

  it('两套的假设与实验 key 完全一致（否则加载会漏关联）', () => {
    const zh = sampleContentFor('zh-Hans')
    const en = sampleContentFor('en')
    expect(en.assumptions.map((a) => a.key)).toEqual(zh.assumptions.map((a) => a.key))
    expect(en.experiments.map((e) => e.key)).toEqual(zh.experiments.map((e) => e.key))
    // 每条实验引用的假设必须存在
    const keys = new Set(en.assumptions.map((a) => a.key))
    for (const experiment of en.experiments) expect(keys.has(experiment.assumptionKey)).toBe(true)
  })

  it('英文版不含任何中文（含摘要、引用、OST 标题与决策）', () => {
    const offenders = strings(sampleContentFor('en')).filter((text) => CJK.test(text))
    expect(offenders).toEqual([])
  })

  it('中文版保留中文（抽样，防止两套被写成一模一样）', () => {
    const zh = sampleContentFor('zh-Hans')
    expect(CJK.test(zh.report)).toBe(true)
    expect(CJK.test(zh.ost.outcome)).toBe(true)
    expect(CJK.test(zh.decisions[0].statement)).toBe(true)
  })

  it('两种语言的示例名称都能被「是否已加载」识别', () => {
    expect(SAMPLE_PROJECT_NAMES).toHaveLength(2)
    expect(SAMPLE_PROJECT_NAMES).toContain(sampleContentFor('zh-Hans').name)
    expect(SAMPLE_PROJECT_NAMES).toContain(sampleContentFor('en').name)
  })
})
