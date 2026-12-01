// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { MemoryRouter } from 'react-router-dom'
import { SidebarNav } from '@/components/layout/SidebarNav'

afterEach(cleanup)

const PROJECTS = [
  { id: 'p1', name: '宠物鲜食外卖' },
  { id: 'p2', name: 'B2B 发票工具' },
]

function renderAt(path: string, onNavigate?: () => void) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SidebarNav projects={PROJECTS} onNavigate={onNavigate} />
    </MemoryRouter>,
  )
}

describe('SidebarNav', () => {
  it('项目组里是「全部项目」加每个项目，设置单独一组', () => {
    renderAt('/')
    expect(screen.getByText('项目')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /全部项目/ })).toHaveAttribute('href', '/')
    // projectPath 会补上默认分区，链接落在概览
    expect(screen.getByRole('link', { name: '宠物鲜食外卖' })).toHaveAttribute('href', '/project/p1/overview')
    expect(screen.getByRole('link', { name: 'B2B 发票工具' })).toHaveAttribute('href', '/project/p2/overview')
    expect(screen.getByRole('link', { name: /设置/ })).toHaveAttribute('href', '/settings/ai-provider')
  })

  it('在工作台时只有「全部项目」是当前页', () => {
    renderAt('/')
    expect(screen.getByRole('link', { name: /全部项目/ })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: '宠物鲜食外卖' })).not.toHaveAttribute('aria-current')
  })

  it('在项目子页时高亮的是该项目，不是「全部项目」', () => {
    renderAt('/project/p2/assumptions')
    expect(screen.getByRole('link', { name: 'B2B 发票工具' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: /全部项目/ })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('link', { name: '宠物鲜食外卖' })).not.toHaveAttribute('aria-current')
  })

  it('设置是分区而不是单页：六个子页里都高亮', () => {
    renderAt('/settings/appearance')
    expect(screen.getByRole('link', { name: /设置/ })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: /全部项目/ })).not.toHaveAttribute('aria-current')
  })

  it('项目名过长时给出 title，且点一下会回调（抽屉收起）', async () => {
    const onNavigate = vi.fn()
    renderAt('/', onNavigate)
    const row = screen.getByRole('link', { name: '宠物鲜食外卖' })
    expect(row).toHaveAttribute('title', '宠物鲜食外卖')
    await userEvent.click(row)
    expect(onNavigate).toHaveBeenCalledTimes(1)
  })

  it('没有项目时只留「全部项目」这一行，不渲染空列表', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <SidebarNav projects={[]} />
      </MemoryRouter>,
    )
    expect(screen.getAllByRole('link')).toHaveLength(2)
  })
})
