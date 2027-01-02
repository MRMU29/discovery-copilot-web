// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { AssumptionForm } from '@/pages/project/assumptions/AssumptionForm'
import { translate } from '@/lib/i18n'
import type { Assumption } from '@/schemas/entities'

const { createAssumption, updateAssumption } = vi.hoisted(() => ({
  createAssumption: vi.fn(async () => ({ id: 'a-new' })),
  updateAssumption: vi.fn(async () => undefined),
}))

vi.mock('@/services/assumptions', () => ({ createAssumption, updateAssumption }))

afterEach(() => {
  cleanup()
  createAssumption.mockClear()
  updateAssumption.mockClear()
})

const T0 = '2026-12-01T00:00:00.000Z'

function assumption(over: Partial<Assumption> & { id: string }): Assumption {
  return {
    projectId: 'p1',
    type: 'value',
    statement: `假设 ${over.id}`,
    impact: 3,
    risk: 3,
    confidence: null,
    priorityScore: 9,
    status: 'invalidated',
    sources: [],
    createdAt: T0,
    updatedAt: T0,
    ...over,
  }
}

const invalidatedRows: Assumption[] = [
  assumption({ id: 'g1', type: 'value', statement: '用户愿意为自动对账付费', updatedAt: '2026-12-01T00:00:00.000Z' }),
  assumption({ id: 'g2', type: 'value', statement: '自动催款能明显减少坏账', updatedAt: '2026-12-08T00:00:00.000Z' }),
  assumption({ id: 'g3', type: 'viability', statement: '渠道成本可控', updatedAt: '2026-12-09T00:00:00.000Z' }),
  // 未证伪的同类假设不算「已被推翻」
  assumption({ id: 'live', type: 'value', statement: '仍在验证的价值假设', status: 'open', updatedAt: '2026-12-10T00:00:00.000Z' }),
]

const typeLabel = (type: string) => translate(`assumption.type.${type}`)

function hintText(count: number, type: string, statement: string) {
  return translate('assumption.sameTypeInvalidatedHint', {
    count,
    type: typeLabel(type),
    statement,
  })
}

describe('AssumptionForm — 新建同类假设的温和提示', () => {
  it('新建且所选类型已有被推翻的假设 → 显示条数与最近一条陈述', () => {
    render(
      <AssumptionForm projectId="p1" invalidatedAssumptions={invalidatedRows} onDone={() => {}} onCancel={() => {}} />,
    )

    // 默认类型是「价值」：两条被推翻（g1、g2）；最近的是 g2；未证伪的不计。
    expect(screen.getByRole('note')).toHaveTextContent(hintText(2, 'value', '自动催款能明显减少坏账'))
  })

  it('切换类型时提示跟着更新；没有记录的类型不显示提示', async () => {
    render(
      <AssumptionForm projectId="p1" invalidatedAssumptions={invalidatedRows} onDone={() => {}} onCancel={() => {}} />,
    )
    const select = screen.getByLabelText(translate('assumption.typeLabel'))

    await userEvent.selectOptions(select, 'viability')
    expect(screen.getByRole('note')).toHaveTextContent(hintText(1, 'viability', '渠道成本可控'))

    await userEvent.selectOptions(select, 'legal')
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('最近一条陈述会被截断到合理长度', () => {
    const long = '甲'.repeat(60)
    render(
      <AssumptionForm
        projectId="p1"
        invalidatedAssumptions={[assumption({ id: 'g-long', type: 'value', statement: long })]}
        onDone={() => {}}
        onCancel={() => {}}
      />,
    )
    const note = screen.getByRole('note')
    expect(note).toHaveTextContent(`${'甲'.repeat(39)}…`)
    expect(note.textContent).not.toContain(`${'甲'.repeat(41)}`)
  })

  it('提示不阻断提交：填好陈述后照常创建假设', async () => {
    const onDone = vi.fn()
    render(
      <AssumptionForm projectId="p1" invalidatedAssumptions={invalidatedRows} onDone={onDone} onCancel={() => {}} />,
    )
    expect(screen.getByRole('note')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText(translate('assumption.statementLabel')), '新的一条价值假设')
    const submit = screen.getByRole('button', { name: translate('assumption.add') })
    expect(submit).toBeEnabled()
    await userEvent.click(submit)

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
    expect(createAssumption).toHaveBeenCalledTimes(1)
    const [projectId, input] = createAssumption.mock.calls[0] as unknown as [string, Record<string, unknown>]
    expect(projectId).toBe('p1')
    expect(input).toMatchObject({ statement: '新的一条价值假设', type: 'value' })
  })

  it('编辑模式不显示提示（重分类不需要被同一句话再提醒）', () => {
    const editing: Assumption = {
      ...assumption({ id: 'g1', type: 'value', statement: '正在编辑的假设', status: 'open' }),
    }
    render(
      <AssumptionForm initial={editing} invalidatedAssumptions={invalidatedRows} onDone={() => {}} onCancel={() => {}} />,
    )
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('父级不传 invalidatedAssumptions 时与旧行为一致：没有提示', () => {
    render(<AssumptionForm projectId="p1" onDone={() => {}} onCancel={() => {}} />)
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })
})
