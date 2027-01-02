// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { DndContext } from '@dnd-kit/core'
import { OstNodeForm } from '@/pages/project/ost/OstNodeForm'
import { OstNodeCard } from '@/pages/project/ost/OstNodeCard'
import { ostNodeSchema, type OstNode, type ResearchSource } from '@/schemas/entities'

const { createOstNode, moveOstNode } = vi.hoisted(() => ({
  createOstNode: vi.fn(async () => undefined),
  moveOstNode: vi.fn(async () => undefined),
}))
vi.mock('@/services/ost', () => ({ createOstNode, moveOstNode }))

afterEach(() => {
  cleanup()
  createOstNode.mockClear()
  moveOstNode.mockClear()
})

function source(overrides: Partial<ResearchSource> = {}): ResearchSource {
  return {
    id: 's1',
    title: '用户访谈 02：愿意为什么付钱',
    url: '',
    excerpt: '要是有人按周把配好的鲜食送到家，我肯定订。',
    summary: '对按周配送有付费意向。',
    keyPoints: [{ text: '按周配送到家就愿意订阅', quote: '我肯定订' }],
    addedAt: '2026-12-02T00:00:00.000Z',
    ...overrides,
  }
}

function node(overrides: Partial<OstNode> = {}): OstNode {
  return ostNodeSchema.parse({
    id: 'n1',
    projectId: 'p1',
    type: 'opportunity',
    parentId: null,
    title: '养宠家庭想喂鲜食，但被制作时间劝退',
    position: { x: 700, y: 240 },
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  })
}

describe('OstNodeForm — 机会节点的参考资料区块', () => {
  it('编辑既有机会节点时渲染素材（以 live query 的最新节点为准）', () => {
    const stale = node({ sources: [] })
    const fresh = node({ sources: [source()] })
    render(
      <OstNodeForm
        projectId="p1"
        nodes={[fresh]}
        assumptions={[]}
        experiments={[]}
        initial={stale}
        onDone={vi.fn()}
        onCancel={vi.fn()}
      />,
    )
    expect(screen.getByText('参考资料（1）')).toBeInTheDocument()
    expect(screen.getByText('用户访谈 02：愿意为什么付钱')).toBeInTheDocument()
  })

  it('outcome / solution / experiment 节点不出现素材入口', () => {
    for (const type of ['outcome', 'solution', 'experiment'] as const) {
      const row = node({ type, sources: [source()] })
      const { unmount } = render(
        <OstNodeForm
          projectId="p1"
          nodes={[row]}
          assumptions={[]}
          experiments={[]}
          initial={row}
          onDone={vi.fn()}
          onCancel={vi.fn()}
        />,
      )
      expect(screen.queryByText(/参考资料/)).toBeNull()
      unmount()
    }
  })

  it('新建节点（尚无 id）不显示素材区块', () => {
    render(
      <OstNodeForm
        projectId="p1"
        nodes={[node()]}
        assumptions={[]}
        experiments={[]}
        defaultType="opportunity"
        onDone={vi.fn()}
        onCancel={vi.fn()}
      />,
    )
    expect(screen.queryByText(/参考资料/)).toBeNull()
  })

  it('在素材标题里按回车不会顺手提交节点表单', async () => {
    const current = node({ sources: [source()] })
    render(
      <OstNodeForm
        projectId="p1"
        nodes={[current]}
        assumptions={[]}
        experiments={[]}
        initial={current}
        onDone={vi.fn()}
        onCancel={vi.fn()}
      />,
    )
    const region = screen.getByRole('region', { name: '参考资料（1）' })
    await userEvent.click(within(region).getByRole('button', { name: '添加资料' }))
    const input = within(region).getByLabelText('标题')
    await userEvent.type(input, '访谈 10{Enter}')
    expect(moveOstNode).not.toHaveBeenCalled()
    expect(createOstNode).not.toHaveBeenCalled()
  })
})

describe('OstNodeCard — 机会节点素材计数标记', () => {
  function renderCard(row: OstNode) {
    return render(
      <DndContext>
        <OstNodeCard
          node={row}
          zoom={1}
          assumption={null}
          experiment={null}
          cutting={false}
          onCut={vi.fn()}
          onPasteInto={vi.fn()}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onPosition={vi.fn()}
        />
      </DndContext>,
    )
  }

  it('有素材的机会节点显示计数标记', () => {
    renderCard(node({ sources: [source(), source({ id: 's2', title: '第二个来源' })] }))
    const badge = screen.getByTitle('参考资料（2）')
    expect(badge).toHaveTextContent('2')
  })

  it('没有素材的机会节点与其它类型节点不显示标记', () => {
    const { unmount } = renderCard(node({ sources: [] }))
    expect(screen.queryByTitle(/参考资料/)).toBeNull()
    unmount()
    renderCard(node({ type: 'solution', sources: [source()] }))
    expect(screen.queryByTitle(/参考资料/)).toBeNull()
  })
})
