// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { BudgetNotice, ErrorLine, RunStatus } from '@/components/ai/AiDialogParts'

afterEach(cleanup)

describe('RunStatus', () => {
  it('仍是 role=status，并保留任务名与取消', async () => {
    const onCancel = vi.fn()
    render(<RunStatus label="正在生成假设" estimate={null} onCancel={onCancel} />)
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('正在生成假设')
    await userEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(onCancel).toHaveBeenCalled()
  })

  it('点阵是 25 个装饰点，对辅助技术隐藏', () => {
    const { container } = render(<RunStatus label="正在生成" estimate={null} onCancel={() => undefined} />)
    const dots = container.querySelector('.dc-dots')
    expect(dots).not.toBeNull()
    expect(dots).toHaveAttribute('aria-hidden', 'true')
    expect(dots?.childElementCount).toBe(25)
    // 逐点延迟沿对角递增：第一点是 0ms，最后一点最晚。
    const first = dots!.firstElementChild as HTMLElement
    const last = dots!.lastElementChild as HTMLElement
    expect(first.style.getPropertyValue('--dc-delay')).toBe('0ms')
    expect(last.style.getPropertyValue('--dc-delay')).toBe('440ms')
  })

  it('有预估时把 token 与费用一并展示', () => {
    render(
      <RunStatus
        label="正在生成"
        estimate={{ inputTokens: 1200, usd: 0.0123 }}
        onCancel={() => undefined}
      />,
    )
    expect(screen.getByRole('status')).toHaveTextContent('1200')
  })
})

describe('常驻 live region', () => {
  it('ErrorLine 空消息时保留 role=alert 空容器，填入文案后同一节点原地播报', () => {
    const { rerender } = render(<ErrorLine message={null} />)
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toBe('')
    expect(alert).toHaveClass('sr-only')
    rerender(<ErrorLine message="生成失败" />)
    expect(screen.getByRole('alert')).toBe(alert)
    expect(alert).toHaveTextContent('生成失败')
    expect(alert).not.toHaveClass('sr-only')
  })

  it('BudgetNotice 空消息时常驻 role=alert 且无操作按钮，有消息时显示说明与继续按钮', async () => {
    const onContinue = vi.fn()
    const { rerender } = render(<BudgetNotice message={null} onContinue={onContinue} />)
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toBe('')
    expect(alert).toHaveClass('sr-only')
    expect(screen.queryByRole('button')).toBeNull()

    rerender(<BudgetNotice message="达到预算上限" onContinue={onContinue} />)
    expect(screen.getByRole('alert')).toBe(alert)
    expect(alert).toHaveTextContent('达到预算上限')
    expect(alert).not.toHaveClass('sr-only')
    await userEvent.click(screen.getByRole('button', { name: '本次继续（预算内确认）' }))
    expect(onContinue).toHaveBeenCalledTimes(1)
  })
})
