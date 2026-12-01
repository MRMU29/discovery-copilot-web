import { describe, expect, it } from 'vitest'
import { assumptionSchema, experimentSchema, projectSchema, settingsRowSchema } from '@/schemas/entities'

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
      settingsRowSchema.parse({ key: 'app', updatedAt: '2026-10-03T00:00:00.000Z', apiKey: 'sk-x' }),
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
