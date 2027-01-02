// @vitest-environment jsdom
import { afterEach, beforeAll, afterAll, describe, expect, it, vi } from 'vitest'
import { useRef, useState, type ReactNode } from 'react'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { Dialog } from '@/components/ui/Dialog'
import { escapeLayerDepth } from '@/lib/escape-layer'

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
})

function Harness({ open, onClose }: { open: boolean; onClose: () => void }) {
  const first = useRef<HTMLButtonElement>(null)
  return (
    <Dialog open={open} title="测试弹窗" onClose={onClose} initialFocus={first}>
      <button ref={first} type="button">
        第一个
      </button>
      <button type="button">第二个</button>
    </Dialog>
  )
}

/** 嵌套场景：外层常驻，内层按需卸载。 */
function Nested({ outerOpen, innerOpen }: { outerOpen: boolean; innerOpen: boolean }) {
  return (
    <>
      <Dialog open={outerOpen} title="外层" onClose={() => undefined}>
        <span>外层内容</span>
      </Dialog>
      {innerOpen && (
        <Dialog open title="内层" onClose={() => undefined}>
          <span>内层内容</span>
        </Dialog>
      )}
    </>
  )
}

function renderInRoot(node: ReactNode) {
  const root = document.createElement('div')
  root.id = 'root'
  document.body.append(root)
  return render(<>{node}</>, { container: root })
}

describe('Dialog', () => {
  it('open 时才渲染，初始焦点落在 initialFocus', () => {
    renderInRoot(<Harness open onClose={() => undefined} />)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '第一个' })).toHaveFocus()
  })

  it('Esc 触发关闭', async () => {
    const onClose = vi.fn()
    renderInRoot(<Harness open onClose={onClose} />)
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('点遮罩关闭，点面板内部不关闭', async () => {
    const onClose = vi.fn()
    renderInRoot(<Harness open onClose={onClose} />)
    await userEvent.click(screen.getByRole('button', { name: '第二个' }))
    expect(onClose).not.toHaveBeenCalled()
    const backdrop = screen.getByRole('dialog').parentElement
    expect(backdrop).not.toBeNull()
    await userEvent.click(backdrop as HTMLElement)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('打开时把 #root 置为 inert；关闭后先播 170ms 退场再恢复', async () => {
    const { rerender } = renderInRoot(<Harness open onClose={() => undefined} />)
    const root = document.getElementById('root')
    expect(root).toHaveAttribute('inert')
    rerender(<Harness open={false} onClose={() => undefined} />)
    // 退场期间：面板还在、背景还不能点（否则动画里能点到背后的按钮）
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(root).toHaveAttribute('inert')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(root).not.toHaveAttribute('inert')
  })

  it('退场动画期间重新打开不会把弹窗卸掉', async () => {
    const { rerender } = renderInRoot(<Harness open onClose={() => undefined} />)
    rerender(<Harness open={false} onClose={() => undefined} />)
    rerender(<Harness open onClose={() => undefined} />)
    await new Promise((resolve) => setTimeout(resolve, 220))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(document.getElementById('root')).toHaveAttribute('inert')
  })

  it('嵌套时关闭内层不会解除背景 inert', async () => {
    const { rerender } = renderInRoot(<Nested outerOpen innerOpen />)
    const root = document.getElementById('root')
    expect(root).toHaveAttribute('inert')
    rerender(<Nested outerOpen innerOpen={false} />)
    // 内层是条件挂载（直接卸载，没有退场），背景仍然只由外层持有
    expect(root).toHaveAttribute('inert')
    rerender(<Nested outerOpen={false} innerOpen={false} />)
    await waitFor(() => expect(root).not.toHaveAttribute('inert'))
  })

  it('嵌套时 Esc 只关最上层：内层的 onClose 触发，外层原封不动', async () => {
    const onOuter = vi.fn()
    const onInner = vi.fn()
    renderInRoot(
      <>
        <Dialog open title="外层" onClose={onOuter}>
          <span>外层内容</span>
        </Dialog>
        <Dialog open title="内层" onClose={onInner}>
          <span>内层内容</span>
        </Dialog>
      </>,
    )
    await userEvent.keyboard('{Escape}')
    expect(onInner).toHaveBeenCalledTimes(1)
    expect(onOuter).not.toHaveBeenCalled()
  })

  it('内层一开始退场就让出 Esc 栈：第二次 Esc 关的是外层，不被淡出的内层吞掉', async () => {
    const onOuter = vi.fn()
    function Stack() {
      const [innerOpen, setInnerOpen] = useState(true)
      return (
        <>
          <Dialog open title="外层" onClose={onOuter}>
            <span>外层内容</span>
          </Dialog>
          <Dialog open={innerOpen} title="内层" onClose={() => setInnerOpen(false)}>
            <span>内层内容</span>
          </Dialog>
        </>
      )
    }
    renderInRoot(<Stack />)
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(escapeLayerDepth()).toBe(1))
    // 内层还在播 170ms 退场动画，但栈里只剩外层
    expect(screen.getAllByRole('dialog')).toHaveLength(2)
    await userEvent.keyboard('{Escape}')
    expect(onOuter).toHaveBeenCalledTimes(1)
  })

  it('所有弹窗卸载后不残留浮层名单与全局监听', async () => {
    const { unmount } = renderInRoot(
      <Dialog open title="单独" onClose={() => undefined}>
        <span>内容</span>
      </Dialog>,
    )
    expect(escapeLayerDepth()).toBe(1)
    unmount()
    expect(escapeLayerDepth()).toBe(0)
    // 栈空后 Esc 不会碰到已卸载组件的回调，也不抛错
    await userEvent.keyboard('{Escape}')
    expect(escapeLayerDepth()).toBe(0)
  })
})

/**
 * JSDOM 不实现布局，`offsetParent` 恒为 null，Dialog 的 `items()` 会恒空、
 * 焦点陷阱断言会恒真（审查 M11）。这里只在测试里给 offsetParent 一个
 * 「有父元素就算可见」的实现，不为了测试改产品逻辑。
 */
describe('Dialog 焦点陷阱（可见性判定可选中元素）', () => {
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent')

  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
      configurable: true,
      get(this: HTMLElement) {
        return this.parentElement
      },
    })
  })

  afterAll(() => {
    if (original) Object.defineProperty(HTMLElement.prototype, 'offsetParent', original)
    else Reflect.deleteProperty(HTMLElement.prototype, 'offsetParent')
  })

  it('没有 initialFocus 时初始焦点落到第一个可聚焦元素（关闭按钮）', () => {
    renderInRoot(
      <Dialog open title="默认焦点" onClose={() => undefined}>
        <button type="button">内容按钮</button>
      </Dialog>,
    )
    const dialog = screen.getByRole('dialog')
    const buttons = within(dialog).getAllByRole('button')
    expect(buttons.length).toBeGreaterThanOrEqual(2)
    expect(buttons[0]).toHaveFocus()
  })

  it('Tab 到最后一个元素后回卷到第一个，Shift+Tab 反向回卷到最后一个', async () => {
    renderInRoot(<Harness open onClose={() => undefined} />)
    const dialog = screen.getByRole('dialog')
    const buttons = within(dialog).getAllByRole('button')
    const first = buttons[0]
    const last = buttons[buttons.length - 1]
    // Harness 的 initialFocus 是「第一个」内容按钮
    expect(screen.getByRole('button', { name: '第一个' })).toHaveFocus()

    await userEvent.tab()
    expect(screen.getByRole('button', { name: '第二个' })).toHaveFocus()
    await userEvent.tab()
    // 从末尾（第二个）回卷到首个可聚焦元素（关闭按钮），焦点不逃出面板
    expect(last).toBe(screen.getByRole('button', { name: '第二个' }))
    expect(first).toHaveFocus()
    expect(dialog).toContainElement(document.activeElement as HTMLElement)

    await userEvent.tab({ shift: true })
    // 从首个元素反向回卷到最后一个
    expect(last).toHaveFocus()
    await userEvent.tab({ shift: true })
    expect(screen.getByRole('button', { name: '第一个' })).toHaveFocus()
  })

  it('关闭后焦点归还给打开对话框的触发元素', async () => {
    function RestoreHarness() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            打开设置
          </button>
          <Dialog open={open} title="归还焦点" onClose={() => setOpen(false)}>
            <button type="button">确定</button>
          </Dialog>
        </>
      )
    }
    renderInRoot(<RestoreHarness />)
    const trigger = screen.getByRole('button', { name: '打开设置' })
    await userEvent.click(trigger)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(within(screen.getByRole('dialog')).getAllByRole('button')[0]).toHaveFocus()

    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(trigger).toHaveFocus())
  })
})
