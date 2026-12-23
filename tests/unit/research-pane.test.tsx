// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { ResearchPane } from '@/pages/project/experiments/ResearchPane'
import type { Experiment, ResearchSource } from '@/schemas/entities'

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

function experimentWith(sources: ResearchSource[]): Experiment {
  return {
    id: 'e1',
    projectId: 'p1',
    assumptionId: null,
    hypothesis: '若把月费调到 330 元，则流失率 ≤ 5%',
    method: '对 24 位在订阅用户做价格告知',
    successCriteria: '≥ 23 位续订',
    metric: '',
    actualValue: '',
    status: 'completed',
    result: '',
    outcome: null,
    evidenceType: null,
    evidenceStrength: null,
    ifSupported: null,
    ifRefuted: null,
    sources,
    createdAt: '2026-12-02T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
  } as Experiment
}

describe('ResearchPane — 出处链接只认 http/https', () => {
  it('javascript: 出处不会被渲染成可点的链接，但原文仍然显示', () => {
    const { container } = render(
      <ResearchPane experiment={experimentWith([source({ url: 'javascript:alert(1)' })])} />,
    )
    // 这条断言就是「导入别人做的项目包」时的攻击面：一旦成链接，点一下就在本机 origin 执行
    expect(container.querySelector('a')).toBeNull()
    expect(screen.getByText('javascript:alert(1)')).toBeInTheDocument()
  })

  it('正常 https 出处仍然可点，且带 noopener', () => {
    const { container } = render(
      <ResearchPane experiment={experimentWith([source({ url: 'https://example.com/07' })])} />,
    )
    const link = container.querySelector('a')
    expect(link).toHaveAttribute('href', 'https://example.com/07')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(link).toHaveAttribute('target', '_blank')
  })

  it('没写协议时补成 https，不改变显示文本', () => {
    const { container } = render(
      <ResearchPane experiment={experimentWith([source({ url: 'example.com/07' })])} />,
    )
    expect(container.querySelector('a')).toHaveAttribute('href', 'https://example.com/07')
    expect(screen.getByText('example.com/07')).toBeInTheDocument()
  })
})
