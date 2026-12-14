import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { parseRelayResult } from '@/ai/relay/parse'

// 本地 schema（不引入 db 链）：结构与 experimentSuggestionSchema 同形。
const schema = z.object({
  experiments: z.array(
    z.object({
      hypothesis: z.string().min(5),
      method: z.string().min(1),
      successCriteria: z.string().min(1),
    }),
  ),
})

const valid = {
  experiments: [
    {
      hypothesis: '若提供一键导入模板，则 60% 以上用户能在 5 分钟内完成首次导入',
      method: '假门测试：引导页放置入口，运行 7 天记录点击',
      successCriteria: '入口点击率 ≥ 25%',
    },
  ],
}

describe('parseRelayResult', () => {
  it('parses a pure JSON payload', () => {
    const result = parseRelayResult(JSON.stringify(valid), schema)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.data).toEqual(valid)
  })

  it('parses a markdown-fenced payload', () => {
    const raw = '```json\n' + JSON.stringify(valid, null, 2) + '\n```'
    const result = parseRelayResult(raw, schema)
    expect(result.ok).toBe(true)
  })

  it('extracts JSON from prose before and after (first { to last })', () => {
    const raw = `好的，这是我设计的实验方案：\n${JSON.stringify(valid)}\n以上供参考，如需调整告诉我。`
    const result = parseRelayResult(raw, schema)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.data.experiments[0].hypothesis).toContain('一键导入')
  })

  it('normalizes snake_case and mixed-case keys', () => {
    const raw = JSON.stringify({
      Experiments: [
        {
          Hypothesis: valid.experiments[0].hypothesis,
          Method: valid.experiments[0].method,
          success_criteria: valid.experiments[0].successCriteria,
        },
      ],
    })
    const result = parseRelayResult(raw, schema)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.data.experiments[0].hypothesis).toBe(valid.experiments[0].hypothesis)
      expect(result.data.experiments[0].successCriteria).toBe(valid.experiments[0].successCriteria)
    }
  })

  it('wraps a bare array into the schema envelope when unambiguous', () => {
    const raw = JSON.stringify(valid.experiments)
    const result = parseRelayResult(raw, schema)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.data.experiments).toHaveLength(1)
  })

  it('reports schema violations with readable field paths', () => {
    const raw = JSON.stringify({ experiments: [{ hypothesis: '短', method: '', successCriteria: 'x' }] })
    const result = parseRelayResult(raw, schema)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.issues.some((i) => i.includes('experiments.0.hypothesis'))).toBe(true)
      expect(result.issues.some((i) => i.includes('experiments.0.method'))).toBe(true)
    }
  })

  it('keeps the raw text intact on failure', () => {
    const raw = '抱歉，我无法输出 JSON。这是一个完全无关的回答。'
    const result = parseRelayResult(raw, schema)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.issues[0]).toContain('未能在粘贴内容中找到 JSON 对象')
      expect(result.raw).toBe(raw)
    }
  })

  it('rejects empty paste with a dedicated message', () => {
    const result = parseRelayResult('   \n  ', schema)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.issues[0]).toContain('粘贴内容为空')
  })
})

describe('relay parse is prototype-safe', () => {
  it('keeps a __proto__ key as data instead of touching Object.prototype', () => {
    const polluted = parseRelayResult(
      '{"__proto__":{"polluted":true},"experiments":[{"hypothesis":"若提供模板则导入更快","method":"m","successCriteria":"c"}]}',
      schema,
    )
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect((Object.prototype as Record<string, unknown>).polluted).toBeUndefined()
    expect(polluted.ok).toBe(true)
  })
})

describe('parseRelayResult — 报错文案可读性（D8）', () => {
  const strict = z.object({
    assumptions: z
      .array(
        z.object({
          statement: z.string().min(5),
          type: z.enum(['value', 'usability']),
          rationale: z.string(),
          suggestedImpact: z.number().int().min(1).max(5),
        }),
      )
      .min(3),
  })

  function issuesOf(payload: unknown): string[] {
    const result = parseRelayResult(JSON.stringify(payload), strict)
    expect(result.ok).toBe(false)
    return result.ok ? [] : result.issues
  }

  it('不再把 zod 的英文内部文案抛给用户', () => {
    const issues = issuesOf({ assumptions: [{ statement: '够长了的一句话', type: 'value' }] })
    const joined = issues.join('\n')
    expect(joined).not.toContain('Invalid input')
    expect(joined).not.toContain('received undefined')
    expect(joined).not.toContain('Too small')
    expect(joined).not.toContain('expected string')
  })

  it('缺字段提示「这一项应为…」，并带上字段路径', () => {
    const issues = issuesOf({ assumptions: [{ statement: '够长了的一句话', type: 'value' }] })
    expect(issues.some((line) => line.includes('assumptions.0.rationale') && line.includes('文字'))).toBe(true)
    expect(issues.some((line) => line.includes('assumptions.0.suggestedImpact') && line.includes('数字'))).toBe(true)
  })

  it('数量不足时给出具体数字', () => {
    const issues = issuesOf({
      assumptions: [
        { statement: '够长了的一句话', type: 'value', rationale: '理由', suggestedImpact: 3 },
      ],
    })
    expect(issues.some((line) => line.includes('3'))).toBe(true)
  })

  it('枚举取值错误列出可选值', () => {
    const issues = issuesOf({
      assumptions: [
        { statement: '够长了的一句话', type: 'nope', rationale: '理由', suggestedImpact: 3 },
        { statement: '够长了的一句话', type: 'value', rationale: '理由', suggestedImpact: 3 },
        { statement: '够长了的一句话', type: 'value', rationale: '理由', suggestedImpact: 3 },
      ],
    })
    expect(issues.some((line) => line.includes('value') && line.includes('usability'))).toBe(true)
  })

  it('数值越界给出边界值', () => {
    const issues = issuesOf({
      assumptions: [
        { statement: '够长了的一句话', type: 'value', rationale: '理由', suggestedImpact: 9 },
        { statement: '够长了的一句话', type: 'value', rationale: '理由', suggestedImpact: 3 },
        { statement: '够长了的一句话', type: 'value', rationale: '理由', suggestedImpact: 3 },
      ],
    })
    expect(issues.some((line) => line.includes('5'))).toBe(true)
  })

  it('原文保留，可修改后重新解析', () => {
    const raw = JSON.stringify({ assumptions: [] })
    const result = parseRelayResult(raw, strict)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.raw).toBe(raw)
  })
})
