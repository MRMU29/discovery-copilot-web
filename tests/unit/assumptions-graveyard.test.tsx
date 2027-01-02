// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import '@testing-library/jest-dom/vitest'
import Assumptions from '@/pages/project/Assumptions'
import { translate } from '@/lib/i18n'
import type { Assumption } from '@/schemas/entities'

const state = vi.hoisted(() => ({
  assumptions: [] as unknown[],
  experiments: [] as unknown[],
}))

vi.mock('@/app/hooks/useProjectWorkspace', () => ({
  useAssumptions: () => state.assumptions,
  useExperiments: () => state.experiments,
}))
vi.mock('@/app/hooks/useProjects', () => ({ useProject: () => ({ id: 'p1', name: '测试项目' }) }))
// 矩阵用 recharts 的 ResponsiveContainer，jsdom 里没有布局尺寸；这里只测墓地筛选，换成空壳。
vi.mock('@/pages/project/assumptions/PriorityMatrix', () => ({
  PriorityMatrix: () => null,
  MatrixTable: () => null,
}))

const T0 = '2026-12-01T00:00:00.000Z'

function assumption(over: Partial<Assumption> & { id: string }): Assumption {
  return {
    projectId: 'p1',
    type: 'value',
    statement: `假设 ${over.id}`,
    impact: 3,
    risk: 3,
    confidence: null,
    priorityScore: 9,
    status: 'open',
    sources: [],
    createdAt: T0,
    updatedAt: T0,
    ...over,
  }
}

afterEach(() => {
  cleanup()
  state.assumptions = []
  state.experiments = []
})

function renderPage() {
  state.assumptions = [
    assumption({ id: 'live-value', type: 'value', statement: '仍在验证的价值假设', status: 'open' }),
    assumption({ id: 'live-feas', type: 'feasibility', statement: '仍在验证的可行性假设', status: 'testing' }),
    assumption({ id: 'grave-value', type: 'value', statement: '被推翻的价值假设', status: 'invalidated' }),
    assumption({ id: 'grave-viab', type: 'viability', statement: '被推翻的商业模式假设', status: 'invalidated' }),
  ]
  state.experiments = []
  return render(
    <MemoryRouter>
      <Assumptions projectId="p1" />
    </MemoryRouter>,
  )
}

describe('Assumptions — 墓地按风险类型筛选', () => {
  it('默认「全部类型」：墓地里两条都在，选项含全部类型 + 8 类', async () => {
    renderPage()
    const select = screen.getByLabelText(/按类型筛选/)
    expect(within(select).getAllByRole('option')).toHaveLength(9)
    expect(within(select).getByRole('option', { name: translate('graveyard.filterAll') })).toBeInTheDocument()
    expect(screen.getByText('被推翻的价值假设')).toBeInTheDocument()
    expect(screen.getByText('被推翻的商业模式假设')).toBeInTheDocument()
    expect(screen.queryByText(/显示 \d+ \/ \d+ 条/)).not.toBeInTheDocument()
  })

  it('选一个类型只留墓地里该类型的条目，不影响上方 live 列表', async () => {
    renderPage()
    await userEvent.selectOptions(screen.getByLabelText(/按类型筛选/), 'value')

    expect(screen.getByText('被推翻的价值假设')).toBeInTheDocument()
    expect(screen.queryByText('被推翻的商业模式假设')).not.toBeInTheDocument()
    // live 列表两条都还在（它们不属于墓地筛选）
    expect(screen.getByText('仍在验证的价值假设')).toBeInTheDocument()
    expect(screen.getByText('仍在验证的可行性假设')).toBeInTheDocument()
    expect(screen.getByText(translate('graveyard.filterSummary', { shown: 1, total: 2 }))).toBeInTheDocument()
  })

  it('该类型下没有被推翻的假设 → 一行空态文案，切回全部类型后恢复', async () => {
    renderPage()
    const select = screen.getByLabelText(/按类型筛选/)

    await userEvent.selectOptions(select, 'legal')
    expect(screen.getByText(translate('graveyard.filterNone'))).toBeInTheDocument()
    expect(screen.queryByText('被推翻的价值假设')).not.toBeInTheDocument()
    expect(screen.queryByText('被推翻的商业模式假设')).not.toBeInTheDocument()
    // live 列表同样不受影响
    expect(screen.getByText('仍在验证的价值假设')).toBeInTheDocument()

    await userEvent.selectOptions(select, 'all')
    expect(screen.queryByText(translate('graveyard.filterNone'))).not.toBeInTheDocument()
    expect(screen.getByText('被推翻的价值假设')).toBeInTheDocument()
    expect(screen.getByText('被推翻的商业模式假设')).toBeInTheDocument()
  })
})
