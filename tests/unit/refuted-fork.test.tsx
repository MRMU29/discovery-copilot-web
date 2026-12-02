// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { RefutedForkDialog } from '@/pages/project/experiments/RefutedForkDialog'
import type { Assumption, Experiment } from '@/schemas/entities'

const { createDecision, updateAssumption } = vi.hoisted(() => ({
  createDecision: vi.fn(async () => ({ id: 'd1' })),
  updateAssumption: vi.fn(async () => ({ id: 'a1' })),
}))

vi.mock('@/services/decisions', () => ({ createDecision }))
vi.mock('@/services/assumptions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/assumptions')>()
  return { ...actual, updateAssumption }
})

afterEach(() => {
  cleanup()
  createDecision.mockClear()
  updateAssumption.mockClear()
})

const experiment = {
  id: 'e1',
  projectId: 'p1',
  assumptionId: 'a1',
  hypothesis: '若提供模板，则首次导入时间减半',
  method: '可用性测试',
  successCriteria: '≥ 9/12 达标',
  status: 'completed',
  result: '只有 4/12 达标',
  outcome: 'refuted',
  metric: '',
  actualValue: '',
  evidenceType: 'behavioral',
  evidenceStrength: 'strong',
  ifSupported: null,
  ifRefuted: null,
  sources: [],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
} as Experiment

const assumption = {
  id: 'a1',
  projectId: 'p1',
  statement: '用户能自己完成首次导入',
  type: 'usability',
  impact: 4,
  risk: 3,
  confidence: 0.8,
  priorityScore: 5,
  status: 'open',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
} as Assumption

function setup() {
  const onClose = vi.fn()
  const onDone = vi.fn()
  render(<RefutedForkDialog open experiment={experiment} assumption={assumption} onClose={onClose} onDone={onDone} />)
  return { onClose, onDone }
}

describe('RefutedForkDialog', () => {
  it('「移入已排除」：写一条决策，并把假设标为已证伪', async () => {
    const { onDone } = setup()

    await userEvent.click(screen.getByRole('radio', { name: /移入已排除/ }))
    await userEvent.click(screen.getByRole('button', { name: '记录决定' }))

    expect(createDecision).toHaveBeenCalledTimes(1)
    const [projectId, input] = createDecision.mock.calls[0] as unknown as [string, Record<string, unknown>]
    expect(projectId).toBe('p1')
    expect(input.statement).toContain('用户能自己完成首次导入')
    expect(input.linkedAssumptionIds).toEqual(['a1'])
    expect(input.linkedExperimentIds).toEqual(['e1'])

    expect(updateAssumption).toHaveBeenCalledWith('a1', { status: 'invalidated' }, { changedBy: 'user' })
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('「修正后重试」：假设回到验证中，状态不被标成已证伪', async () => {
    setup()

    await userEvent.click(screen.getByRole('radio', { name: /修正假设后重试/ }))
    await userEvent.click(screen.getByRole('button', { name: '记录决定' }))

    expect(updateAssumption).toHaveBeenCalledWith('a1', { status: 'testing' }, { changedBy: 'user' })
  })

  it('「接受风险」：只留决策，不动假设状态', async () => {
    setup()

    await userEvent.click(screen.getByRole('radio', { name: /接受风险/ }))
    await userEvent.click(screen.getByRole('button', { name: '记录决定' }))

    expect(createDecision).toHaveBeenCalledTimes(1)
    expect(updateAssumption).not.toHaveBeenCalled()
  })
})
