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
  sources: [],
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

describe('AssumptionCard — 假设级参考资料入口（v0.3.1）', () => {
  it('默认显示「参考资料（0）」，点开渲染空状态', async () => {
    render(<AssumptionCard assumption={assumption} highlighted={false} />)
    const trigger = screen.getByRole('button', { name: '参考资料（0）' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText(/还没有资料/)).toBeInTheDocument()
  })

  it('有素材时按钮带计数，点开看到标题与逐字引用', async () => {
    const withSources: Assumption = {
      ...assumption,
      sources: [
        {
          id: 's1',
          title: '用户访谈 01：为什么不自己做饭',
          url: '',
          excerpt: '下班到家都八点了。',
          summary: '工作日晚间没时间自制鲜食。',
          keyPoints: [{ text: '时间成本高', quote: '一周就放弃了' }],
          addedAt: '2026-12-02T00:00:00.000Z',
        },
      ],
    }
    render(<AssumptionCard assumption={withSources} highlighted={false} />)
    await userEvent.click(screen.getByRole('button', { name: '参考资料（1）' }))
    expect(screen.getByText('用户访谈 01：为什么不自己做饭')).toBeInTheDocument()
    expect(screen.getByText(/一周就放弃了/)).toBeInTheDocument()
  })
})
