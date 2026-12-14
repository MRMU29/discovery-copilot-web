import type { Assumption } from '@/schemas/entities'

/**
 * 优先级矩阵的点聚合（纯逻辑，UI 只负责画）。
 *
 * 之前严格按 (impact, risk) 画圆：14 条假设里大量同为 4/4，像素级重合后
 * 只看得见 5 个点，页头却写「共 14 条」——用户会以为数据丢了。
 * 这里把同坐标的合成一个点，由 UI 叠一个计数徽标。
 */

export interface MatrixPoint {
  x: number
  y: number
  /** 信心补数（1 − confidence），驱动圆点面积；null 信心 = 1 = 最大。 */
  z: number
  /** 同坐标的假设（≥1），按「最需要注意」排序，group[0] 为代表。 */
  group: Assumption[]
  /** 代表点（= group[0]），tooltip 与点击跳转用它。 */
  assumption: Assumption
}

/**
 * 组内谁代表这个点：状态优先级 > 优先分。
 * 已证伪的红点最该被看到（那是「你排除过什么」），其次是待验证的高分项。
 */
const STATUS_PRIORITY: Record<Assumption['status'], number> = {
  invalidated: 3,
  testing: 2,
  open: 2,
  validated: 1,
  archived: 0,
}

export function groupMatrixPoints(items: Assumption[]): MatrixPoint[] {
  const buckets = new Map<string, Assumption[]>()
  for (const a of items) {
    const key = `${a.impact}:${a.risk}`
    const list = buckets.get(key) ?? []
    list.push(a)
    buckets.set(key, list)
  }
  return [...buckets.values()].map((bucket) => {
    const group = [...bucket].sort(
      (a, b) => STATUS_PRIORITY[b.status] - STATUS_PRIORITY[a.status] || b.priorityScore - a.priorityScore,
    )
    const lead = group[0]!
    return {
      x: lead.impact,
      y: lead.risk,
      // 面积取组内最大缺口：一组里只要有一条「完全没证据」，这个点就该显眼。
      z: Math.max(...group.map((a) => 1 - (a.confidence ?? 0))),
      group,
      assumption: lead,
    }
  })
}

/** 有几个点实际叠了多条——图下方用它说明「为什么点比条数少」。 */
export function overlappingPointCount(points: MatrixPoint[]): number {
  return points.filter((p) => p.group.length > 1).length
}
