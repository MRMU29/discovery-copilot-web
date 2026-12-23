import { describe, expect, it } from 'vitest'
import { buildPortfolioPulse, STALE_EXPERIMENT_MS } from '@/lib/portfolio-pulse'
import { assumptionSchema, experimentSchema, projectSchema } from '@/schemas/entities'

const NOW = '2026-12-20T10:00:00.000Z'
const nowMs = Date.parse(NOW)
const staleIso = new Date(nowMs - STALE_EXPERIMENT_MS - 1).toISOString()
const boundaryIso = new Date(nowMs - STALE_EXPERIMENT_MS).toISOString()

const project = (id: string, status: 'active' | 'archived' = 'active') =>
  projectSchema.parse({ id, name: id, status, createdAt: NOW, updatedAt: NOW })

const assumption = (id: string, projectId: string, status: string) =>
  assumptionSchema.parse({
    id,
    projectId,
    type: 'value',
    statement: id,
    impact: 3,
    risk: 3,
    priorityScore: 10,
    status,
    createdAt: NOW,
    updatedAt: NOW,
  })

const experiment = (id: string, projectId: string, status: string, updatedAt: string) =>
  experimentSchema.parse({
    id,
    projectId,
    hypothesis: id,
    method: 'm',
    status,
    updatedAt,
    createdAt: NOW,
  })

describe('portfolio-pulse', () => {
  it('archived 计入 projects 但不计入 activeProjects', () => {
    const pulse = buildPortfolioPulse({
      projects: [project('p1'), project('p2', 'archived')],
      assumptions: [],
      experiments: [],
      nowMs,
    })
    expect(pulse.projects).toBe(2)
    expect(pulse.activeProjects).toBe(1)
  })

  it('只统计属于传入项目的假设与实验', () => {
    const pulse = buildPortfolioPulse({
      projects: [project('p1')],
      assumptions: [
        assumption('a1', 'p1', 'open'),
        assumption('a2', 'p1', 'testing'),
        assumption('a3', 'p-other', 'open'),
      ],
      experiments: [
        experiment('e1', 'p1', 'running', NOW),
        experiment('e2', 'p-other', 'running', staleIso),
      ],
      nowMs,
    })
    expect(pulse.openAssumptions).toBe(1)
    expect(pulse.experimentsRunning).toBe(1)
    expect(pulse.staleExperiments).toBe(0)
  })

  it('open / running 过滤，14 天边界与 dashboard.summary 一致（严格小于）', () => {
    const pulse = buildPortfolioPulse({
      projects: [project('p1'), project('p2', 'archived')],
      assumptions: [
        assumption('a1', 'p1', 'open'),
        assumption('a2', 'p2', 'open'),
        assumption('a3', 'p1', 'validated'),
        assumption('a4', 'p1', 'archived'),
      ],
      experiments: [
        experiment('e1', 'p1', 'running', staleIso),
        experiment('e2', 'p2', 'running', boundaryIso),
        experiment('e3', 'p1', 'completed', staleIso),
        experiment('e4', 'p1', 'planned', staleIso),
      ],
      nowMs,
    })
    expect(pulse).toEqual({
      projects: 2,
      activeProjects: 1,
      openAssumptions: 2,
      experimentsRunning: 2,
      staleExperiments: 1,
    })
  })

  it('空数组全 0', () => {
    expect(buildPortfolioPulse({ projects: [], assumptions: [], experiments: [], nowMs })).toEqual({
      projects: 0,
      activeProjects: 0,
      openAssumptions: 0,
      experimentsRunning: 0,
      staleExperiments: 0,
    })
  })
})
