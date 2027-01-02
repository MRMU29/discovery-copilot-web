// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import type { Assumption, OstNode, ResearchSource } from '@/schemas/entities'
import type { ExtractProjectContext } from '@/services/source-extract'
import { SourceExtractDialog } from '@/pages/project/experiments/SourceExtractDialog'

const { loadExtractContext, applySourceExtraction, extractSourceCandidates, estimateExtractSourceRun } = vi.hoisted(
  () => ({
    loadExtractContext: vi.fn(),
    applySourceExtraction: vi.fn(),
    extractSourceCandidates: vi.fn(),
    estimateExtractSourceRun: vi.fn(() => ({ inputTokens: 100, usd: null })),
  }),
)

// 保留真实 schema / builder（Relay 面板要用），只替换会碰 DB 或网络的边界。
vi.mock('@/services/source-extract', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/source-extract')>()
  return { ...actual, loadExtractContext, extractSourceCandidates, estimateExtractSourceRun }
})
vi.mock('@/pages/project/experiments/source-extract-apply', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/pages/project/experiments/source-extract-apply')>()
  return { ...actual, applySourceExtraction }
})
vi.mock('@/components/plugins/PromptTemplatePicker', () => ({ PromptTemplatePicker: () => null }))
vi.mock('@/services/ai-providers', () => ({
  listProviders: vi.fn(async () => []),
  resolveDefaultProvider: vi.fn(async () => null),
  createProviderForRow: vi.fn(),
  getProviderSessionKey: vi.fn(() => ''),
  setProviderSessionKey: vi.fn(),
  testProviderConnection: vi.fn(),
  createProvider: vi.fn(),
  setDefaultProvider: vi.fn(),
}))
vi.mock('@/services/settings', () => ({
  getSettings: vi.fn(async () => ({ aiMode: 'relay' })),
}))
vi.mock('@/services/onboarding', () => ({
  getOnboarding: vi.fn(async () => ({ promptRelay: true })),
  markOnboardingDone: vi.fn(async () => undefined),
}))

const T0 = '2026-12-01T00:00:00.000Z'

function source(overrides: Partial<ResearchSource> = {}): ResearchSource {
  return {
    id: 's1',
    title: '访谈 07：价格敏感',
    url: 'https://example.com/07',
    excerpt: '超过 330 我就不会续了，要是能按周把配好的鲜食送到家，我肯定订。',
    summary: null,
    keyPoints: [],
    addedAt: '2026-12-02T00:00:00.000Z',
    ...overrides,
  }
}

function node(overrides: Partial<OstNode> = {}): OstNode {
  return {
    id: 'o1',
    projectId: 'p1',
    type: 'outcome',
    parentId: null,
    title: '养宠家庭吃得省心',
    position: { x: 120, y: 120 },
    linkedAssumptionId: null,
    linkedExperimentId: null,
    importance: null,
    satisfaction: null,
    sources: [],
    createdAt: T0,
    ...overrides,
  }
}

function assumption(id: string, statement: string): Assumption {
  return {
    id,
    projectId: 'p1',
    type: 'value',
    statement,
    impact: 4,
    risk: 3,
    confidence: null,
    priorityScore: 12,
    status: 'open',
    sources: [],
    createdAt: T0,
    updatedAt: T0,
  }
}

function contextWithOutcome(): ExtractProjectContext {
  return {
    projectName: '鲜食订阅',
    projectDescription: '面向城市养宠家庭的鲜食订阅服务',
    nodes: [
      node(),
      node({ id: 'o2', title: '工作日也能吃得健康' }),
      node({ id: 'op1', type: 'opportunity', parentId: 'o1', title: '想喂鲜食但没时间每周备餐' }),
    ],
    assumptions: [assumption('a1', '用户愿意为按周配送付费')],
  }
}

const PAYLOAD = JSON.stringify({
  opportunities: [
    { title: '想喂鲜食但没时间每周备餐' },
    { title: '希望能按周把配好的鲜食送到家' },
  ],
  assumptions: [
    { statement: '用户愿意为按周配送付费', type: 'value', impact: 4, risk: 3 },
    { statement: '养宠家庭愿意每月支付 300 元订阅鲜食', type: 'value', impact: 4, risk: 4 },
  ],
})

/** 走 Relay 路径进入审核预览：生成 Prompt → 下一步粘贴 → 粘贴 JSON → 解析。 */
async function reachPreview(payload: string) {
  await userEvent.click(screen.getByRole('button', { name: '生成 Prompt' }))
  await userEvent.click(await screen.findByRole('button', { name: /下一步：粘贴结果/ }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: payload } })
  await userEvent.click(screen.getByRole('button', { name: '解析结果' }))
  await screen.findByRole('region', { name: '候选机会' })
}

function renderDialog(props: Partial<{ onClose: () => void; onApplied: (r: { opportunities: number; assumptions: number }) => void }> = {}) {
  const onClose = props.onClose ?? vi.fn()
  const onApplied = props.onApplied ?? vi.fn()
  render(
    <SourceExtractDialog
      projectId="p1"
      source={source()}
      onClose={onClose}
      onApplied={onApplied}
    />,
  )
  return { onClose, onApplied }
}

beforeEach(() => {
  loadExtractContext.mockResolvedValue(contextWithOutcome())
  applySourceExtraction.mockResolvedValue({ opportunities: 1, assumptions: 1 })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('SourceExtractDialog — 审核预览', () => {
  it('两组候选分别列出；重复项标「可能已存在」且默认不勾，新条目默认勾选', async () => {
    renderDialog()
    await reachPreview(PAYLOAD)

    const oppRegion = screen.getByRole('region', { name: '候选机会' })
    expect(within(oppRegion).getByText('可能已存在')).toBeInTheDocument()
    const oppChecks = within(oppRegion).getAllByRole('checkbox') as HTMLInputElement[]
    expect(oppChecks).toHaveLength(2)
    expect(oppChecks[0]!.checked).toBe(false) // 与已有机会标题相同 → 默认不勾
    expect(oppChecks[1]!.checked).toBe(true)
    expect(within(oppRegion).getByLabelText('第 1 条机会标题')).toHaveValue('想喂鲜食但没时间每周备餐')

    const assumptionRegion = screen.getByRole('region', { name: '候选假设' })
    expect(within(assumptionRegion).getByText('可能已存在')).toBeInTheDocument()
    const assumptionChecks = within(assumptionRegion).getAllByRole('checkbox') as HTMLInputElement[]
    expect(assumptionChecks[0]!.checked).toBe(false) // 与已有假设陈述相同 → 默认不勾
    expect(assumptionChecks[1]!.checked).toBe(true)
    expect(within(assumptionRegion).getByLabelText('第 2 条假设陈述')).toHaveValue(
      '养宠家庭愿意每月支付 300 元订阅鲜食',
    )
    // 证据与信心不归 AI：预览里没有 confidence 输入
    expect(within(assumptionRegion).queryByLabelText(/信心/)).toBeNull()
  })

  it('父 outcome 默认选第一个且可切换；应用只提交勾选项与所选父节点', async () => {
    const { onClose, onApplied } = renderDialog()
    await reachPreview(PAYLOAD)

    const select = screen.getByLabelText('机会挂到哪个目标结果（outcome）下（必选）')
    expect(select).toHaveValue('o1')
    await userEvent.selectOptions(select, 'o2')

    // 重复项默认不勾：实际选中的是「1 个新机会 + 1 条新假设」
    expect(screen.getByRole('button', { name: /应用选中的 2 条/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /应用选中的 2 条/ }))

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(applySourceExtraction).toHaveBeenCalledTimes(1)
    const arg = applySourceExtraction.mock.calls[0]![0]
    expect(arg.projectId).toBe('p1')
    expect(arg.parentId).toBe('o2')
    expect(arg.opportunities).toEqual([{ title: '希望能按周把配好的鲜食送到家' }])
    expect(arg.assumptions).toEqual([
      { statement: '养宠家庭愿意每月支付 300 元订阅鲜食', type: 'value', impact: 4, risk: 4 },
    ])
    expect(arg.nodes).toHaveLength(3)
    expect(arg.source.id).toBe('s1')
    expect(onApplied).toHaveBeenCalledWith({ opportunities: 1, assumptions: 1 })
  })
})

describe('SourceExtractDialog — 无 outcome 与错误处理', () => {
  it('项目没有 outcome 时机会区禁用并提示，候选勾选被禁用，假设仍可应用', async () => {
    loadExtractContext.mockResolvedValue({
      projectName: '鲜食订阅',
      projectDescription: '',
      nodes: [],
      assumptions: [],
    })
    const { onClose, onApplied } = renderDialog()
    await reachPreview(PAYLOAD)

    const oppRegion = screen.getByRole('region', { name: '候选机会' })
    expect(within(oppRegion).getByText(/还没有目标结果（outcome）节点/)).toBeInTheDocument()
    expect(within(oppRegion).queryByLabelText('机会挂到哪个目标结果（outcome）下（必选）')).toBeNull()
    for (const checkbox of within(oppRegion).getAllByRole('checkbox') as HTMLInputElement[]) {
      expect(checkbox).toBeDisabled()
    }
    // 2 条假设可勾（此处均无已有项，全部默认勾选）
    const assumptionChecks = within(screen.getByRole('region', { name: '候选假设' })).getAllByRole('checkbox')
    expect(assumptionChecks.every((checkbox) => (checkbox as HTMLInputElement).checked)).toBe(true)

    await userEvent.click(screen.getByRole('button', { name: /应用选中的 2 条/ }))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    const arg = applySourceExtraction.mock.calls[0]![0]
    expect(arg.opportunities).toEqual([])
    expect(arg.parentId).toBeNull()
    expect(arg.assumptions).toHaveLength(2)
    expect(onApplied).toHaveBeenCalledWith({ opportunities: 1, assumptions: 1 })
  })

  it('应用失败（容量/父规则 DomainError）在对话框内可见报错且不关闭', async () => {
    applySourceExtraction.mockRejectedValue(new Error('单项目 OST 节点数将超过上限（现有 300，上限 300）'))
    const { onClose, onApplied } = renderDialog()
    await reachPreview(PAYLOAD)

    await userEvent.click(screen.getByRole('button', { name: /应用选中的 2 条/ }))

    expect(await screen.findByRole('alert')).toHaveTextContent('单项目 OST 节点数将超过上限')
    expect(onClose).not.toHaveBeenCalled()
    expect(onApplied).not.toHaveBeenCalled()
    // 仍在预览阶段，用户可调整勾选后重试
    expect(screen.getByRole('region', { name: '候选机会' })).toBeInTheDocument()
  })

  it('一条都没勾时应用按钮禁用，不调用应用', async () => {
    loadExtractContext.mockResolvedValue({
      projectName: '鲜食订阅',
      projectDescription: '',
      nodes: [],
      assumptions: [],
    })
    renderDialog()
    await reachPreview(
      JSON.stringify({
        opportunities: [],
        assumptions: [{ statement: '只有一条候选假设', type: 'value', impact: 3, risk: 3 }],
      }),
    )

    const assumptionRegion = screen.getByRole('region', { name: '候选假设' })
    const checkbox = within(assumptionRegion).getAllByRole('checkbox')[0]!
    expect((checkbox as HTMLInputElement).checked).toBe(true)
    await userEvent.click(checkbox)

    expect(screen.getByRole('button', { name: /应用选中的 0 条/ })).toBeDisabled()
    expect(applySourceExtraction).not.toHaveBeenCalled()
  })
})
