import { describe, expect, it } from 'vitest'
import { STALE_AFTER_DAYS, staleDays } from '@/lib/staleness'
import type { Experiment } from '@/schemas/entities'

const NOW = new Date('2026-03-01T00:00:00.000Z')

function experiment(over: Partial<Experiment>): Experiment {
  return {
    id: 'e1',
    projectId: 'proj',
    assumptionId: null,
    hypothesis: 'h',
    method: 'm',
    successCriteria: null,
    status: 'planned',
    result: null,
    outcome: null,
    evidenceType: null,
    evidenceStrength: null,
    ifSupported: null,
    ifRefuted: null,
    sources: [],
    metric: '',
    actualValue: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...over,
  }
}

const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString()

describe('staleDays', () => {
  it('达到阈值就返回天数', () => {
    expect(staleDays(experiment({ updatedAt: daysAgo(STALE_AFTER_DAYS) }), NOW)).toBe(STALE_AFTER_DAYS)
    expect(staleDays(experiment({ updatedAt: daysAgo(30) }), NOW)).toBe(30)
  })

  it('未到阈值返回 null', () => {
    expect(staleDays(experiment({ updatedAt: daysAgo(STALE_AFTER_DAYS - 1) }), NOW)).toBeNull()
  })

  it('running 也算停滞，completed / dropped 不算', () => {
    expect(staleDays(experiment({ status: 'running', updatedAt: daysAgo(20) }), NOW)).toBe(20)
    expect(staleDays(experiment({ status: 'completed', updatedAt: daysAgo(20) }), NOW)).toBeNull()
    expect(staleDays(experiment({ status: 'dropped', updatedAt: daysAgo(20) }), NOW)).toBeNull()
  })

  it('时间戳无法解析时不报错、不提醒', () => {
    expect(staleDays(experiment({ updatedAt: 'not-a-date' }), NOW)).toBeNull()
  })
})
