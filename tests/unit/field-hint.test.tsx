// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { FieldHint } from '@/components/onboarding/FieldHint'

afterEach(cleanup)

const ACK = '知道了，不再提示'

describe('FieldHint', () => {
  it('引导未读时默认展开，点「知道了」收起并回调', async () => {
    const onRead = vi.fn()
    render(<FieldHint field="项目名称" good="好样板甲" bad="坏样板甲" highlighted onRead={onRead} />)

    expect(screen.getByText('好样板甲')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: ACK }))

    expect(onRead).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('好样板甲')).toBeNull()
    // 收起后仍保留问号入口：读过的提示还能再看。
    expect(screen.getByRole('button', { expanded: false })).toBeInTheDocument()
  })

  /**
   * 回归：之前把 highlighted 拷成 useState 初值，父级把它标成已读后，
   * 同页第二个面板仍然展开、而 ack 按钮已经消失，只能手动「收起」。
   */
  it('父级标记已读后，所有实例一起收起', async () => {
    const { rerender } = render(
      <>
        <FieldHint field="项目名称" good="好样板甲" bad="坏样板甲" highlighted />
        <FieldHint field="项目描述" good="好样板乙" bad="坏样板乙" highlighted />
      </>,
    )
    expect(screen.getByText('好样板乙')).toBeInTheDocument()

    await userEvent.click(screen.getAllByRole('button', { name: ACK })[0])
    rerender(
      <>
        <FieldHint field="项目名称" good="好样板甲" bad="坏样板甲" highlighted={false} />
        <FieldHint field="项目描述" good="好样板乙" bad="坏样板乙" highlighted={false} />
      </>,
    )

    expect(screen.queryByText('好样板甲')).toBeNull()
    expect(screen.queryByText('好样板乙')).toBeNull()
  })

  it('已读后仍可手动展开查看', async () => {
    render(<FieldHint field="项目名称" good="好样板甲" bad="坏样板甲" />)
    expect(screen.queryByText('好样板甲')).toBeNull()
    await userEvent.click(screen.getByRole('button', { expanded: false }))
    expect(screen.getByText('好样板甲')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: ACK })).toBeNull()
  })
})
