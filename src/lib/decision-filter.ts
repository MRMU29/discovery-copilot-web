import type { ASSUMPTION_TYPES, Assumption, Decision } from '@/schemas/entities'

type AssumptionType = (typeof ASSUMPTION_TYPES)[number]

/**
 * 决策日志的筛选（v0.2.7）。
 *
 * 纯函数：页面只管把 URL 上的三个参数喂进来，判定规则在这里单测钉住。
 * 三维都可选，空字符串 / 0 表示「这一维不筛」。
 *
 * 一个细节：决策本身没有风险类别，类别取自它关联的假设——
 * 任一关联假设属于该类别就算命中（一条决策可能同时覆盖多个风险面）。
 */
export interface DecisionFilter {
  status: '' | 'active' | 'superseded'
  type: '' | AssumptionType
  /** 0 = 不限时间；30 / 90 = 只看最近这么多天内做出的决策。 */
  windowDays: number
}

export const EMPTY_DECISION_FILTER: DecisionFilter = { status: '', type: '', windowDays: 0 }

export function hasActiveFilter(filter: DecisionFilter): boolean {
  return filter.status !== '' || filter.type !== '' || filter.windowDays > 0
}

export function filterDecisions(
  decisions: Decision[],
  assumptions: Assumption[],
  filter: DecisionFilter,
  now: number,
): Decision[] {
  const typeById = new Map(assumptions.map((row) => [row.id, row.type] as const))

  return decisions.filter((decision) => {
    if (filter.status && decision.status !== filter.status) return false

    if (filter.type) {
      const hit = decision.linkedAssumptionIds.some((id) => typeById.get(id) === filter.type)
      if (!hit) return false
    }

    if (filter.windowDays > 0) {
      const cutoff = now - filter.windowDays * 24 * 60 * 60 * 1000
      // 解析失败的日期按「不符合时间窗」处理：宁可少显示，也不把脏数据混进筛选结果。
      const at = Date.parse(decision.decidedAt)
      if (!Number.isFinite(at) || at < cutoff) return false
    }

    return true
  })
}

/** URL 上的字符串 → 过滤器。非法值一律退回「不筛这一维」。 */
export function parseDecisionFilter(params: URLSearchParams): DecisionFilter {
  const status = params.get('dstatus')
  const type = params.get('dtype')
  const windowDays = Number(params.get('dwindow'))
  return {
    status: status === 'active' || status === 'superseded' ? status : '',
    type: (type ?? '') as DecisionFilter['type'],
    windowDays: Number.isFinite(windowDays) && windowDays > 0 ? windowDays : 0,
  }
}
