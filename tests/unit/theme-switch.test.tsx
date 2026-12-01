// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { ThemeSwitch } from '@/components/layout/ThemeSwitch'

afterEach(cleanup)

// jsdom 没有 canvas 实现：显式返回 null，引擎走空实现，测试只关心语义与回调。
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})

const LABEL = '切换到深色'

describe('ThemeSwitch', () => {
  it('用 role=switch 表达状态，而不是普通按钮', () => {
    render(<ThemeSwitch checked={false} onChange={() => undefined} label={LABEL} />)
    const control = screen.getByRole('switch', { name: LABEL })
    expect(control).toHaveAttribute('aria-checked', 'false')
  })

  it('点击后回报相反值', async () => {
    const onChange = vi.fn()
    render(<ThemeSwitch checked={false} onChange={onChange} label={LABEL} />)
    await userEvent.click(screen.getByRole('switch', { name: LABEL }))
    expect(onChange).toHaveBeenCalledWith(true)
  })

  it('深色时点一下回报 false', async () => {
    const onChange = vi.fn()
    render(<ThemeSwitch checked onChange={onChange} label={LABEL} />)
    await userEvent.click(screen.getByRole('switch', { name: LABEL }))
    expect(onChange).toHaveBeenCalledWith(false)
  })

  it('键盘 Space 可切换', async () => {
    const onChange = vi.fn()
    render(<ThemeSwitch checked={false} onChange={onChange} label={LABEL} />)
    screen.getByRole('switch', { name: LABEL }).focus()
    await userEvent.keyboard(' ')
    expect(onChange).toHaveBeenCalledWith(true)
  })

  it('compact 没有轨道，但保留动效画布与图标', () => {
    const { container } = render(
      <ThemeSwitch compact checked onChange={() => undefined} label={LABEL} />,
    )
    const control = screen.getByRole('switch', { name: LABEL })
    expect(control).toHaveAttribute('aria-checked', 'true')
    expect(control.className).toContain('size-11')
    // 轨道是 60×30 的胶囊；紧凑模式只该有 44×44 的按钮本体。
    expect(control.querySelector('.h-\\[30px\\]')).toBeNull()
    const canvas = container.querySelector('canvas')
    expect(canvas).not.toBeNull()
    // 画布尺寸来自引擎的 metrics（32px 滑块 + 12px 留白），两个数必须一处改、两处生效。
    expect(canvas).toHaveStyle({ width: '56px', height: '56px', left: '-12px', top: '-12px' })
    expect(container.querySelector('svg')).not.toBeNull()
  })

  it('传了文字就一起渲染，图标对辅助技术隐藏', () => {
    const { container } = render(
      <ThemeSwitch checked onChange={() => undefined} label={LABEL} text="深色" />,
    )
    expect(screen.getByText('深色')).toBeInTheDocument()
    const svgs = container.querySelectorAll('svg')
    expect(svgs.length).toBeGreaterThan(0)
    svgs.forEach((svg) => expect(svg).toHaveAttribute('aria-hidden', 'true'))
  })
})
