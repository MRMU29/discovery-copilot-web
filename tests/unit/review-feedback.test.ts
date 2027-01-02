import { describe, expect, it } from 'vitest'
import { setLocale, translate } from '@/lib/i18n'
import {
  assumptionSchema,
  experimentSchema,
  ostNodeSchema,
  projectSchema,
} from '@/schemas/entities'
import { buildProjectPackageDocument } from '@/lib/project-export'
import {
  FEEDBACK_RATIONALE_MAX,
  FEEDBACK_STATEMENT_MAX,
  buildFeedbackDecisions,
  extractReviewManifest,
  feedbackRationale,
  feedbackStatement,
  normalizeFeedbackCode,
  parseReviewFeedback,
  resolveReviewFeedback,
  type ReviewManifest,
} from '@/lib/review-feedback'

const TS = '2026-12-01T00:00:00.000Z'

function assumption(id: string, priorityScore: number, statement = `假设 ${id}`) {
  return assumptionSchema.parse({
    id,
    projectId: 'p1',
    type: 'value',
    statement,
    impact: 3,
    risk: 3,
    priorityScore,
    createdAt: TS,
    updatedAt: TS,
  })
}

function experiment(id: string, hypothesis = `实验 ${id}`) {
  return experimentSchema.parse({
    id,
    projectId: 'p1',
    hypothesis,
    method: '假门测试',
    status: 'planned',
    createdAt: TS,
    updatedAt: TS,
  })
}

const project = projectSchema.parse({
  id: 'p1',
  name: '评审项目',
  description: '',
  createdAt: TS,
  updatedAt: TS,
})

const manifest: ReviewManifest = {
  version: 1,
  assumptions: [
    { code: 'A-01', id: 'a-high' },
    { code: 'A-02', id: 'a-low' },
  ],
  experiments: [{ code: 'E-01', id: 'e-1' }],
}

describe('extractReviewManifest', () => {
  it('从评审包 HTML 取出编号 → id 映射（与优先分排序一致）', () => {
    const html = buildProjectPackageDocument(
      {
        project,
        // 故意把低优先分的放在前面：编号按 priorityScore 降序。
        assumptions: [assumption('a-low', 4), assumption('a-high', 20)],
        experiments: [experiment('e-1')],
        ostNodes: [],
        reports: [],
      },
      null,
      'review',
    )
    const parsed = extractReviewManifest(html)
    expect(parsed).toEqual({
      version: 1,
      assumptions: [
        { code: 'A-01', id: 'a-high' },
        { code: 'A-02', id: 'a-low' },
      ],
      experiments: [{ code: 'E-01', id: 'e-1' }],
    })
  })

  it('standard 模式不含 manifest', () => {
    const html = buildProjectPackageDocument(
      { project, assumptions: [assumption('a1', 1)], experiments: [], ostNodes: [], reports: [] },
      null,
      'standard',
    )
    expect(html).not.toContain('dcp-review-manifest')
    expect(html).not.toMatch(/<script/i)
    expect(extractReviewManifest(html)).toBeNull()
  })

  it('缺失、损坏、版本不符、重复编号、空 id 都返回 null', () => {
    expect(extractReviewManifest('')).toBeNull()
    expect(extractReviewManifest('<html><body>no manifest</body></html>')).toBeNull()
    const wrap = (body: string) =>
      `<html><body><script type="application/json" id="dcp-review-manifest">${body}</script></body></html>`
    expect(extractReviewManifest(wrap('{not json'))).toBeNull()
    expect(extractReviewManifest(wrap('{"version":2,"assumptions":[],"experiments":[]}'))).toBeNull()
    expect(
      extractReviewManifest(wrap('{"version":1,"assumptions":[],"experiments":{}}')),
    ).toBeNull()
    expect(
      extractReviewManifest(
        wrap('{"version":1,"assumptions":[{"code":"A-01","id":"a1"},{"code":"A-1","id":"a2"}],"experiments":[]}'),
      ),
    ).toBeNull()
    expect(
      extractReviewManifest(wrap('{"version":1,"assumptions":[{"code":"A-01","id":"  "}],"experiments":[]}')),
    ).toBeNull()
    expect(
      extractReviewManifest(wrap('[]')),
    ).toBeNull()
  })

  it('manifest 里的尖括号被转义，不能提前闭合 script，原 id 仍可还原', () => {
    const evilId = 'a1</script><script>alert(1)</script>'
    const html = buildProjectPackageDocument(
      { project, assumptions: [assumption(evilId, 10)], experiments: [], ostNodes: [], reports: [] },
      null,
      'review',
    )
    expect(html).not.toContain('</script><script>alert(1)')
    expect(html).toContain('\\u003c/script\\u003e')
    expect(html.match(/<\/script>/g)).toHaveLength(1)
    expect(extractReviewManifest(html)).toEqual({
      version: 1,
      assumptions: [{ code: 'A-01', id: evilId }],
      experiments: [],
    })
  })

  it('manifest 不改变导出文档的 CSP 与原有内容', () => {
    const html = buildProjectPackageDocument(
      {
        project,
        assumptions: [assumption('a1', 5, '用户愿意付费')],
        experiments: [],
        ostNodes: [ostNodeSchema.parse({ id: 'n1', projectId: 'p1', type: 'outcome', parentId: null, title: '节点', position: { x: 0, y: 0 }, createdAt: TS })],
        reports: [],
      },
      null,
      'review',
    )
    expect(html).toContain("default-src 'none'")
    expect(html).toContain('用户愿意付费')
  })
})

describe('normalizeFeedbackCode', () => {
  it('归一 A-1 / e1 / 全角空格写法', () => {
    expect(normalizeFeedbackCode('A-1')).toBe('A-01')
    expect(normalizeFeedbackCode('a-01')).toBe('A-01')
    expect(normalizeFeedbackCode('E1')).toBe('E-01')
    expect(normalizeFeedbackCode(' e-2 ')).toBe('E-02')
    expect(normalizeFeedbackCode('A-123')).toBe('A-123')
    expect(normalizeFeedbackCode('编号')).toBeNull()
    expect(normalizeFeedbackCode('X-01')).toBeNull()
    expect(normalizeFeedbackCode('A-')).toBeNull()
  })

  it('多位前导零折算，与生成端 code() 的 0..110 往返一致', () => {
    expect(normalizeFeedbackCode('A-001')).toBe('A-01')
    expect(normalizeFeedbackCode('A-010')).toBe('A-10')
    expect(normalizeFeedbackCode('A-0001')).toBe('A-01')
    expect(normalizeFeedbackCode('A-100')).toBe('A-100')
    const code = (prefix: 'A' | 'E', index: number) => `${prefix}-${String(index + 1).padStart(2, '0')}`
    for (const prefix of ['A', 'E'] as const) {
      for (let index = 0; index <= 110; index += 1) {
        const generated = code(prefix, index)
        expect(normalizeFeedbackCode(generated), generated).toBe(generated)
      }
    }
  })
})

describe('parseReviewFeedback', () => {
  it('解析标准行并 trim', () => {
    const result = parseReviewFeedback('  A-01 |  同意  |  样本量足够  \nE-02 | 补充 | 缺对照组')
    expect(result.items).toEqual([
      { code: 'A-01', judgment: '同意', basis: '样本量足够' },
      { code: 'E-02', judgment: '补充', basis: '缺对照组' },
    ])
    expect(result.ignoredLines).toEqual([])
  })

  it('容忍 BOM、CRLF、全角竖线与 markdown 表格行，忽略空行与表头', () => {
    const text = [
      '\uFEFF编号 | 判断（同意 / 不同意 / 补充） | 依据',
      '| --- | --- | --- |',
      '',
      '| A-01 | 不同意 | 样本只有 2 人 |',
      'A-02｜同意｜访谈里出现过 |',
      '说明文字没有编号',
      '',
      'A-01 | 补充 | 另一条同编号',
    ].join('\r\n')
    const result = parseReviewFeedback(text)
    expect(result.items).toEqual([
      { code: 'A-01', judgment: '不同意', basis: '样本只有 2 人' },
      { code: 'A-02', judgment: '同意', basis: '访谈里出现过' },
      { code: 'A-01', judgment: '补充', basis: '另一条同编号' },
    ])
    expect(result.ignoredLines).toEqual([
      '编号 | 判断（同意 / 不同意 / 补充） | 依据',
      '| --- | --- | --- |',
      '说明文字没有编号',
    ])
  })

  it('依据里允许出现 |：最多切两刀，剩余归依据', () => {
    const result = parseReviewFeedback('A-01 | 补充 | 依据含 | 竖线 | 还有一段')
    expect(result.items).toEqual([{ code: 'A-01', judgment: '补充', basis: '依据含 | 竖线 | 还有一段' }])
  })

  it('依据里的全角｜保持原样，全角｜作分隔符仍能正确切三段', () => {
    const mixed = parseReviewFeedback('A-01 | 同意 | 依据含｜全角')
    expect(mixed.items).toEqual([{ code: 'A-01', judgment: '同意', basis: '依据含｜全角' }])
    expect(mixed.items[0]?.basis).toContain('\uFF5C')

    const fullWidthSeparators = parseReviewFeedback('A-01｜同意｜依据含｜全角')
    expect(fullWidthSeparators.items).toEqual([{ code: 'A-01', judgment: '同意', basis: '依据含｜全角' }])

    const wrapped = parseReviewFeedback('｜ A-01 ｜ 同意 ｜ 依据含｜全角 ｜')
    expect(wrapped.items).toEqual([{ code: 'A-01', judgment: '同意', basis: '依据含｜全角' }])
  })

  it('编号归一、判断为空或整行为空模板也保留', () => {
    const result = parseReviewFeedback('A-1 |  | 只有依据\nE-1 |  | \na-1')
    expect(result.items).toEqual([
      { code: 'A-01', judgment: '', basis: '只有依据' },
      { code: 'E-01', judgment: '', basis: '' },
      { code: 'A-01', judgment: '', basis: '' },
    ])
  })

  it('空文本与纯空白返回空结果', () => {
    expect(parseReviewFeedback('')).toEqual({ items: [], ignoredLines: [] })
    expect(parseReviewFeedback(' \n\t\r\n ')).toEqual({ items: [], ignoredLines: [] })
  })
})

describe('resolveReviewFeedback', () => {
  const items = parseReviewFeedback('A-01 | 同意 | 依据\nE-01 | 补充 | 依据\nA-09 | 不相关 | 依据').items

  it('按前缀与 manifest 映射到 kind 与 id', () => {
    const resolved = resolveReviewFeedback(items, manifest)
    expect(resolved[0]).toMatchObject({ kind: 'assumption', targetId: 'a-high', matched: true, reason: null })
    expect(resolved[1]).toMatchObject({ kind: 'experiment', targetId: 'e-1', matched: true, reason: null })
    expect(resolved[2]).toMatchObject({ kind: 'assumption', targetId: null, matched: false, reason: 'unknown-code' })
  })

  it('没有 manifest 时全部未匹配', () => {
    const resolved = resolveReviewFeedback(items, null)
    expect(resolved.every((item) => !item.matched && item.targetId === null)).toBe(true)
    expect(resolved[0].reason).toBe('no-manifest')
  })
})

describe('buildFeedbackDecisions', () => {
  const now = '2026-12-31T10:00:00.000Z'
  const resolved = resolveReviewFeedback(
    parseReviewFeedback('A-01 | 同意 | 样本量足够\nE-01 | 补充 | 加一组对照\nA-09 | 不同意 | 无效编号').items,
    manifest,
  )

  /** 断言按当前语言词典取值，不把某一种语言的文案写死。 */
  const statementOf = (code: string, judgment: string) =>
    translate('package.feedbackStatement', { code, judgment })

  it('生成 statement / rationale / 关联 id 与 decidedAt', () => {
    const decisions = buildFeedbackDecisions(resolved, now)
    expect(decisions).toHaveLength(2)
    expect(decisions[0]).toEqual({
      code: 'A-01',
      kind: 'assumption',
      targetId: 'a-high',
      statement: statementOf('A-01', '同意'),
      rationale: '样本量足够',
      linkedAssumptionIds: ['a-high'],
      linkedExperimentIds: [],
      decidedAt: now,
    })
    expect(decisions[1]).toMatchObject({
      code: 'E-01',
      kind: 'experiment',
      statement: statementOf('E-01', '补充'),
      linkedAssumptionIds: [],
      linkedExperimentIds: ['e-1'],
    })
  })

  it('判断为空时用兜底文案', () => {
    expect(feedbackStatement({ code: 'A-01', judgment: '  ' })).toBe(
      statementOf('A-01', translate('package.feedbackEmptyJudgment')),
    )
  })

  it('statement 截断到 200、rationale 截断到 2000，均带省略号', () => {
    const longJudgment = '长'.repeat(400)
    const statement = feedbackStatement({ code: 'A-01', judgment: longJudgment })
    expect(statement.length).toBe(FEEDBACK_STATEMENT_MAX)
    expect(statement.startsWith(statementOf('A-01', ''))).toBe(true)
    expect(statement.endsWith('…')).toBe(true)

    const rationale = feedbackRationale('依'.repeat(3000))
    expect(rationale.length).toBe(FEEDBACK_RATIONALE_MAX)
    expect(rationale.endsWith('…')).toBe(true)
  })

  it('恰好在上限时不截断；截断不留下孤立代理项', () => {
    const prefix = statementOf('A-01', '')
    const exact = 'A'.repeat(FEEDBACK_STATEMENT_MAX - prefix.length)
    expect(feedbackStatement({ code: 'A-01', judgment: exact })).toBe(statementOf('A-01', exact))
    // 让表情符号正好跨过 200 的切点
    const emojiJudgment = 'x'.repeat(FEEDBACK_STATEMENT_MAX - prefix.length - 2) + '😀' + 'tail'
    const cut = feedbackStatement({ code: 'A-01', judgment: emojiJudgment })
    expect(cut.length).toBeLessThanOrEqual(FEEDBACK_STATEMENT_MAX)
    const lastUnit = cut.charCodeAt(cut.length - 2)
    expect(lastUnit < 0xd800 || lastUnit > 0xdbff).toBe(true)
  })

  it('statement 跟随界面语言：英文下不含中文', async () => {
    await setLocale('en')
    try {
      const statement = feedbackStatement({ code: 'A-01', judgment: 'agree' })
      expect(statement).toBe('Review A-01: agree')
      expect(statement).not.toMatch(/[\u4e00-\u9fff]/)
      expect(feedbackStatement({ code: 'A-01', judgment: '  ' })).toBe('Review A-01: (no verdict given)')
    } finally {
      await setLocale('zh-Hans')
    }
  })
})
