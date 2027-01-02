import type { Assumption, Experiment, OstNode } from '@/schemas/entities'
import { translate } from '@/lib/i18n'
import { opportunityScore } from '@/lib/opportunity'

export type OstNodeType = OstNode['type']

/** OstCanvas 节点盒尺寸（连线锚点与视口裁剪共用）。 */
export const NODE_WIDTH = 220
export const NODE_HEIGHT = 96

/**
 * §5.3 链规则唯一权威是 `src/lib/ost-chain.ts` 的 `REQUIRED_PARENT`；
 * UI 表单直接读那份常量，这里不再保留手写副本。
 */

export const OST_TYPE_META: Record<OstNodeType, { labelKey: string; badgeClass: string }> = {
  outcome: { labelKey: 'ost.type.outcome', badgeClass: 'bg-tint-purple text-reading-ink' },
  opportunity: { labelKey: 'ost.type.opportunity', badgeClass: 'bg-tint-blue text-reading-ink' },
  solution: { labelKey: 'ost.type.solution', badgeClass: 'bg-tint-green text-reading-ink' },
  experiment: { labelKey: 'ost.type.experiment', badgeClass: 'bg-tint-orange text-reading-ink' },
}

export interface VisibleRect {
  x: number
  y: number
  width: number
  height: number
}

/** 画布逻辑尺寸（OstCanvas 与 fit 计算共用，避免两处各写一份）。 */
export const CANVAS_WIDTH = 2400
export const CANVAS_HEIGHT = 1400
/** 节点盒之外的呼吸间距：建节点避让与 fit 留白都用它。 */
export const NODE_GAP = 40

export const MIN_ZOOM = 0.4
export const MAX_ZOOM = 2
/**
 * 低于这个缩放，节点卡的操作区就不再跟着画布缩（见 OstNodeCard）。
 * 0.8 时按钮还有约 29px 高、字 9.6px；再小就点不准也读不清——那样不如
 * 把操作区按 1:1 屏幕尺寸浮出来。0.4 下限仍保留（「适应视图」需要它）。
 */
export const OST_COMPACT_ACTIONS_BELOW = 0.8

/** 当前缩放是否该启用「操作区不随画布缩小」的紧凑模式。 */
export function isCompactOstZoom(zoom: number): boolean {
  return zoom < OST_COMPACT_ACTIONS_BELOW
}

/**
 * 紧凑模式下操作区的反向缩放系数：画布缩 z，操作区放大 1/z，屏幕上仍是 1:1。
 * 非紧凑或非法缩放返回 1（不缩放）。
 */
export function ostActionsScale(zoom: number): number {
  if (!Number.isFinite(zoom) || zoom <= 0) return 1
  return isCompactOstZoom(zoom) ? 1 / zoom : 1
}
/** 缩放按 10% 量化：fit 算出的值必须落在同一把尺子上，否则 UI 显示与实际不一致。 */
export function quantizeZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(z * 10) / 10))
}

/** 拖拽落点吸附网格（px）：节点坐标取 8 的倍数，与画布 28px 点阵同源。 */
export const OST_GRID = 8

/**
 * 把拖拽/键盘落点吸附到 8px 网格，并钳制在画布内（各轴 ≥ 0 且节点盒不出右/下边界）。
 * 上界取 `CANVAS_* - NODE_*` 后再向下对齐网格，保证结果既是网格倍数也不越界。
 * 纯函数：OstCanvas 的 handleDragEnd、OstNodeCard 的方向键与单测共用同一把尺子。
 */
export function snapPosition(x: number, y: number, grid = OST_GRID): { x: number; y: number } {
  const step = Number.isFinite(grid) && grid > 0 ? grid : OST_GRID
  const snap = (value: number, max: number) => {
    if (!Number.isFinite(value)) return 0
    const maxAligned = Math.floor(Math.max(0, max) / step) * step
    const snapped = Math.round(value / step) * step
    return Math.min(maxAligned, Math.max(0, snapped))
  }
  return { x: snap(x, CANVAS_WIDTH - NODE_WIDTH), y: snap(y, CANVAS_HEIGHT - NODE_HEIGHT) }
}

export interface BoundingBox {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** 全部节点的包围盒（含节点盒尺寸）；空树返回 null。 */
export function nodesBounds(nodes: OstNode[]): BoundingBox | null {
  if (nodes.length === 0) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const node of nodes) {
    minX = Math.min(minX, node.position.x)
    minY = Math.min(minY, node.position.y)
    maxX = Math.max(maxX, node.position.x + NODE_WIDTH)
    maxY = Math.max(maxY, node.position.y + NODE_HEIGHT)
  }
  return { minX, minY, maxX, maxY }
}

export interface FitResult {
  zoom: number
  scrollLeft: number
  scrollTop: number
}

/**
 * 「适应视图」：让整棵树落进视口。
 *
 * 之前的画布默认 100% 且停在左上角，2400 宽的树在 1088 宽的视口里只露出
 * 一小角——建完 5 个节点看起来像空的。这里按包围盒算缩放（不超过 100%，
 * 小树不该被放大），再把包围盒中心滚到视口中心。
 */
export function fitToNodes(
  nodes: OstNode[],
  viewport: { width: number; height: number },
  padding = 32,
): FitResult {
  const bounds = nodesBounds(nodes)
  if (!bounds || viewport.width <= 0 || viewport.height <= 0) {
    return { zoom: 1, scrollLeft: 0, scrollTop: 0 }
  }
  const contentWidth = Math.max(1, bounds.maxX - bounds.minX) + padding * 2
  const contentHeight = Math.max(1, bounds.maxY - bounds.minY) + padding * 2
  // 小树不放大：>1 的缩放只会让卡片显得笨重，且暴露画布边缘的空白。
  const zoom = quantizeZoom(Math.min(1, viewport.width / contentWidth, viewport.height / contentHeight))
  const centerX = (bounds.minX + bounds.maxX) / 2
  const centerY = (bounds.minY + bounds.maxY) / 2
  return {
    zoom,
    scrollLeft: Math.max(0, centerX * zoom - viewport.width / 2),
    scrollTop: Math.max(0, centerY * zoom - viewport.height / 2),
  }
}

/** 两节点盒（含 NODE_GAP）是否相交。 */
function overlaps(a: { x: number; y: number }, b: { x: number; y: number }): boolean {
  return (
    a.x < b.x + NODE_WIDTH + NODE_GAP &&
    a.x + NODE_WIDTH + NODE_GAP > b.x &&
    a.y < b.y + NODE_HEIGHT + NODE_GAP &&
    a.y + NODE_HEIGHT + NODE_GAP > b.y
  )
}

/**
 * 新节点的落点：从左上开始按网格扫，取第一个不与现有节点重叠的格子。
 *
 * 之前连续新建不填坐标的节点全部落在 (120,120)，视觉上「只建成了一个」，
 * 用户会重复建出一叠看不见的节点。画布放满时退回纵向追加，绝不返回重叠点。
 */
export function freeSlot(nodes: OstNode[]): { x: number; y: number } {
  const stepX = NODE_WIDTH + NODE_GAP
  const stepY = NODE_HEIGHT + NODE_GAP
  const originX = 120
  const originY = 120
  const maxCols = Math.max(1, Math.floor((CANVAS_WIDTH - originX) / stepX))
  const maxRows = Math.max(1, Math.floor((CANVAS_HEIGHT - originY) / stepY))
  for (let row = 0; row < maxRows; row += 1) {
    for (let col = 0; col < maxCols; col += 1) {
      const candidate = { x: originX + col * stepX, y: originY + row * stepY }
      if (!nodes.some((node) => overlaps(candidate, node.position))) return candidate
    }
  }
  // 网格全满：在包围盒下方续一行，宁可超出画布也不叠在一起。
  const bounds = nodesBounds(nodes)
  return { x: originX, y: bounds ? bounds.maxY + NODE_GAP : originY }
}

/**
 * 子节点的落点：父节点正下方，按已有兄弟数左右错开，保持树形可读。
 * 兄弟多了按中心向两侧展开，避免一路向右跑出画布。
 */
export function childSlot(nodes: OstNode[], parent: OstNode): { x: number; y: number } {
  const siblings = nodes.filter((n) => n.parentId === parent.id).length
  const stepX = NODE_WIDTH + NODE_GAP
  // 第 0 个兄弟在正中，之后左右交替：+1、-1、+2、-2…
  const offset = (siblings % 2 === 0 ? 1 : -1) * Math.ceil(siblings / 2) * stepX
  return {
    x: Math.max(0, parent.position.x + offset),
    y: parent.position.y + NODE_HEIGHT + NODE_GAP,
  }
}

/**
 * 整棵树的自动布局（「整理布局」按钮）。
 *
 * 已有数据里可能存在历史遗留的重叠节点（早期版本连续新建都落在 120/120），
 * 拖是能拖，但一条条拖十几张卡不现实。这里按层（BFS 深度）重排：
 * 每层一行，行内水平居中等距；同层节点越多，行越宽。
 *
 * 只返回「要改位置的节点」，已就位的原样返回——调用方据此决定要不要写库。
 */
export function tidyLayout(nodes: OstNode[]): Array<{ id: string; x: number; y: number }> {
  if (nodes.length === 0) return []
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const childrenOf = new Map<string, OstNode[]>()
  for (const node of nodes) {
    const key = node.parentId && byId.has(node.parentId) ? node.parentId : '__roots__'
    const list = childrenOf.get(key) ?? []
    list.push(node)
    childrenOf.set(key, list)
  }

  // 按层收集：根节点（无父或父已失效）在第 0 层，子节点层数 = 父层 + 1。
  const levelOf = new Map<string, number>()
  const roots = childrenOf.get('__roots__') ?? []
  const queue: OstNode[] = [...roots]
  for (const root of roots) levelOf.set(root.id, 0)
  while (queue.length > 0) {
    const current = queue.shift()!
    const depth = levelOf.get(current.id) ?? 0
    for (const child of childrenOf.get(current.id) ?? []) {
      // 脏数据里可能有环：已经定过层就不再改，避免死循环。
      if (levelOf.has(child.id)) continue
      levelOf.set(child.id, depth + 1)
      queue.push(child)
    }
  }

  const rows = new Map<number, OstNode[]>()
  for (const node of nodes) {
    const depth = levelOf.get(node.id) ?? 0
    const row = rows.get(depth) ?? []
    row.push(node)
    rows.set(depth, row)
  }

  const stepX = NODE_WIDTH + NODE_GAP
  const stepY = NODE_HEIGHT + NODE_GAP + 40
  const originY = 80
  const placements: Array<{ id: string; x: number; y: number }> = []
  for (const [depth, row] of [...rows.entries()].sort((a, b) => a[0] - b[0])) {
    // 行内按标题排序：同一层里相关的东西挨在一起，读起来不跳。
    const ordered = [...row].sort((a, b) => a.title.localeCompare(b.title))
    const totalWidth = (ordered.length - 1) * stepX
    const startX = Math.max(NODE_GAP, Math.round((CANVAS_WIDTH - totalWidth) / 2 - NODE_WIDTH / 2))
    ordered.forEach((node, index) => {
      placements.push({ id: node.id, x: startX + index * stepX, y: originY + depth * stepY })
    })
  }
  return placements
}

/** §5.4：>150 节点时启用视口裁剪——按节点包围盒与可见矩形求交过滤。 */
export function visibleNodes(nodes: OstNode[], rect: VisibleRect): Set<string> {
  const visible = new Set<string>()
  for (const node of nodes) {
    const { x, y } = node.position
    if (
      x < rect.x + rect.width &&
      x + NODE_WIDTH > rect.x &&
      y < rect.y + rect.height &&
      y + NODE_HEIGHT > rect.y
    ) {
      visible.add(node.id)
    }
  }
  return visible
}

/** BFS 子孙集合（换父前排除自身子树，防 CYCLE 提示绕到服务层才报错）。 */
export function descendantIds(nodes: OstNode[], rootId: string): Set<string> {
  const childrenOf = new Map<string, string[]>()
  for (const node of nodes) {
    if (node.parentId) {
      const list = childrenOf.get(node.parentId) ?? []
      list.push(node.id)
      childrenOf.set(node.parentId, list)
    }
  }
  const doomed = new Set<string>()
  const queue = [rootId]
  while (queue.length > 0) {
    const current = queue.pop()!
    for (const child of childrenOf.get(current) ?? []) {
      doomed.add(child)
      queue.push(child)
    }
  }
  return doomed
}

export interface OstTableRow {
  id: string
  type: OstNodeType
  typeLabel: string
  title: string
  parentTitle: string
  assumptionTitle: string
  experimentTitle: string
  x: number
  y: number
  /** 机会分（1–10）；非机会节点或未评分为 null。 */
  score: number | null
}

/** 表格排序：默认按「类型 + 标题」，或按机会分从高到低（未评分排最后）。 */
export type OstTableSort = 'default' | 'score'

/** 表格等价视图（§8.5）：与画布同数据的线性读法，供屏幕阅读器与快速检索。 */
export function ostTableRows(
  nodes: OstNode[],
  assumptions: Assumption[],
  experiments: Experiment[],
  sort: OstTableSort = 'default',
): OstTableRow[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const assumptionById = new Map(assumptions.map((a) => [a.id, a]))
  const experimentById = new Map(experiments.map((e) => [e.id, e]))
  return [...nodes]
    .sort((a, b) => {
      if (sort === 'score') {
        const sa = opportunityScore(a)
        const sb = opportunityScore(b)
        // 未评分的沉底，但内部仍按类型 + 标题排，读起来有秩序。
        if (sa !== sb) {
          if (sa === null) return 1
          if (sb === null) return -1
          return sb - sa
        }
      }
      return a.type.localeCompare(b.type) || a.title.localeCompare(b.title)
    })
    .map((node) => ({
      id: node.id,
      type: node.type,
      typeLabel: OST_TYPE_META[node.type].labelKey,
      title: node.title,
      parentTitle: node.parentId ? (byId.get(node.parentId)?.title ?? translate('ost.meta.missingParent')) : '—',
      assumptionTitle: node.linkedAssumptionId
        ? (assumptionById.get(node.linkedAssumptionId)?.statement ?? translate('ost.meta.missingAssumption'))
        : '—',
      experimentTitle: node.linkedExperimentId
        ? (experimentById.get(node.linkedExperimentId)?.hypothesis ?? translate('ost.meta.missingExperiment'))
        : '—',
      x: Math.round(node.position.x),
      y: Math.round(node.position.y),
      score: opportunityScore(node),
    }))
}
