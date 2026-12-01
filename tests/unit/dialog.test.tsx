// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useRef, type ReactNode } from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { Dialog } from '@/components/ui/Dialog'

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
})
