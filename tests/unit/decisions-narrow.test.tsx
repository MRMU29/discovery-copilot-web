// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import Decisions from '@/pages/project/Decisions'
import type { Decision } from '@/schemas/entities'

const board = vi.hoisted(() => ({ data: undefined as unknown }))

vi.mock('@/app/hooks/useProjectWorkspace', () => ({
  useDecisionBoard: () => board.data,
}))
vi.mock('@/services/decisions', () => ({
  supersedeDecision: vi.fn(async () => undefined),
  createDecision: vi.fn(async () => undefined),
}))

const T0 = '2026-12-20T08:00:00.000Z'

function decision(over: Partial<Decision> & { id: string }): Decision {
  return {
    projectId: 'p1',
    statement: `决策 ${over.id}`,
    rationale: '',
    decidedAt: '2026-12-20T08:00:00.000Z',
    linkedAssumptionIds: [],
    linkedExperimentIds: [],
    status: 'active',
    supersededAt: null,
    createdAt: T0,
    updatedAt: T0,
    ...over,
  }
}

afterEach(cleanup)

function renderPage() {
  board.data = {
    decisions: [
      decision({
        id: 'd1',
        statement: '先做面向宠物鲜食订阅的微信小程序，验证用户是否愿意按周付费',
        rationale: '访谈里 8/12 位养宠家庭提到制作时间长。',
        linkedAssumptionIds: ['a1'],
        linkedExperimentIds: ['e1'],
      }),
      decision({
        id: 'd2',
        statement: '暂不做 B 端渠道',
        status: 'superseded',
        supersededAt: '2026-12-28T08:00:00.000Z',
      }),
    ],
    assumptions: [],
    experiments: [],
    now: Date.parse('2026-12-31T00:00:00.000Z'),
  }
  return render(
    <MemoryRouter initialEntries={['/project/p1/decisions']}>
      <Routes>
        <Route path="/project/:projectId/decisions" element={<Decisions projectId="p1" />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Decisions 窄栏布局（375px）', () => {
  it('卡片头部在窄屏纵向排布：正文独占整行，操作按钮落到下一行', () => {
    renderPage()
    const active = screen.getByText('先做面向宠物鲜食订阅的微信小程序，验证用户是否愿意按周付费')
    const header = active.parentElement!
    // 之前是 flex-wrap + justify-between：并排时「标记为已推翻」会吃掉一半宽度，
    // 长文案语言里正文只剩 ~100px。窄屏改为纵向，>=640px 恢复并排。
    expect(header).toHaveClass('flex', 'flex-col', 'items-start', 'gap-2')
    expect(header).toHaveClass('sm:flex-row', 'sm:items-start', 'sm:justify-between')
    expect(header).not.toHaveClass('flex-wrap')
    const button = within(header).getByRole('button', { name: '标记为已推翻' })
    expect(button).toBeInTheDocument()
    // 正文节点不再被 flex-wrap 挤成窄列
    expect(active).toHaveClass('min-w-0', 'flex-1')
  })

  it('已推翻条目保留划线但不再给推翻按钮；两张卡片都用同一套头部布局', () => {
    renderPage()
    const superseded = screen.getByText('暂不做 B 端渠道')
    expect(superseded).toHaveClass('line-through')
    expect(superseded.parentElement).toHaveClass('flex', 'flex-col', 'sm:flex-row')
    expect(within(superseded.closest('li')!).queryByRole('button', { name: '标记为已推翻' })).toBeNull()
    expect(screen.getAllByRole('button', { name: '标记为已推翻' })).toHaveLength(1)
  })

  it('窄屏全部可点控件保持 ≥44px 高（min-h-11），筛选条允许换行', () => {
    renderPage()
    const controls = [...screen.getAllByRole('button'), ...screen.getAllByRole('combobox')]
    expect(controls.length).toBeGreaterThanOrEqual(4)
    for (const control of controls) {
      expect(control.className, control.outerHTML.slice(0, 80)).toContain('min-h-11')
    }
    for (const select of screen.getAllByRole('combobox')) {
      // label(flex) → 工具栏(flex-wrap)：窄屏三组筛选各自整组换行，不会把下拉压扁
      expect(select.parentElement).toHaveClass('flex', 'items-center')
      expect(select.parentElement?.parentElement).toHaveClass('flex', 'flex-wrap')
    }
  })
})
