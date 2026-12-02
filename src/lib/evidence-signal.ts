import type { EVIDENCE_STRENGTHS, Experiment } from '@/schemas/entities'

export type EvidenceStrength = (typeof EVIDENCE_STRENGTHS)[number]

/**
 * 证据与置信度的错配信号（v0.2.8）。
 *
 * 刻意不改 `priorityScore`：把「标了强证据」直接换算成更高的置信度，
 * 等于把判断权从人手里拿走，而且会制造假精确。这里只回答一个问题——
 * 「这条假设你很有信心，但拿得出中等以上的证据吗？」
 *
 * 聚合口径：一个假设可能挂着多条实验，取**最强**的那条。
 * 取最新会让「早期强证据」被后来一条弱证据冲掉，取平均则两者都不成立。
 */
const RANK: Record<EvidenceStrength, number> = { weak: 1, medium: 2, strong: 3 }

/** 只有给了结论的实验才算数：没结论的实验不构成证据。 */
export function strongestEvidenceByAssumption(experiments: Experiment[]): Map<string, EvidenceStrength | null> {
  const result = new Map<string, EvidenceStrength | null>()
  for (const experiment of experiments) {
    if (!experiment.assumptionId || experiment.outcome === null) continue
    const current = result.get(experiment.assumptionId)
    const next = experiment.evidenceStrength
    if (current === undefined) {
      result.set(experiment.assumptionId, next)
      continue
    }
    // null（未标注）永远弱于任何标注档；两档都有时取更强的。
    if (next !== null && (current === null || RANK[next] > RANK[current])) {
      result.set(experiment.assumptionId, next)
    }
  }
  return result
}

/** 置信度阈值：低于 70% 的人本来就不确定，不需要再提醒。 */
export const MISMATCH_CONFIDENCE = 0.7

/**
 * @param strength null = 有实验但没标强度；undefined = 没有带结论的实验。
 */
export function isConfidenceEvidenceMismatch(
  confidence: number | null,
  strength: EvidenceStrength | null | undefined,
): boolean {
  if (confidence === null || confidence < MISMATCH_CONFIDENCE) return false
  return strength === undefined || strength === null || strength === 'weak'
}
