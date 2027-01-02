// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { ResearchPane } from '@/pages/project/experiments/ResearchPane'
import type { ResearchSource } from '@/schemas/entities'
import type { ResearchOwner, ResearchOwnerKind } from '@/services/research'

// 面板只在点按钮时才碰服务，渲染路径不需要真的接数据库。
vi.mock('@/services/research', () => ({
  addResearchSource: vi.fn(),
  removeResearchSource: vi.fn(),
  applyResearchSummary: vi.fn(),
  summarizeResearchSource: vi.fn(),
  canAddSource: () => true,
}))
vi.mock('@/services/ai-providers', () => ({
  resolveDefaultProvider: vi.fn(async () => null),
  hasProviderSessionKey: vi.fn(() => false),
  createProviderForRow: vi.fn(),
}))
// 提炼对话框有自己的组件测试；这里只验证面板的入口、挂载与成功反馈。
vi.mock('@/pages/project/experiments/SourceExtractDialog', () => ({
  SourceExtractDialog: ({
    source,
    onClose,
    onApplied,
  }: {
    source: ResearchSource
    onClose: () => void
    onApplied: (result: { opportunities: number; assumptions: number }) => void
  }) => (
    <div data-testid="extract-dialog" data-source={source.id}>
      <button type="button" onClick={() => onApplied({ opportunities: 1, assumptions: 2 })}>
        stub-apply
      </button>
      <button type="button" onClick={onClose}>
        stub-close
      </button>
    </div>
  ),
}))

afterEach(cleanup)

function source(overrides: Partial<ResearchSource>): ResearchSource {
  return {
    id: 's1',
    title: '访谈 07',
    url: '',
    excerpt: '超过 330 我就不会续了。',
    summary: null,
    keyPoints: [],
    addedAt: '2026-12-02T00:00:00.000Z',
    ...overrides,
  }
}

function ownerWith(sources: ResearchSource[], kind: ResearchOwnerKind = 'experiment'): ResearchOwner {
  return { kind, id: `${kind}-1`, projectId: 'p1', sources }
}

describe('ResearchPane — 出处链接只认 http/https', () => {
  it('javascript: 出处不会被渲染成可点的链接，但原文仍然显示', () => {
    const { container } = render(
      <ResearchPane owner={ownerWith([source({ url: 'javascript:alert(1)' })])} />,
    )
    // 这条断言就是「导入别人做的项目包」时的攻击面：一旦成链接，点一下就在本机 origin 执行
    expect(container.querySelector('a')).toBeNull()
    expect(screen.getByText('javascript:alert(1)')).toBeInTheDocument()
  })

  it('正常 https 出处仍然可点，且带 noopener', () => {
    const { container } = render(
      <ResearchPane owner={ownerWith([source({ url: 'https://example.com/07' })])} />,
    )
    const link = container.querySelector('a')
    expect(link).toHaveAttribute('href', 'https://example.com/07')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(link).toHaveAttribute('target', '_blank')
  })

  it('没写协议时补成 https，不改变显示文本', () => {
    const { container } = render(
      <ResearchPane owner={ownerWith([source({ url: 'example.com/07' })])} />,
    )
    expect(container.querySelector('a')).toHaveAttribute('href', 'https://example.com/07')
    expect(screen.getByText('example.com/07')).toBeInTheDocument()
  })
})

describe('ResearchPane — 同一面板绑定假设与 OST 机会节点', () => {
  it('假设 owner 渲染素材标题、摘要与逐字引用', () => {
    render(
      <ResearchPane
        owner={ownerWith(
          [
            source({
              title: '用户访谈 01：为什么不自己做饭',
              summary: '工作日晚间没时间自制鲜食。',
              keyPoints: [{ text: '时间成本高', quote: '一周就放弃了' }],
            }),
          ],
          'assumption',
        )}
      />,
    )
    expect(screen.getByText('用户访谈 01：为什么不自己做饭')).toBeInTheDocument()
    expect(screen.getByText('工作日晚间没时间自制鲜食。')).toBeInTheDocument()
    expect(screen.getByText(/一周就放弃了/)).toBeInTheDocument()
  })

  it('OST 机会节点 owner 渲染素材与「添加资料」入口', () => {
    render(
      <ResearchPane
        owner={ownerWith(
          [source({ title: '用户访谈 02：愿意为什么付钱', url: 'https://example.com/02' })],
          'ostNode',
        )}
      />,
    )
    expect(screen.getByText('用户访谈 02：愿意为什么付钱')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '添加资料' })).toBeInTheDocument()
  })

  it('没有素材时显示空状态提示', () => {
    render(<ResearchPane owner={ownerWith([], 'assumption')} />)
    expect(screen.getByText(/还没有资料/)).toBeInTheDocument()
  })
})

describe('ResearchPane — 素材提炼入口（T1b）', () => {
  it('有原文时显示「提炼为机会/假设」按钮，点击后挂载提炼对话框', async () => {
    render(<ResearchPane owner={ownerWith([source({ id: 's-extract' })], 'assumption')} />)
    const button = screen.getByRole('button', { name: '提炼为机会/假设' })
    expect(button).toBeEnabled()
    expect(screen.queryByTestId('extract-dialog')).toBeNull()

    await userEvent.click(button)
    expect(screen.getByTestId('extract-dialog')).toHaveAttribute('data-source', 's-extract')
  })

  it('原文为空时按钮禁用并提示，不打开对话框', async () => {
    render(<ResearchPane owner={ownerWith([source({ excerpt: '' })], 'ostNode')} />)
    const button = screen.getByRole('button', { name: '提炼为机会/假设' })
    expect(button).toBeDisabled()
    expect(screen.getByText('没有原文，无法提炼')).toBeInTheDocument()

    await userEvent.click(button)
    expect(screen.queryByTestId('extract-dialog')).toBeNull()
  })

  it('应用成功后关闭对话框并显示创建数量', async () => {
    render(<ResearchPane owner={ownerWith([source({ id: 's-apply' })], 'assumption')} />)
    await userEvent.click(screen.getByRole('button', { name: '提炼为机会/假设' }))
    await userEvent.click(screen.getByRole('button', { name: 'stub-apply' }))

    expect(screen.queryByTestId('extract-dialog')).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('已应用：新建 1 个机会、2 条假设。')
  })

  it('对话框关闭但不应用时不显示成功反馈', async () => {
    render(<ResearchPane owner={ownerWith([source({ id: 's-close' })], 'assumption')} />)
    await userEvent.click(screen.getByRole('button', { name: '提炼为机会/假设' }))
    await userEvent.click(screen.getByRole('button', { name: 'stub-close' }))

    expect(screen.queryByTestId('extract-dialog')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })
})
