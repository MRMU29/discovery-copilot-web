// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import 'fake-indexeddb/auto'
import { resetDb } from '@/db/db'
import {
  buildFeedbackDecisions,
  extractReviewManifest,
  parseReviewFeedback,
  resolveReviewFeedback,
} from '@/lib/review-feedback'
import { translate } from '@/lib/i18n'
import { createAssumption } from '@/services/assumptions'
import { createDecision, listDecisionsByProject } from '@/services/decisions'
import { createExperiment } from '@/services/experiments'
import { createProject } from '@/services/projects'
import { buildProjectPackage } from '@/services/project-package'

beforeEach(async () => {
  await resetDb()
})

describe('评审包回填 → 决策日志（集成）', () => {
  it('评审包 HTML → manifest → 回填解析 → createDecision 落库，links 指向正确条目', async () => {
    const project = await createProject({ name: '回填项目' })
    // 低优先分先创建；评审包编号按优先分降序。
    const low = await createAssumption(project.id, {
      type: 'value',
      statement: '低优先假设：用户愿意分享',
      impact: 2,
      risk: 2,
    })
    const high = await createAssumption(project.id, {
      type: 'value',
      statement: '高优先假设：愿意为自动对账付费',
      impact: 5,
      risk: 4,
    })
    const experiment = await createExperiment(project.id, {
      hypothesis: '若提供试用则付费转化提升',
      method: '假门测试',
    })

    const reviewPkg = await buildProjectPackage(project.id, 'review')
    expect(reviewPkg.ok).toBe(true)
    if (!reviewPkg.ok) return
    const manifest = extractReviewManifest(reviewPkg.html)
    expect(manifest).not.toBeNull()
    if (!manifest) return
    // 高优先分假设应是 A-01，低优先分是 A-02，实验是 E-01
    expect(manifest.assumptions).toEqual([
      { code: 'A-01', id: high.id },
      { code: 'A-02', id: low.id },
    ])
    expect(manifest.experiments).toEqual([{ code: 'E-01', id: experiment.id }])

    const standardPkg = await buildProjectPackage(project.id, 'standard')
    expect(standardPkg.ok).toBe(true)
    if (standardPkg.ok) expect(extractReviewManifest(standardPkg.html)).toBeNull()

    const feedback = [
      '编号 | 判断 | 依据',
      'A-1 | 不同意 | 访谈样本只有 2 人，不足以支撑付费结论',
      '| E-01 | 补充 | 建议先做假门测试再投入开发 |',
      'A-09 | 同意 | 评审包中不存在这个编号',
    ].join('\r\n')
    const parsed = parseReviewFeedback(feedback)
    expect(parsed.items).toHaveLength(3)
    expect(parsed.ignoredLines).toEqual(['编号 | 判断 | 依据'])

    const resolved = resolveReviewFeedback(parsed.items, manifest)
    expect(resolved.map((item) => item.matched)).toEqual([true, true, false])

    const now = '2026-12-31T08:00:00.000Z'
    const decisions = buildFeedbackDecisions(resolved, now)
    expect(decisions).toHaveLength(2)

    for (const decision of decisions) {
      await createDecision(project.id, {
        statement: decision.statement,
        rationale: decision.rationale,
        linkedAssumptionIds: decision.linkedAssumptionIds,
        linkedExperimentIds: decision.linkedExperimentIds,
      })
    }

    const rows = await listDecisionsByProject(project.id)
    expect(rows).toHaveLength(2)
    expect(rows.every((row) => row.status === 'active')).toBe(true)

    const assumptionDecision = rows.find((row) => row.statement.includes('A-01'))
    expect(assumptionDecision).toBeDefined()
    expect(assumptionDecision?.statement).toBe(translate('package.feedbackStatement', { code: 'A-01', judgment: '不同意' }))
    expect(assumptionDecision?.rationale).toBe('访谈样本只有 2 人，不足以支撑付费结论')
    expect(assumptionDecision?.linkedAssumptionIds).toEqual([high.id])
    expect(assumptionDecision?.linkedExperimentIds).toEqual([])

    const experimentDecision = rows.find((row) => row.statement.includes('E-01'))
    expect(experimentDecision).toBeDefined()
    expect(experimentDecision?.statement).toBe(translate('package.feedbackStatement', { code: 'E-01', judgment: '补充' }))
    expect(experimentDecision?.rationale).toBe('建议先做假门测试再投入开发')
    expect(experimentDecision?.linkedAssumptionIds).toEqual([])
    expect(experimentDecision?.linkedExperimentIds).toEqual([experiment.id])
  })
})
