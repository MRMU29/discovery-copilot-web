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
  assertDcopilotExportFits: vi.fn(),
  buildDcopilotFile: vi.fn(),
  dcopilotFileName: () => 'backup.dcopilot',
  serializeDcopilotFile: (file: unknown) => JSON.stringify(file, null, 2),
}))
const state = vi.hoisted(() => ({
  briefStats: {
    openAssumptions: 2,
    testingAssumptions: 1,
    runningExperiments: 3,
    activeDecisions: 4,
  } as unknown,
}))
vi.mock('@/app/hooks/useProjectBriefStats', () => ({
  useProjectBriefStats: () => state.briefStats,
}))
vi.mock('@/services/settings', () => ({ updateSettings: vi.fn() }))
vi.mock('@/lib/download', () => ({ downloadFile: vi.fn() }))

const { CommandPalette } = await import('@/components/command/CommandPalette')
const backup = await import('@/services/backup')

afterEach(cleanup)

function Probe() {
  const location = useLocation()
  return <span data-testid="path">{location.pathname + location.search}</span>
}

function renderPalette(onClose = vi.fn(), onShowShortcuts?: () => void, path = '/') {
  render(
    <MemoryRouter initialEntries={[path]}>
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

  it('首页不出现项目分区跳转与复制简报条目', () => {
    renderPalette()
    const text = screen.getAllByRole('option').map((el) => el.textContent ?? '').join('\n')
    expect(text).not.toContain('前往假设')
    expect(text).not.toContain('复制项目简报')
  })

  it('项目上下文出现 5 个分区跳转（按固定顺序）并可正确 navigate', async () => {
    const onClose = renderPalette(vi.fn(), undefined, '/project/p1/overview')
    const labels = ['前往假设', '前往实验', '前往OST', '前往报告', '前往决策']
    const options = screen.getAllByRole('option').map((el) => el.textContent ?? '')
    const indexes = labels.map((label) => options.findIndex((text) => text.includes(label)))
    for (const index of indexes) expect(index).toBeGreaterThanOrEqual(0)
    expect([...indexes].sort((a, b) => a - b)).toEqual(indexes)

    await userEvent.click(screen.getByRole('option', { name: /前往假设/ }).querySelector('button')!)
    expect(onClose).toHaveBeenCalled()
    expect(screen.getByTestId('path')).toHaveTextContent('/project/p1/assumptions')
  })

  it('项目上下文出现复制项目简报条目并写入预期文本', async () => {
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    state.briefStats = {
      openAssumptions: 2,
      testingAssumptions: 1,
      runningExperiments: 3,
      activeDecisions: 4,
    }
    renderPalette(vi.fn(), undefined, '/project/p1/overview')
    await userEvent.click(screen.getByRole('option', { name: /复制项目简报/ }).querySelector('button')!)
    const today = new Date().toISOString().slice(0, 10)
    expect(writeText).toHaveBeenCalledTimes(1)
    const text = (writeText.mock.calls[0] as unknown as [string])[0]
    expect(text).toContain('宠物鲜食外卖')
    expect(text).toContain('待验证假设 2 · 验证中 1 · 进行中实验 3 · 有效决策 4')
    expect(text).toContain('p1')
    expect(text).toMatch(/\d{4}-\d{2}-\d{2}/)
    expect(typeof today).toBe('string')
  })

  it('导出备份超过上限时留在面板里显示原因，不静默关闭', async () => {
    vi.mocked(backup.assertDcopilotExportFits).mockImplementationOnce(() => {
      throw new Error('导出内容超过 20 MB 导入上限，请删减参考资料原文/摘录后再导出。')
    })
    const onClose = renderPalette()
    await userEvent.click(screen.getByRole('option', { name: /导出全部数据备份/ }).querySelector('button')!)
    expect(onClose).not.toHaveBeenCalled()
    expect(await screen.findByRole('alert')).toHaveTextContent('导出内容超过 20 MB')
  })

  it('brief stats 未加载时不出现复制项目简报条目', () => {
    state.briefStats = undefined
    renderPalette(vi.fn(), undefined, '/project/p1/overview')
    expect(screen.queryByText('复制项目简报')).not.toBeInTheDocument()
    expect(screen.getByText('前往假设')).toBeInTheDocument()
  })
})
