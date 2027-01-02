import { describe, expect, it } from 'vitest'
import {
  assumptionSchema,
  experimentSchema,
  ostNodeSchema,
  projectSchema,
  settingsRowSchema,
} from '@/schemas/entities'

const baseAssumption = {
  id: 'a1',
  projectId: 'p1',
  type: 'value',
  statement: '目标用户愿意为离线优先付出切换成本',
  impact: 3,
  risk: 2,
  createdAt: '2026-10-03T00:00:00.000Z',
  updatedAt: '2026-10-03T00:00:00.000Z',
} as const

describe('entity schemas — §9.2 类型与 Schema 同步', () => {
  it('fills defaults: confidence null / status open / priorityScore 0', () => {
    const parsed = assumptionSchema.parse(baseAssumption)
    expect(parsed.confidence).toBeNull()
    expect(parsed.status).toBe('open')
    expect(parsed.priorityScore).toBe(0)
  })

  it('rejects out-of-range impact', () => {
    expect(() => assumptionSchema.parse({ ...baseAssumption, impact: 6 })).toThrow()
    expect(() => assumptionSchema.parse({ ...baseAssumption, impact: 0 })).toThrow()
  })

  it('rejects unknown assumption types (8 类之外)', () => {
    expect(() => assumptionSchema.parse({ ...baseAssumption, type: 'foo' })).toThrow()
  })

  it('fills project defaults: description / status / deletedAt', () => {
    const parsed = projectSchema.parse({
      id: 'p1',
      name: '项目',
      createdAt: '2026-10-03T00:00:00.000Z',
      updatedAt: '2026-10-03T00:00:00.000Z',
    })
    expect(parsed.description).toBe('')
    expect(parsed.status).toBe('active')
    expect(parsed.deletedAt).toBeNull()
  })

  it('settingsRow is strict: secret-shaped fields are structurally impossible', () => {
    const ok = settingsRowSchema.parse({ key: 'app', updatedAt: '2026-10-03T00:00:00.000Z' })
    expect(ok.theme).toBe('system')
    expect(ok.language).toBe('zh-Hans')
    expect(() =>
      settingsRowSchema.parse({ key: 'app', updatedAt: '2026-10-03T00:00:00.000Z', apiKey: 'fake-key-x' }),
    ).toThrow()
    expect(() =>
      settingsRowSchema.parse({ key: 'app', updatedAt: '2026-10-03T00:00:00.000Z', bogus: 1 }),
    ).toThrow()
  })
})

describe('experimentSchema — 证据标注（v0.2.7）', () => {
  const baseExperiment = {
    id: 'e1',
    projectId: 'p1',
    assumptionId: null,
    hypothesis: '若提供模板，则首次导入时间减半',
    method: '5 位新用户可用性测试',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  } as const

  it('旧数据没有证据字段时补 null，不要求迁移', () => {
    const parsed = experimentSchema.parse(baseExperiment)
    expect(parsed.evidenceType).toBeNull()
    expect(parsed.evidenceStrength).toBeNull()
  })

  it('接受三类证据与三档强度', () => {
    for (const type of ['quote', 'behavioral', 'secondary'] as const) {
      for (const strength of ['weak', 'medium', 'strong'] as const) {
        const parsed = experimentSchema.parse({ ...baseExperiment, evidenceType: type, evidenceStrength: strength })
        expect(parsed.evidenceType).toBe(type)
        expect(parsed.evidenceStrength).toBe(strength)
      }
    }
  })

  it('拒绝枚举之外的值', () => {
    expect(() => experimentSchema.parse({ ...baseExperiment, evidenceType: 'rumor' })).toThrow()
    expect(() => experimentSchema.parse({ ...baseExperiment, evidenceStrength: 'extreme' })).toThrow()
  })
})

describe('assumptionSchema / ostNodeSchema — 参考资料出处（v0.3.1）', () => {
  const source = {
    id: 's1',
    title: '访谈 07：价格敏感',
    url: 'https://example.com/07',
    excerpt: '超过 330 我就不会续了。',
    summary: '价格敏感。',
    keyPoints: [{ text: '可接受上限约 330 元', quote: '超过 330 我就不会续了' }],
    addedAt: '2026-12-01T00:00:00.000Z',
  }
  const baseOstNode = {
    id: 'n1',
    projectId: 'p1',
    type: 'opportunity',
    parentId: 'o1',
    title: '养宠家庭想喂鲜食但没时间做',
    createdAt: '2026-12-01T00:00:00.000Z',
  } as const

  it('旧数据没有 sources 时补空数组（假设与 OST 节点），不要求迁移', () => {
    expect(assumptionSchema.parse(baseAssumption).sources).toEqual([])
    expect(ostNodeSchema.parse(baseOstNode).sources).toEqual([])
  })

  it('带 sources 的数据往返后字段完整保留', () => {
    const assumption = assumptionSchema.parse({ ...baseAssumption, sources: [source] })
    expect(assumptionSchema.parse(JSON.parse(JSON.stringify(assumption)))).toEqual(assumption)
    expect(assumption.sources[0].keyPoints[0].quote).toBe('超过 330 我就不会续了')

    const node = ostNodeSchema.parse({ ...baseOstNode, sources: [source] })
    expect(ostNodeSchema.parse(JSON.parse(JSON.stringify(node)))).toEqual(node)
  })

  it('沿用同一上限：不允许超过 20 条素材', () => {
    const many = Array.from({ length: 21 }, (_, index) => ({ ...source, id: `s${index}` }))
    expect(() => assumptionSchema.parse({ ...baseAssumption, sources: many })).toThrow()
    expect(() => ostNodeSchema.parse({ ...baseOstNode, sources: many })).toThrow()
  })
})
