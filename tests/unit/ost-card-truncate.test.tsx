// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { DndContext } from '@dnd-kit/core'
import { OstNodeCard } from '@/pages/project/ost/OstNodeCard'
import { assumptionSchema, experimentSchema, ostNodeSchema } from '@/schemas/entities'

const TS = '2026-12-01T00:00:00.000Z'

const node = ostNodeSchema.parse({
  id: 'n1',
  projectId: 'p1',
  type: 'opportunity',
  parentId: null,
  title: '养宠家庭想喂鲜食，但被制作时间劝退',
  position: { x: 700, y: 240 },
  createdAt: TS,
})

function assumption(statement: string) {
  return assumptionSchema.parse({
    id: 'a1',
    projectId: 'p1',
    type: 'value',
    statement,
    impact: 3,
    risk: 3,
    createdAt: TS,
    updatedAt: TS,
  })
}

function experiment(hypothesis: string) {
  return experimentSchema.parse({
    id: 'e1',
    projectId: 'p1',
    hypothesis,
    method: '访谈',
    status: 'running',
    outcome: null,
    createdAt: TS,
    updatedAt: TS,
  })
}

function renderCard(statement: string, hypothesis: string) {
  return render(
    <DndContext>
      <OstNodeCard
        node={node}
        zoom={1}
        assumption={assumption(statement)}
        experiment={experiment(hypothesis)}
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

afterEach(cleanup)

describe('OstNodeCard 的关联文本截断（truncate：max 含省略号，短文本不补省略号）', () => {
  it('短文本原样显示，不加省略号', () => {
    renderCard('短假设', '短实验')
    expect(screen.getByText('⇄ 短假设')).toBeInTheDocument()
    expect(screen.getByText('⚗ 短实验')).toBeInTheDocument()
    expect(screen.queryByText(/…/)).toBeNull()
  })

  it('恰好 18 个单元也不截断', () => {
    renderCard('甲'.repeat(18), '乙'.repeat(18))
    expect(screen.getByText(`⇄ ${'甲'.repeat(18)}`)).toBeInTheDocument()
    expect(screen.getByText(`⚗ ${'乙'.repeat(18)}`)).toBeInTheDocument()
    expect(screen.queryByText(/…/)).toBeNull()
  })

  it('超长截到 18（含省略号），且不劈开代理对', () => {
    const longStatement = '假设'.repeat(20)
    const longHypothesis = `a${'😀'.repeat(10)}`
    const { container } = renderCard(longStatement, longHypothesis)

    const statementLine = screen.getByTitle(longStatement)
    expect(statementLine.textContent).toBe(`⇄ ${longStatement.slice(0, 17)}…`)
    const hypothesisLine = screen.getByTitle(longHypothesis)
    // 切点落在第 8 个 emoji 之后：a + 8 个完整 emoji（17 单元）+ 省略号
    expect(hypothesisLine.textContent).toBe(`⚗ a${'😀'.repeat(8)}…`)
    expect(hypothesisLine.textContent?.length).toBe(20)

    // 没有任何孤立代理项
    const html = container.innerHTML
    expect(html).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
    expect(html).not.toMatch(/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/)
  })
})
