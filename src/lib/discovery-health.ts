import type { Assumption, Decision, Experiment, OstNode } from '@/schemas/entities'

/**
 * 发现健康度（v0.2.8）：四个「信号」，不是评分。
 *
 * Torres 的说法是「一棵 stale 的树比没有树更糟，因为它制造虚假的信心」。
 * 所以这里只报可核对的比例——分子分母都摆出来，不加权、不合成一个总分：
 * 一个 0–100 的分数会让人以为精确，而它其实是拍出来的。
 */
export interface DiscoveryHealth {
  /** 至少有一条带结论的实验撑着的假设。 */
  assumptionsWithEvidence: number
  /** 未归档的假设（归档的已经不在视野里，不该拉低比例）。 */
  assumptionsTotal: number
  /** successCriteria 里写了数字的实验；没数字就不算阈值。 */
  experimentsWithThreshold: number
  experimentsTotal: number
  /** 至少有两个方案在竞争的机会。 */
  contestedOpportunities: number
  opportunitiesTotal: number
  /** 至少有一条带结论实验做依据的决策（四项都朝「越大越好」的方向，便于横向读）。 */
  decisionsWithEvidence: number
  decisionsTotal: number
}

/**
 * 阈值必须含十进制数字；「明显提升」这类形容不算。
 * `\p{Nd}` 覆盖所有 Unicode 十进制数字（含全角 ０-９、阿拉伯-印度数字等）；
 * 中文数字（「三成」「三人」）不是 Nd，不算阈值。
 */
export function hasNumericThreshold(criteria: string | null): boolean {
  return criteria !== null && /\p{Nd}/u.test(criteria)
}

export function discoveryHealth(input: {
  assumptions: Assumption[]
  experiments: Experiment[]
  nodes: OstNode[]
  decisions: Decision[]
}): DiscoveryHealth {
  const { assumptions, experiments, nodes, decisions } = input

  const concluded = experiments.filter((e) => e.outcome !== null)
  const evidencedAssumptionIds = new Set(
    concluded.map((e) => e.assumptionId).filter((id): id is string => Boolean(id)),
  )
  const liveAssumptions = assumptions.filter((a) => a.status !== 'archived')

  const opportunities = nodes.filter((n) => n.type === 'opportunity')
  const solutionsByParent = new Map<string, number>()
  for (const node of nodes) {
    if (node.type !== 'solution' || !node.parentId) continue
    solutionsByParent.set(node.parentId, (solutionsByParent.get(node.parentId) ?? 0) + 1)
  }

  // 决策的「依据」= 它关联的实验里至少有一条给了结论。关联 id 可能已失效，所以取交集。
  const concludedIds = new Set(concluded.map((e) => e.id))
  const decisionsWithEvidence = decisions.filter((d) =>
    d.linkedExperimentIds.some((id) => concludedIds.has(id)),
  ).length

  return {
    assumptionsWithEvidence: liveAssumptions.filter((a) => evidencedAssumptionIds.has(a.id)).length,
    assumptionsTotal: liveAssumptions.length,
    experimentsWithThreshold: experiments.filter((e) => hasNumericThreshold(e.successCriteria)).length,
    experimentsTotal: experiments.length,
    contestedOpportunities: opportunities.filter((o) => (solutionsByParent.get(o.id) ?? 0) >= 2).length,
    opportunitiesTotal: opportunities.length,
    decisionsWithEvidence,
    decisionsTotal: decisions.length,
  }
}
