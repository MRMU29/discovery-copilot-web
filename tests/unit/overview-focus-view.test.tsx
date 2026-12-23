// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { assumptionSchema, decisionSchema } from '@/schemas/entities'

const state = vi.hoisted(() => ({ data: null as unknown }))

vi.mock('@/app/hooks/useProjectWorkspace', () => ({
  useProjectOverview: () => state.data,
}))
vi.mock('@/components/plugins/PluginWidgets', () => ({
  PluginWidgets: () => null,
}))

const { default: Overview } = await import('@/pages/project/Overview')

const NOW = '2026-12-20T10:00:00.000Z'

function dataWith(assumptions: unknown[], decisions: unknown[]) {
  return {
    assumptions,
    experiments: [],
    decisions,
    nodes: [],
    ost: 0,
    reports: 0,
    staleExperimentCount: 0,
    health: {
      assumptionsWithEvidence: 0,
      assumptionsTotal: assumptions.length,
      experimentsWithThreshold: 0,
      experimentsTotal: 0,
      contestedOpportunities: 0,
      opportunitiesTotal: 0,
      decisionsWithEvidence: 0,
      decisionsTotal: decisions.length,
    },
  }
}

const renderOverview = () =>
  render(
    <MemoryRouter>
      <Overview projectId="p1" />
    </MemoryRouter>,
  )

afterEach(cleanup)

describe('Overview 重点聚焦区块', () => {
  it('有数据时渲染优先假设 Top 5 与最近决策，链接正确', () => {
    state.data = dataWith(
      [
        assumptionSchema.parse({
          id: 'a1',
          projectId: 'p1',
          type: 'value',
          statement: '冷链 72 小时仍新鲜',
          impact: 4,
          risk: 4,
          priorityScore: 16,
          status: 'open',
          createdAt: NOW,
          updatedAt: NOW,
        }),
      ],
      [
        decisionSchema.parse({
          id: 'd1',
          projectId: 'p1',
          statement: '先做假门测试',
          decidedAt: '2026-12-19T08:00:00.000Z',
          status: 'active',
          createdAt: NOW,
          updatedAt: NOW,
        }),
      ],
    )
    renderOverview()
    expect(screen.getByRole('heading', { name: '优先假设 Top 5' })).toBeInTheDocument()
    const priorityLink = screen.getByRole('link', { name: /冷链 72 小时仍新鲜/ })
    expect(priorityLink).toHaveAttribute('href', '/project/p1/assumptions?focus=a1')
    expect(priorityLink).toHaveTextContent('优先分 16.00')
    expect(screen.getByRole('heading', { name: '最近决策' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /先做假门测试/ })).toHaveAttribute('href', '/project/p1/decisions')
    expect(screen.getByText('2026-12-19')).toBeInTheDocument()
  })

  it('无 open/testing 假设或无 active 决策时对应区块不渲染', () => {
    state.data = dataWith(
      [
        assumptionSchema.parse({
          id: 'a2',
          projectId: 'p1',
          type: 'value',
          statement: '已归档假设',
          impact: 3,
          risk: 3,
          priorityScore: 9,
          status: 'archived',
          createdAt: NOW,
          updatedAt: NOW,
        }),
      ],
      [
        decisionSchema.parse({
          id: 'd2',
          projectId: 'p1',
          statement: '已推翻决策',
          decidedAt: NOW,
          status: 'superseded',
          createdAt: NOW,
          updatedAt: NOW,
        }),
      ],
    )
    renderOverview()
    expect(screen.queryByRole('heading', { name: '优先假设 Top 5' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '最近决策' })).not.toBeInTheDocument()
  })
})
