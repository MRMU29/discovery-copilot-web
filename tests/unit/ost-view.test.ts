import { describe, expect, it } from 'vitest'
import type { OstNode } from '@/schemas/entities'
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  NODE_GAP,
  NODE_HEIGHT,
  NODE_WIDTH,
  childSlot,
  descendantIds,
  fitToNodes,
  freeSlot,
  ostTableRows,
  snapPosition,
  tidyLayout,
  visibleNodes,
} from '@/pages/project/ost/ost-meta'

function node(partial: Partial<OstNode> & { id: string; type: OstNode['type'] }): OstNode {
  return {
    id: partial.id,
    projectId: 'p1',
    type: partial.type,
    parentId: partial.parentId ?? null,
    title: partial.title ?? `节点 ${partial.id}`,
    position: partial.position ?? { x: 0, y: 0 },
    linkedAssumptionId: partial.linkedAssumptionId ?? null,
    importance: partial.importance ?? null,
    satisfaction: partial.satisfaction ?? null,
    linkedExperimentId: partial.linkedExperimentId ?? null,
    sources: partial.sources ?? [],
    createdAt: '2026-10-03T00:00:00.000Z',
  }
}

describe('visibleNodes (§5.4 viewport culling)', () => {
  const nodes = [
    node({ id: 'inside', type: 'outcome', position: { x: 100, y: 100 } }),
    node({ id: 'partial', type: 'outcome', position: { x: 190, y: 190 } }),
    node({ id: 'outside', type: 'outcome', position: { x: 5000, y: 5000 } }),
  ]

  it('keeps nodes intersecting the visible rect (with node box size)', () => {
    const visible = visibleNodes(nodes, { x: 0, y: 0, width: 300, height: 300 })
    expect(visible.has('inside')).toBe(true)
    // partial overlaps at x=190 with width NODE_WIDTH=220 → intersects
    expect(visible.has('partial')).toBe(true)
    expect(visible.has('outside')).toBe(false)
  })

  it('culls everything outside the rect', () => {
    const visible = visibleNodes(nodes, { x: 4000, y: 4000, width: 100, height: 100 })
    expect(visible.size).toBe(0)
  })

  it('uses the declared node box size for intersections', () => {
    expect(NODE_WIDTH).toBeGreaterThan(0)
    expect(NODE_HEIGHT).toBeGreaterThan(0)
    // Node box starts 1px inside the rect's right/bottom edge → still intersects.
    const touching = visibleNodes(
      [node({ id: 'edge', type: 'solution', position: { x: NODE_WIDTH - 1, y: NODE_HEIGHT - 1 } })],
      { x: 0, y: 0, width: NODE_WIDTH, height: NODE_HEIGHT },
    )
    expect(touching.has('edge')).toBe(true)
    const justOutside = visibleNodes(
      [node({ id: 'off', type: 'solution', position: { x: NODE_WIDTH + 1, y: NODE_HEIGHT + 1 } })],
      { x: 0, y: 0, width: NODE_WIDTH, height: NODE_HEIGHT },
    )
    expect(justOutside.has('off')).toBe(false)
  })
})

describe('descendantIds', () => {
  const tree = [
    node({ id: 'root', type: 'outcome' }),
    node({ id: 'opp1', type: 'opportunity', parentId: 'root' }),
    node({ id: 'opp2', type: 'opportunity', parentId: 'root' }),
    node({ id: 'sol1', type: 'solution', parentId: 'opp1' }),
    node({ id: 'exp1', type: 'experiment', parentId: 'sol1' }),
  ]

  it('collects the whole subtree (BFS)', () => {
    const doomed = descendantIds(tree, 'root')
    expect(doomed).toEqual(new Set(['opp1', 'opp2', 'sol1', 'exp1']))
  })

  it('returns an empty set for a leaf', () => {
    expect(descendantIds(tree, 'exp1').size).toBe(0)
  })
})

describe('ostTableRows (§8.5 equivalent table view)', () => {
  const nodes = [
    node({ id: 'sol', type: 'solution', parentId: 'opp', title: '每周订阅菜单' }),
    node({ id: 'opp', type: 'opportunity', parentId: 'root', title: '被制作时间劝退', linkedAssumptionId: 'a1' }),
    node({ id: 'root', type: 'outcome', title: '验证订阅需求', position: { x: 110, y: 40 } }),
  ]
  const assumptions = [
    { id: 'a1', projectId: 'p1', type: 'value', statement: '用户愿意付费', impact: 4, risk: 4, confidence: null, priorityScore: 16, status: 'open', createdAt: '', updatedAt: '' },
  ] as never[]
  const experiments = [] as never[]

  it('joins parent/assumption titles and reports positions', () => {
    const rows = ostTableRows(nodes, assumptions, experiments)
    const opp = rows.find((r) => r.id === 'opp')!
    expect(opp.parentTitle).toBe('验证订阅需求')
    expect(opp.assumptionTitle).toBe('用户愿意付费')
    expect(opp.experimentTitle).toBe('—')
    const root = rows.find((r) => r.id === 'root')!
    expect(root.parentTitle).toBe('—')
    expect(root.x).toBe(110)
  })
})

describe('ostTableRows — 按机会分排序', () => {
  const nodes = [
    node({ id: 'low', type: 'opportunity', title: 'B', importance: 2, satisfaction: 2 }),
    node({ id: 'high', type: 'opportunity', title: 'A', importance: 5, satisfaction: 1 }),
    node({ id: 'unrated', type: 'opportunity', title: 'C' }),
    node({ id: 'outcome', type: 'outcome', title: 'D' }),
  ]

  it('默认顺序仍按「类型 + 标题」', () => {
    // localeCompare 下 'opportunity' < 'outcome'，所以机会节点排在目标结果之前
    expect(ostTableRows(nodes, [], []).map((r) => r.id)).toEqual(['high', 'low', 'unrated', 'outcome'])
  })

  it('按机会分：高的在前，未评分的沉底', () => {
    const rows = ostTableRows(nodes, [], [], 'score')
    expect(rows.map((r) => r.id)).toEqual(['high', 'low', 'unrated', 'outcome'])
    expect(rows.map((r) => r.score)).toEqual([9, 2, null, null])
  })

  it('分数只在机会节点上出现', () => {
    const rows = ostTableRows(nodes, [], [], 'score')
    const outcome = rows.find((r) => r.id === 'outcome')
    expect(outcome?.score).toBeNull()
  })
})

describe('fitToNodes（首屏适应视图）', () => {
  const viewport = { width: 1080, height: 640 }

  it('空树退回 100% 且不滚动', () => {
    expect(fitToNodes([], viewport)).toEqual({ zoom: 1, scrollLeft: 0, scrollTop: 0 })
  })

  it('宽树缩到装得下：2400 宽的树在 1080 视口里不再只露一角', () => {
    const nodes = [
      node({ id: 'left', type: 'outcome', position: { x: 0, y: 0 } }),
      node({ id: 'right', type: 'outcome', position: { x: 2180, y: 0 } }),
    ]
    const { zoom } = fitToNodes(nodes, viewport)
    // 包围盒 2400 宽 + 两侧 padding，必须缩到 50% 以下才装得进 1080
    expect(zoom).toBeLessThan(0.5)
    expect(zoom).toBeGreaterThanOrEqual(0.4)
  })

  it('缩放后的内容宽度不超过视口', () => {
    const nodes = [
      node({ id: 'a', type: 'outcome', position: { x: 0, y: 0 } }),
      node({ id: 'b', type: 'outcome', position: { x: 2180, y: 1200 } }),
    ]
    const { zoom } = fitToNodes(nodes, viewport)
    expect(2400 * zoom).toBeLessThanOrEqual(viewport.width)
    expect(1400 * zoom).toBeLessThanOrEqual(viewport.height)
  })

  it('小树不放大：单节点仍是 100%', () => {
    expect(fitToNodes([node({ id: 'one', type: 'outcome', position: { x: 120, y: 120 } })], viewport).zoom).toBe(1)
  })

  it('把包围盒中心滚到视口中心', () => {
    const nodes = [
      node({ id: 'a', type: 'outcome', position: { x: 1000, y: 600 } }),
      node({ id: 'b', type: 'outcome', position: { x: 1200, y: 700 } }),
    ]
    const { zoom, scrollLeft, scrollTop } = fitToNodes(nodes, viewport)
    // 中心 (1210, 698) 应落在视口中点
    expect(scrollLeft + viewport.width / 2).toBeCloseTo(1210 * zoom, 0)
    expect(scrollTop + viewport.height / 2).toBeCloseTo(698 * zoom, 0)
  })

  it('滚动量不为负（包围盒贴着左上角时）', () => {
    const result = fitToNodes([node({ id: 'a', type: 'outcome', position: { x: 0, y: 0 } })], viewport)
    expect(result.scrollLeft).toBeGreaterThanOrEqual(0)
    expect(result.scrollTop).toBeGreaterThanOrEqual(0)
  })

  it('缩放落在 10% 的刻度上（与 UI 显示一致）', () => {
    const nodes = [
      node({ id: 'a', type: 'outcome', position: { x: 0, y: 0 } }),
      node({ id: 'b', type: 'outcome', position: { x: 1500, y: 900 } }),
    ]
    const { zoom } = fitToNodes(nodes, viewport)
    expect(Math.round(zoom * 10)).toBeCloseTo(zoom * 10, 5)
  })

  it('视口尺寸为 0 时不崩（首帧未布局）', () => {
    expect(fitToNodes([node({ id: 'a', type: 'outcome' })], { width: 0, height: 0 })).toEqual({
      zoom: 1,
      scrollLeft: 0,
      scrollTop: 0,
    })
  })
})

describe('freeSlot（新建节点避让）', () => {
  it('空树落在左上起点', () => {
    expect(freeSlot([])).toEqual({ x: 120, y: 120 })
  })

  it('连续新建不再叠在同一坐标', () => {
    const first = freeSlot([])
    const nodes = [node({ id: 'n1', type: 'outcome', position: first })]
    const second = freeSlot(nodes)
    expect(second).not.toEqual(first)
    // 横向错开一格（NODE_WIDTH + NODE_GAP）
    expect(second.x - first.x).toBeGreaterThanOrEqual(NODE_WIDTH)
  })

  it('已占位置被跳过，返回的落点不与任何节点重叠', () => {
    const occupied = [
      node({ id: 'a', type: 'outcome', position: { x: 120, y: 120 } }),
      node({ id: 'b', type: 'outcome', position: { x: 380, y: 120 } }),
      node({ id: 'c', type: 'outcome', position: { x: 120, y: 256 } }),
    ]
    const slot = freeSlot(occupied)
    for (const n of occupied) {
      const overlap =
        slot.x < n.position.x + NODE_WIDTH &&
        slot.x + NODE_WIDTH > n.position.x &&
        slot.y < n.position.y + NODE_HEIGHT &&
        slot.y + NODE_HEIGHT > n.position.y
      expect(overlap, `与 ${n.id} 重叠`).toBe(false)
    }
  })

  it('画布排满后退到包围盒下方，仍不与现有节点重叠', () => {
    const full = Array.from({ length: 12 }, (_, i) =>
      node({ id: `n${i}`, type: 'outcome', position: { x: 120 + i * 260, y: 120 } }),
    )
    const slot = freeSlot(full)
    expect(slot.y).toBeGreaterThan(120)
  })
})

describe('childSlot（子节点落点）', () => {
  const parent = node({ id: 'p', type: 'outcome', position: { x: 500, y: 200 } })

  it('第一个子节点在父节点正下方', () => {
    const slot = childSlot([parent], parent)
    expect(slot.x).toBe(500)
    expect(slot.y).toBe(200 + NODE_HEIGHT + NODE_GAP)
  })

  it('后续兄弟左右交替错开，不重叠', () => {
    const first = childSlot([parent], parent)
    const withOne = [parent, node({ id: 'c1', type: 'opportunity', parentId: 'p', position: first })]
    const second = childSlot(withOne, parent)
    expect(second.x).not.toBe(first.x)
    expect(Math.abs(second.x - first.x)).toBeGreaterThanOrEqual(NODE_WIDTH)
  })

  it('父节点靠左边时不会算出负坐标', () => {
    const leftParent = node({ id: 'lp', type: 'outcome', position: { x: 0, y: 0 } })
    const kids = [0, 1, 2, 3].map((i) =>
      node({ id: `k${i}`, type: 'opportunity', parentId: 'lp', position: { x: 0, y: 0 } }),
    )
    expect(childSlot([leftParent, ...kids], leftParent).x).toBeGreaterThanOrEqual(0)
  })
})

describe('tidyLayout（整理布局）', () => {
  it('空树返回空数组', () => {
    expect(tidyLayout([])).toEqual([])
  })

  it('重叠的节点被拆开：不再共用同一坐标', () => {
    const nodes = [
      node({ id: 'a', type: 'outcome', title: 'A', position: { x: 120, y: 120 } }),
      node({ id: 'b', type: 'outcome', title: 'B', position: { x: 120, y: 120 } }),
      node({ id: 'c', type: 'outcome', title: 'C', position: { x: 120, y: 120 } }),
    ]
    const placements = tidyLayout(nodes)
    const coords = placements.map((p) => `${p.x},${p.y}`)
    expect(new Set(coords).size).toBe(3)
  })

  it('每个节点都拿到位置，不遗漏也不多出', () => {
    const nodes = [
      node({ id: 'root', type: 'outcome' }),
      node({ id: 'o1', type: 'opportunity', parentId: 'root' }),
      node({ id: 'o2', type: 'opportunity', parentId: 'root' }),
      node({ id: 's1', type: 'solution', parentId: 'o1' }),
    ]
    const placements = tidyLayout(nodes)
    expect(placements.map((p) => p.id).sort()).toEqual(['o1', 'o2', 'root', 's1'])
  })

  it('按层级分行：子节点 y 大于父节点 y', () => {
    const nodes = [
      node({ id: 'root', type: 'outcome', title: 'root' }),
      node({ id: 'child', type: 'opportunity', parentId: 'root', title: 'child' }),
      node({ id: 'grand', type: 'solution', parentId: 'child', title: 'grand' }),
    ]
    const byId = new Map(tidyLayout(nodes).map((p) => [p.id, p]))
    expect(byId.get('child')!.y).toBeGreaterThan(byId.get('root')!.y)
    expect(byId.get('grand')!.y).toBeGreaterThan(byId.get('child')!.y)
  })

  it('同层节点不重叠', () => {
    const nodes = Array.from({ length: 5 }, (_, i) =>
      node({ id: `n${i}`, type: 'opportunity', parentId: 'root', title: `T${i}` }),
    )
    const root = node({ id: 'root', type: 'outcome', title: 'root' })
    const placements = tidyLayout([root, ...nodes]).filter((p) => p.id !== 'root')
    const xs = placements.map((p) => p.x).sort((a, b) => a - b)
    for (let i = 1; i < xs.length; i += 1) {
      expect(xs[i]! - xs[i - 1]!).toBeGreaterThanOrEqual(NODE_WIDTH)
    }
  })

  it('结果坐标不为负（居中不会把首行推出画布左边界）', () => {
    const nodes = Array.from({ length: 9 }, (_, i) =>
      node({ id: `n${i}`, type: 'outcome', title: `T${i}` }),
    )
    for (const p of tidyLayout(nodes)) {
      expect(p.x).toBeGreaterThanOrEqual(0)
      expect(p.y).toBeGreaterThanOrEqual(0)
    }
  })

  it('父节点指向不存在的节点时，该节点当作根处理，不崩', () => {
    const nodes = [node({ id: 'orphan', type: 'solution', parentId: 'missing', title: 'orphan' })]
    expect(tidyLayout(nodes)).toHaveLength(1)
  })

  it('脏数据里有环也不会死循环', () => {
    const nodes = [
      node({ id: 'a', type: 'outcome', parentId: 'b', title: 'a' }),
      node({ id: 'b', type: 'opportunity', parentId: 'a', title: 'b' }),
    ]
    expect(tidyLayout(nodes)).toHaveLength(2)
  })
})

describe('snapPosition（拖拽落点吸附 8px 网格）', () => {
  it('非 8 的倍数落到最近的 8 的倍数', () => {
    expect(snapPosition(10, 13)).toEqual({ x: 8, y: 16 })
    expect(snapPosition(11.9, 3.9)).toEqual({ x: 8, y: 0 })
    expect(snapPosition(12, 4)).toEqual({ x: 16, y: 8 })
  })

  it('已对齐的坐标保持不变', () => {
    expect(snapPosition(0, 0)).toEqual({ x: 0, y: 0 })
    expect(snapPosition(16, 24)).toEqual({ x: 16, y: 24 })
    expect(snapPosition(120, 216)).toEqual({ x: 120, y: 216 })
  })

  it('负值与 0 仍被钳制在 0', () => {
    expect(snapPosition(-1, -0)).toEqual({ x: 0, y: 0 })
    expect(snapPosition(-3.5, -5)).toEqual({ x: 0, y: 0 })
    expect(snapPosition(-1000, -0.4)).toEqual({ x: 0, y: 0 })
  })

  it('大坐标钳制在画布内，结果仍落在网格上', () => {
    const big = snapPosition(1_000_000, 12_345_678.9)
    expect(Number.isFinite(big.x) && Number.isFinite(big.y)).toBe(true)
    expect(big.x).toBeLessThanOrEqual(CANVAS_WIDTH - NODE_WIDTH)
    expect(big.y).toBeLessThanOrEqual(CANVAS_HEIGHT - NODE_HEIGHT)
    expect(big.x % 8).toBe(0)
    expect(big.y % 8).toBe(0)

    const extreme = snapPosition(1e9, 1e9)
    expect(extreme).toEqual({ x: 2176, y: 1304 })
    expect(extreme.x).toBeLessThanOrEqual(CANVAS_WIDTH - NODE_WIDTH)
    expect(extreme.y).toBeLessThanOrEqual(CANVAS_HEIGHT - NODE_HEIGHT)
    expect(extreme.x % 8).toBe(0)
    expect(extreme.y % 8).toBe(0)

    // 非有限输入退到原点，不把 NaN 写进库
    expect(snapPosition(Number.NaN, Number.POSITIVE_INFINITY)).toEqual({ x: 0, y: 0 })
  })

  it('可指定其他网格步长', () => {
    expect(snapPosition(13, 21, 4)).toEqual({ x: 12, y: 20 })
  })
})
