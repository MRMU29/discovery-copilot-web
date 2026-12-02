// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { AssumptionCard } from '@/pages/project/assumptions/AssumptionCard'
import type { Assumption } from '@/schemas/entities'

// vi.mock 会被提升到文件顶部，工厂里只能用 hoisted 出来的引用。
const { updateAssumption } = vi.hoisted(() => ({ updateAssumption: vi.fn(async () => undefined) }))

vi.mock('@/services/assumptions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/assumptions')>()
  return { ...actual, updateAssumption }
})

afterEach(() => {
  cleanup()
  updateAssumption.mockClear()
})

const assumption: Assumption = {
  id: 'a1',
  projectId: 'p1',
  statement: '用户愿意为自动整理付月费',
  type: 'value',
  impact: 4,
  risk: 3,
  confidence: 0.5,
  priorityScore: 6,
  status: 'open',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
} as Assumption

describe('AssumptionCard — 移入「已排除」时的定位回调', () => {
  it('状态改成「已证伪」后通知父级（那条会从列表消失）', async () => {
    const onInvalidated = vi.fn()
    render(<AssumptionCard assumption={assumption} highlighted={false} onInvalidated={onInvalidated} />)

    await userEvent.selectOptions(screen.getByLabelText('状态'), 'invalidated')

    expect(updateAssumption).toHaveBeenCalledWith('a1', { status: 'invalidated' }, { changedBy: 'user' })
    expect(onInvalidated).toHaveBeenCalledTimes(1)
  })

  it('其他状态不触发定位', async () => {
    const onInvalidated = vi.fn()
    render(<AssumptionCard assumption={assumption} highlighted={false} onInvalidated={onInvalidated} />)

    await userEvent.selectOptions(screen.getByLabelText('状态'), 'validated')

    expect(updateAssumption).toHaveBeenCalledTimes(1)
    expect(onInvalidated).not.toHaveBeenCalled()
  })

  it('父级不传回调时也只更新状态，不报错', async () => {
    render(<AssumptionCard assumption={assumption} highlighted={false} />)

    await userEvent.selectOptions(screen.getByLabelText('状态'), 'invalidated')

    expect(updateAssumption).toHaveBeenCalledTimes(1)
  })
})
