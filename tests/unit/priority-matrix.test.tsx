// @vitest-environment jsdom
import { useRef, useState } from 'react'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { PriorityMatrix } from '@/pages/project/assumptions/PriorityMatrix'
import type { Assumption } from '@/schemas/entities'

/**
 * recharts 的 ResponsiveContainer 在 jsdom 里量不到尺寸（没有 ResizeObserver，
 * clientWidth=0），圆点不会渲染。这里补一个最小的 ResizeObserver + 布局尺寸，
 * 其余（Scatter / 圆点形状 / 事件）都走真实组件。
 */
const originalClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')
const originalClientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')
const originalResizeObserver = (globalThis as { ResizeObserver?: unknown }).ResizeObserver

class StubResizeObserver {
  private readonly callback: ResizeObserverCallback
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback
  }
  observe(target: Element) {
    this.callback(
      [{ target, contentRect: { width: 600, height: 340 } } as unknown as ResizeObserverEntry],
      this as unknown as ResizeObserver,
    )
  }
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = StubResizeObserver
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 600 })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 340 })
})

afterEach(cleanup)

afterAll(() => {
  if (originalResizeObserver === undefined) delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver
  else (globalThis as { ResizeObserver?: unknown }).ResizeObserver = originalResizeObserver
  if (originalClientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', originalClientWidth)
  if (originalClientHeight) Object.defineProperty(HTMLElement.prototype, 'clientHeight', originalClientHeight)
})

const T0 = '2026-12-01T00:00:00.000Z'

function row(id: string, over: Partial<Assumption> = {}): Assumption {
  return {
    id,
    projectId: 'p1',
    statement: `假设 ${id}`,
    type: 'value',
    impact: 4,
    risk: 4,
    confidence: null,
    priorityScore: 16,
    status: 'open',
    sources: [],
    createdAt: T0,
    updatedAt: T0,
    ...over,
  }
}

const ITEMS: Assumption[] = [
  row('a', { impact: 4, risk: 4, statement: '冷链配送 72 小时后品质仍稳定' }),
  row('b', { impact: 2, risk: 2, statement: '用户愿意为按周订阅付费', status: 'validated', priorityScore: 4 }),
]

function dot(id: string): SVGGElement | null {
  return document.querySelector<SVGGElement>(`g[data-matrix-dot="${id}"]`)
}

/**
 * 模拟 Assumptions 页：选中圆点会改父级状态（高亮卡片），并且每次渲染都
 * 重新派生 items 数组 —— recharts 因此重建圆点 DOM，旧节点被摘下。
 */
function Harness({
  onSelect,
  stealFocus,
}: {
  onSelect?: (id: string) => void
  stealFocus?: boolean
}) {
  const [highlight, setHighlight] = useState<string | null>(null)
  const otherRef = useRef<HTMLButtonElement>(null)
  const items = ITEMS.filter((a) => a.status !== 'archived')
  function handleSelect(id: string) {
    setHighlight(id)
    onSelect?.(id)
    if (stealFocus) otherRef.current?.focus()
  }
  return (
    <div>
      <PriorityMatrix items={items} onSelectPoint={handleSelect} />
      <button ref={otherRef} type="button">
        其他控件
      </button>
      <p data-testid="highlight">{highlight ?? 'none'}</p>
    </div>
  )
}

describe('PriorityMatrix 圆点激活后的焦点', () => {
  it('点击圆点触发选中后，焦点留在同一条假设的新圆点上而不是掉回 body', async () => {
    const onSelect = vi.fn()
    render(<Harness onSelect={onSelect} />)
    const before = dot('a')!
    expect(before).not.toBeNull()
    await userEvent.click(before)
    expect(onSelect).toHaveBeenCalledWith('a')
    const after = dot('a')!
    expect(after.isConnected).toBe(true)
    await waitFor(() => expect(after).toHaveFocus())
    // 旧节点确实被 recharts 重建了：不是「焦点碰巧没丢」，而是被送回了新节点。
    expect(document.activeElement).not.toBe(before)
    expect(document.activeElement).not.toBe(document.body)
  })

  it('键盘 Enter / Space 激活后焦点也回到圆点，可以继续操作', async () => {
    const onSelect = vi.fn()
    render(<Harness onSelect={onSelect} />)
    const target = dot('b')!
    target.focus()
    expect(target).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(onSelect).toHaveBeenCalledWith('b')
    await waitFor(() => expect(dot('b')).toHaveFocus())
    await userEvent.keyboard(' ')
    expect(onSelect).toHaveBeenCalledTimes(2)
    expect(onSelect).toHaveBeenLastCalledWith('b')
    await waitFor(() => expect(dot('b')).toHaveFocus())
  })

  it('调用方自己把焦点移到别处时不抢回来', async () => {
    const onSelect = vi.fn()
    render(<Harness onSelect={onSelect} stealFocus />)
    await userEvent.click(dot('a')!)
    expect(onSelect).toHaveBeenCalledWith('a')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(document.activeElement).toBe(document.querySelector('button')!)
    expect(document.activeElement).toHaveTextContent('其他控件')
  })

  it('保留无障碍名称、按钮语义与 44px 透明命中圆', () => {
    render(<PriorityMatrix items={ITEMS} onSelectPoint={vi.fn()} />)
    const target = dot('a')!
    expect(target).toHaveAttribute('role', 'button')
    expect(target).toHaveAttribute('tabindex', '0')
    // 名称仍说出假设、状态与分数（读屏用户不靠颜色区分状态）。
    const name = target.getAttribute('aria-label') ?? ''
    expect(name).toContain('冷链配送 72 小时后品质仍稳定')
    expect(name).toContain('待验证')
    expect(name).toContain('16.00')
    // 透明命中圆：r = max(可见半径, 22) → 直径 44px。
    const hit = Array.from(target.querySelectorAll('circle')).find((c) => c.getAttribute('fill') === 'transparent')
    expect(hit).toHaveAttribute('r', '22')
    expect(hit).toHaveAttribute('pointer-events', 'all')
  })
})
