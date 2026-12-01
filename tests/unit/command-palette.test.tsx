// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { MemoryRouter, useLocation } from 'react-router-dom'

const PROJECTS = [
  { id: 'p1', name: '宠物鲜食外卖' },
  { id: 'p2', name: 'B2B 发票工具' },
]
const ASSUMPTIONS = [
  { id: 'a1', projectId: 'p1', statement: '冷链配送 72 小时后品质仍稳定', status: 'open' },
  { id: 'a2', projectId: 'p2', statement: '发票能自动识别并归档', status: 'archived' },
]

// 服务 mock 同步返回数组，useLiveQuery 直接透传——不需要 IndexedDB。
vi.mock('@/services/projects', () => ({ listActiveProjects: () => PROJECTS }))
vi.mock('@/services/assumptions', () => ({ listAllAssumptions: () => ASSUMPTIONS }))
vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: (query: () => unknown) => query(),
}))
vi.mock('@/services/backup', () => ({
  buildDcopilotFile: vi.fn(),
  dcopilotFileName: () => 'backup.dcopilot',
}))
vi.mock('@/services/settings', () => ({ updateSettings: vi.fn() }))
vi.mock('@/lib/download', () => ({ downloadFile: vi.fn() }))

const { CommandPalette } = await import('@/components/command/CommandPalette')

afterEach(cleanup)

function Probe() {
  const location = useLocation()
  return <span data-testid="path">{location.pathname + location.search}</span>
}

function renderPalette(onClose = vi.fn(), onShowShortcuts?: () => void) {
  render(
    <MemoryRouter initialEntries={['/']}>
      <CommandPalette onClose={onClose} onShowShortcuts={onShowShortcuts} />
      <Probe />
    </MemoryRouter>,
  )
  return onClose
}

describe('CommandPalette', () => {
  it('默认列出三个动作加项目，搜索框自动获得焦点', () => {
    renderPalette()
    const options = screen.getAllByRole('option').map((el) => el.textContent ?? '')
    expect(options.some((text) => text.includes('导出全部数据备份'))).toBe(true)
    expect(options.some((text) => text.includes('宠物鲜食外卖'))).toBe(true)
    expect(screen.getByRole('textbox')).toHaveFocus()
  })

  it('输入后按名称过滤', async () => {
    renderPalette()
    await userEvent.type(screen.getByRole('textbox'), '发票')
    const options = screen.getAllByRole('option')
    expect(options).toHaveLength(1)
    expect(options[0]).toHaveTextContent('B2B 发票工具')
  })

  it('Enter 打开选中项目并关闭面板', async () => {
    const onClose = renderPalette()
    await userEvent.type(screen.getByRole('textbox'), '发票')
    await userEvent.keyboard('{Enter}')
    expect(onClose).toHaveBeenCalled()
    expect(screen.getByTestId('path')).toHaveTextContent('/project/p2/overview')
  })

  it('下移跳过禁用项（不在项目页时「新建假设」不可用）', async () => {
    renderPalette()
    const [first, second] = screen.getAllByRole('option')
    expect(first).toHaveAttribute('aria-selected', 'true')
    expect(first.querySelector('button')).toBeDisabled()
    await userEvent.keyboard('{ArrowDown}')
    expect(second).toHaveAttribute('aria-selected', 'true')
  })

  it('跨项目搜到假设，Enter 跳到带 focus 的假设页', async () => {
    const onClose = renderPalette()
    await userEvent.type(screen.getByRole('textbox'), '冷链')
    const options = screen.getAllByRole('option')
    expect(options).toHaveLength(1)
    expect(options[0]).toHaveTextContent('冷链配送 72 小时后品质仍稳定')
    expect(options[0]).toHaveTextContent('宠物鲜食外卖')
    await userEvent.keyboard('{Enter}')
    expect(onClose).toHaveBeenCalled()
    expect(screen.getByTestId('path')).toHaveTextContent('/project/p1/assumptions?focus=a1')
  })

  it('传了 onShowShortcuts 才出现快捷键动作', async () => {
    const onShowShortcuts = vi.fn()
    renderPalette(vi.fn(), onShowShortcuts)
    await userEvent.type(screen.getByRole('textbox'), '快捷键')
    const options = screen.getAllByRole('option')
    expect(options).toHaveLength(1)
    await userEvent.keyboard('{Enter}')
    expect(onShowShortcuts).toHaveBeenCalled()
  })

  it('归档假设不进入搜索结果', async () => {
    renderPalette()
    await userEvent.type(screen.getByRole('textbox'), '发票能自动识别')
    // 项目名不含该串，归档假设被过滤 → 没有结果
    expect(screen.queryAllByRole('option')).toHaveLength(0)
    expect(screen.getByText('没有匹配的项目或命令')).toBeInTheDocument()
  })

  it('选中背景是独立的一层，且不参与可选项的语义', () => {
    renderPalette()
    const mark = document.querySelector('.dc-palette-mark')
    expect(mark).not.toBeNull()
    expect(mark).toHaveAttribute('aria-hidden', 'true')
    expect(mark).toHaveAttribute('data-ready', 'true')
    // 高亮层与 listbox 同级，不能落进某个 option 里被读屏念出来
    expect(screen.getAllByRole('option').some((option) => option.contains(mark))).toBe(false)
  })
})
