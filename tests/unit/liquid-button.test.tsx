// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { LiquidButton } from '@/components/ui/LiquidButton'

afterEach(cleanup)

describe('LiquidButton', () => {
  it('默认是 type=button，并渲染文字', () => {
    render(<LiquidButton>开始识别</LiquidButton>)
    const button = screen.getByRole('button', { name: '开始识别' })
    expect(button).toHaveAttribute('type', 'button')
    expect(button).toHaveClass('dc-liquid')
  })

  it('点击触发 onClick', async () => {
    const onClick = vi.fn()
    render(<LiquidButton onClick={onClick}>开始</LiquidButton>)
    await userEvent.click(screen.getByRole('button', { name: '开始' }))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('disabled 时不可点', async () => {
    const onClick = vi.fn()
    render(
      <LiquidButton disabled onClick={onClick}>
        开始
      </LiquidButton>,
    )
    await userEvent.click(screen.getByRole('button', { name: '开始' }))
    expect(onClick).not.toHaveBeenCalled()
  })

  it('指针移动不抛错（jsdom 中尺寸为 0，走的是早退分支）', async () => {
    render(<LiquidButton>开始</LiquidButton>)
    const button = screen.getByRole('button', { name: '开始' })
    expect(() => {
      button.dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, clientX: 10, clientY: 10 }),
      )
      button.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }))
    }).not.toThrow()
  })

  it('透传 variant 与额外 class', () => {
    render(
      <LiquidButton variant="secondary" className="w-full">
        开始
      </LiquidButton>,
    )
    const button = screen.getByRole('button', { name: '开始' })
    expect(button).toHaveClass('dc-liquid', 'w-full')
    expect(button.className).toContain('border-hairline')
  })
})
