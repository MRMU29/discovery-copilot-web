import type { OstNode } from '@/schemas/entities'
/**
 * 机会层量化（v0.2.7）。
 *
 * 用的是机会解决方案树里那条常见口径：机会分 = 重要度 + max(重要度 − 满足度, 0)。
 * 含义是「这件事有多重要」加「现在有多没被满足」——两个 1–5 的输入落到 1–10。
 * 只有 opportunity 节点参与；任一维度没填就算未评分（null），不猜默认值。
 */
export function opportunityScore(node: Pick<OstNode, 'type' | 'importance' | 'satisfaction'>): number | null {
  if (node.type !== 'opportunity') return null
  const { importance, satisfaction } = node
  if (importance == null || satisfaction == null) return null
  return importance + Math.max(importance - satisfaction, 0)
}
