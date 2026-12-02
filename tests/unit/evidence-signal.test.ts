import { describe, expect, it } from 'vitest'
import { isConfidenceEvidenceMismatch, strongestEvidenceByAssumption } from '@/lib/evidence-signal'
import type { Experiment } from '@/schemas/entities'

function experiment(over: Partial<Experiment> & { id: string }): Experiment {
  return {
    projectId: 'p1',
    assumptionId: 'a1',
    hypothesis: 'x',
    method: 'x',
    successCriteria: null,
    status: 'completed',
    result: null,
    outcome: 'supported',
    metric: '',
    actualValue: '',
    evidenceType: null,
    evidenceStrength: null,
    ifSupported: null,
    ifRefuted: null,
    sources: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...over,
  } as Experiment
}

describe('strongestEvidenceByAssumption', () => {
  it('同一假设下取最强的一条', () => {
    const map = strongestEvidenceByAssumption([
      experiment({ id: 'e1', evidenceStrength: 'weak' }),
      experiment({ id: 'e2', evidenceStrength: 'strong' }),
      experiment({ id: 'e3', evidenceStrength: 'medium' }),
    ])
    expect(map.get('a1')).toBe('strong')
  })

  it('「未标注」不会盖掉已标注的档位', () => {
    const map = strongestEvidenceByAssumption([
      experiment({ id: 'e1', evidenceStrength: 'medium' }),
      experiment({ id: 'e2', evidenceStrength: null }),
    ])
    expect(map.get('a1')).toBe('medium')
  })

  it('没有结论的实验不算证据，也不产生条目之外的 key', () => {
    const map = strongestEvidenceByAssumption([
      experiment({ id: 'e1', outcome: null, evidenceStrength: 'strong' }),
      experiment({ id: 'e2', assumptionId: null, evidenceStrength: 'strong' }),
    ])
    expect(map.size).toBe(0)
  })

  it('有实验但全部未标注时记 null（区别于「没有实验」的 undefined）', () => {
    const map = strongestEvidenceByAssumption([experiment({ id: 'e1', evidenceStrength: null })])
    expect(map.get('a1')).toBeNull()
  })
})

describe('isConfidenceEvidenceMismatch', () => {
  it('高置信 + 弱/缺失证据才提示', () => {
    expect(isConfidenceEvidenceMismatch(0.8, 'weak')).toBe(true)
    expect(isConfidenceEvidenceMismatch(0.8, null)).toBe(true)
    expect(isConfidenceEvidenceMismatch(0.8, undefined)).toBe(true)
    expect(isConfidenceEvidenceMismatch(0.8, 'medium')).toBe(false)
    expect(isConfidenceEvidenceMismatch(0.8, 'strong')).toBe(false)
  })

  it('低置信或未评估不提示', () => {
    expect(isConfidenceEvidenceMismatch(0.5, 'weak')).toBe(false)
    expect(isConfidenceEvidenceMismatch(null, undefined)).toBe(false)
  })

  it('70% 是阈值本身，算作高置信', () => {
    expect(isConfidenceEvidenceMismatch(0.7, undefined)).toBe(true)
    expect(isConfidenceEvidenceMismatch(0.69, undefined)).toBe(false)
  })
})
