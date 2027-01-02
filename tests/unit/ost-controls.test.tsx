// @vitest-environment jsdom
import { useState } from 'react'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { DndContext } from '@dnd-kit/core'
import { OstNodeCard } from '@/pages/project/ost/OstNodeCard'
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  NODE_HEIGHT,
  NODE_WIDTH,
  OST_COMPACT_ACTIONS_BELOW,
  isCompactOstZoom,
  ostActionsScale,
} from '@/pages/project/ost/ost-meta'
import { ostNodeSchema, type OstNode } from '@/schemas/entities'

afterEach(cleanup)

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

function renderCard(zoom: number, overrides: Partial<OstNode> = {}) {
  const handlers = {
    onCut: vi.fn(),
    onPasteInto: vi.fn(),
    onEdit: vi.fn(),
    onDelete: vi.fn(),
    onPosition: vi.fn(),
  }
  const result = render(
    <DndContext>
      <OstNodeCard
        node={node(overrides)}
        zoom={zoom}
        assumption={null}
        experiment={null}
        cutting={false}
        {...handlers}
      />
    </DndContext>,
  )
  return { ...result, ...handlers }
}

describe('低缩放下的 OST 节点操作区（画布缩放不把按钮一起缩没）', () => {
  it('阈值：0.8 以下才切换紧凑模式', () => {
    expect(OST_COMPACT_ACTIONS_BELOW).toBe(0.8)
    expect(isCompactOstZoom(0.4)).toBe(true)
    expect(isCompactOstZoom(0.79)).toBe(true)
    expect(isCompactOstZoom(0.8)).toBe(false)
    expect(isCompactOstZoom(1)).toBe(false)
    expect(isCompactOstZoom(2)).toBe(false)
  })

  it('反向缩放系数是 1/zoom，非紧凑或非法缩放退回 1', () => {
    expect(ostActionsScale(0.4)).toBeCloseTo(2.5)
    expect(ostActionsScale(0.5)).toBeCloseTo(2)
    expect(ostActionsScale(0.8)).toBe(1)
    expect(ostActionsScale(1)).toBe(1)
    expect(ostActionsScale(0)).toBe(1)
    expect(ostActionsScale(Number.NaN)).toBe(1)
  })

  it('缩到 40% 时操作区脱开卡片流，写入 1/zoom 的反向缩放', () => {
    const { container } = renderCard(0.4)
    const bar = container.querySelector<HTMLElement>('[data-ost-actions="compact"]')
    expect(bar).not.toBeNull()
    expect(bar).toHaveClass('dc-ost-actions-compact')
    // 卡片缩 0.4、操作区放大 2.5 → 屏幕上仍是 1:1（12px 字 / 36px 按钮）。
    expect(bar?.style.getPropertyValue('--dc-ost-actions-scale')).toBe('2.5')
    // 同时给卡片挂 group + 原生 title：悬停看操作区时也能读到被缩小的标题。
    const card = container.querySelector('.group')
    expect(card).toHaveAttribute('title', '养宠家庭想喂鲜食，但被制作时间劝退')

    // 按钮仍在 DOM 里（只是默认收起，悬停/聚焦由 CSS 展开）。
    expect(screen.getByRole('button', { name: '编辑' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '换父' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '删除' })).toBeInTheDocument()
  })

  it('100% 时保持原来的卡片内操作行，不做任何缩放', () => {
    const { container } = renderCard(1)
    const bar = container.querySelector<HTMLElement>('[data-ost-actions="inline"]')
    expect(bar).not.toBeNull()
    expect(bar).toHaveClass('mt-1.5', 'flex', 'gap-1')
    expect(bar?.style.getPropertyValue('--dc-ost-actions-scale')).toBe('')
    expect(container.querySelector('.dc-ost-actions-compact')).toBeNull()
    expect(container.querySelector('.group')).not.toHaveAttribute('title')
  })

  it('紧凑模式下键盘等价操作不变：Enter 编辑、X 剪切、V 粘贴、方向键移动', async () => {
    const { container, onEdit, onCut, onPasteInto, onPosition } = renderCard(0.4)
    const card = container.querySelector<HTMLElement>('.group')!
    card.focus()
    await userEvent.keyboard('{Enter}')
    expect(onEdit).toHaveBeenCalledTimes(1)
    await userEvent.keyboard('x')
    expect(onCut).toHaveBeenCalledWith('n1')
    await userEvent.keyboard('v')
    expect(onPasteInto).toHaveBeenCalledWith('n1')
    await userEvent.keyboard('{ArrowRight}')
    expect(onPosition).toHaveBeenCalledWith('n1', 720, 240)
  })

  it('方向键连按 200 次右仍夹在画布内，坐标保持 8 的倍数', () => {
    function Harness() {
      const [position, setPosition] = useState({ x: 0, y: 0 })
      return (
        <DndContext>
          <OstNodeCard
            node={node({ position })}
            zoom={1}
            assumption={null}
            experiment={null}
            cutting={false}
            onCut={() => undefined}
            onPasteInto={() => undefined}
            onEdit={() => undefined}
            onDelete={() => undefined}
            onPosition={(_id, x, y) => setPosition({ x, y })}
          />
        </DndContext>
      )
    }
    const { container } = render(<Harness />)
    const card = container.querySelector<HTMLElement>('.group')!
    card.focus()
    for (let i = 0; i < 200; i += 1) fireEvent.keyDown(card, { key: 'ArrowRight' })
    const finalX = Number.parseFloat(card.style.left)
    expect(finalX).toBeLessThanOrEqual(CANVAS_WIDTH - NODE_WIDTH)
    expect(finalX % 8).toBe(0)
    expect(finalX).toBe(2176)

    for (let i = 0; i < 200; i += 1) fireEvent.keyDown(card, { key: 'ArrowDown' })
    const finalY = Number.parseFloat(card.style.top)
    expect(finalY).toBeLessThanOrEqual(CANVAS_HEIGHT - NODE_HEIGHT)
    expect(finalY % 8).toBe(0)
    expect(finalY).toBe(1304)
  })

  it('tokens.css 给出默认收起 + 悬停/聚焦展开 + 触屏不藏入口的规则', () => {
    const css = readFileSync('src/styles/tokens.css', 'utf8')
    expect(css).toContain('.dc-ost-actions-compact')
    expect(css).toContain('transform: scale(var(--dc-ost-actions-scale, 1))')
    expect(css).toContain('.group:hover > .dc-ost-actions-compact')
    expect(css).toContain('.group:focus-within > .dc-ost-actions-compact')
    // 触屏没有 hover：紧凑样式里的绝对定位/反向缩放都要撤回，保持原样可点。
    expect(css).toMatch(/@media \(hover: none\) \{[\s\S]*?\.dc-ost-actions-compact \{[^}]*position: static;[^}]*transform: none;/)
  })
})
