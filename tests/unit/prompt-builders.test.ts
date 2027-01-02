import { describe, expect, it } from 'vitest'
import {
  buildExperimentPrompt,
  buildExtractSourcePrompt,
  buildIdentifyPrompt,
  EXTRACT_EXCERPT_LIMIT,
  EXTRACT_EXISTING_MAX,
  EXTRACT_EXISTING_TEXT_LIMIT,
} from '@/ai/prompts/builders'

const CONTEXT = '面向自由职业者的 AI 记账助手：自动导入发票、分类支出、生成报税草稿。目标用户每月开票 20–100 张。'

describe('buildIdentifyPrompt', () => {
  const bundle = buildIdentifyPrompt({ projectName: 'AI 记账', context: CONTEXT })

  it('produces a versioned bundle with all three shared fields', () => {
    expect(bundle.id).toBe('identify-assumptions')
    expect(bundle.version).toBe('1.2.0')
    expect(bundle.instruction.trim()).not.toBe('')
    expect(bundle.inputBlock.trim()).not.toBe('')
    expect(bundle.relayText.trim()).not.toBe('')
  })

  it('shares the same instruction between BYOK system and relay text', () => {
    expect(bundle.relayText).toContain(bundle.instruction)
    expect(bundle.relayText).toContain(bundle.inputBlock)
  })

  it('instruction carries the output schema and the JSON-only rule', () => {
    expect(bundle.instruction).toContain('八个风险类别')
    expect(bundle.instruction).toContain('{"assumptions":[')
    expect(bundle.instruction).toContain('只输出一个 JSON 对象')
  })

  it('input block carries project name and context', () => {
    expect(bundle.inputBlock).toContain('项目名称：AI 记账')
    expect(bundle.inputBlock).toContain(CONTEXT)
  })

  it('relay text ends with the output rule and a few-shot example', () => {
    expect(bundle.relayText).toContain('## 待处理输入')
    expect(bundle.relayText).toContain('## 输出示例')
    expect(bundle.relayText).toContain('suggestedImpact')
  })
})

describe('buildExperimentPrompt', () => {
  const bundle = buildExperimentPrompt({
    projectName: 'AI 记账',
    assumption: {
      statement: '自由职业者愿意为自动报税整理支付每月 10 元',
      type: 'value',
      impact: 4,
      risk: 4,
      confidence: null,
    },
    context: '只有网页端，希望一周内得到结论',
  })

  it('registers under design-experiments with all three fields', () => {
    expect(bundle.id).toBe('design-experiments')
    expect(bundle.version).toBe('1.4.0')
    expect(bundle.instruction).toContain('{"experiments":[')
    expect(bundle.relayText).toContain(bundle.inputBlock)
  })

  it('renders the assumption block with the Chinese category label', () => {
    expect(bundle.inputBlock).toContain('风险类别：value（价值）')
    expect(bundle.inputBlock).toContain('自由职业者愿意为自动报税整理支付每月 10 元')
  })

  it('renders confidence as 未评估 when null and as a percent otherwise', () => {
    expect(bundle.inputBlock).toContain('信心 未评估')
    const evaluated = buildExperimentPrompt({
      assumption: {
        statement: '另一个假设',
        type: 'usability',
        impact: 3,
        risk: 3,
        confidence: 0.4,
      },
      context: CONTEXT,
    })
    expect(evaluated.inputBlock).toContain('信心 40%')
  })

  it('includes a fake-door few-shot example in the relay text', () => {
    expect(bundle.relayText).toContain('假门测试')
    expect(bundle.relayText).toContain('successCriteria')
  })
})

describe('buildExtractSourcePrompt', () => {
  const SOURCE = {
    title: '访谈 07：价格敏感',
    url: 'https://example.com/interview-07',
    excerpt: '超过 330 我就不会续了，要是能按周配送我倒是可以考虑。',
  }
  const bundle = buildExtractSourcePrompt({
    projectName: '鲜食订阅',
    projectDescription: '面向城市养宠家庭的鲜食订阅服务',
    source: SOURCE,
    existingOpportunityTitles: ['想喂鲜食但没时间做'],
    existingAssumptionStatements: ['用户愿意为按周配送付费'],
  })

  it('registers under extract-source 1.0.0 with all three shared fields', () => {
    expect(bundle.id).toBe('extract-source')
    expect(bundle.version).toBe('1.0.0')
    expect(bundle.instruction.trim()).not.toBe('')
    expect(bundle.inputBlock.trim()).not.toBe('')
    expect(bundle.relayText.trim()).not.toBe('')
    expect(bundle.relayText).toContain(bundle.instruction)
    expect(bundle.relayText).toContain(bundle.inputBlock)
  })

  it('instruction demands source-only output in the two-group JSON shape without confidence', () => {
    expect(bundle.instruction).toContain('只依据给定素材原文')
    expect(bundle.instruction).toContain('{"opportunities":[{"title":"..."}],"assumptions":[{"statement":"...","type":"value","impact":3,"risk":4}]}')
    expect(bundle.instruction).toContain('不得输出 confidence')
    expect(bundle.instruction).toContain('空数组')
    expect(bundle.instruction).toContain('去重')
    expect(bundle.relayText).toContain('## 输出示例')
  })

  it('input block carries project, source and the existing titles as dedupe references', () => {
    expect(bundle.inputBlock).toContain('项目名称：鲜食订阅')
    expect(bundle.inputBlock).toContain('面向城市养宠家庭的鲜食订阅服务')
    expect(bundle.inputBlock).toContain('## 素材标题\n访谈 07：价格敏感')
    expect(bundle.inputBlock).toContain('## 素材出处\nhttps://example.com/interview-07')
    expect(bundle.inputBlock).toContain(SOURCE.excerpt)
    expect(bundle.inputBlock).toContain('## 项目已有机会标题（去重参考）\n- 想喂鲜食但没时间做')
    expect(bundle.inputBlock).toContain('## 项目已有假设陈述（去重参考）\n- 用户愿意为按周配送付费')
  })

  it('shows placeholder text when the dedupe lists are absent and tolerates missing url', () => {
    const bare = buildExtractSourcePrompt({ source: { title: '会议纪要', excerpt: '用户说太贵了' } })
    expect(bare.inputBlock).not.toContain('项目名称：')
    expect(bare.inputBlock).not.toContain('## 素材出处')
    expect(bare.inputBlock).toContain('## 项目已有机会标题（去重参考）\n（暂无）')
    expect(bare.inputBlock).toContain('## 项目已有假设陈述（去重参考）\n（暂无）')
  })

  it('truncates long excerpts and caps the dedupe lists so the prompt cannot blow up', () => {
    const long = buildExtractSourcePrompt({
      source: { title: '长文', excerpt: '字'.repeat(EXTRACT_EXCERPT_LIMIT + 500) },
      existingOpportunityTitles: Array.from({ length: EXTRACT_EXISTING_MAX + 10 }, (_, i) => `已有机会 ${i}`),
      existingAssumptionStatements: ['陈述'.repeat(EXTRACT_EXISTING_TEXT_LIMIT)],
    })
    expect(long.inputBlock).toContain('字'.repeat(EXTRACT_EXCERPT_LIMIT))
    expect(long.inputBlock).not.toContain('字'.repeat(EXTRACT_EXCERPT_LIMIT + 1))
    expect(long.inputBlock).toContain(`- 已有机会 ${EXTRACT_EXISTING_MAX - 1}`)
    expect(long.inputBlock).not.toContain(`- 已有机会 ${EXTRACT_EXISTING_MAX}`)
    expect(long.inputBlock).toContain(
      `- ${'陈述'.repeat(EXTRACT_EXISTING_TEXT_LIMIT).slice(0, EXTRACT_EXISTING_TEXT_LIMIT - 1)}…`,
    )
  })
})
