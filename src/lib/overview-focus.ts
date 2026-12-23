import type { Assumption, Decision } from '@/schemas/entities'

function clampLimit(limit: number): number {
  if (!Number.isFinite(limit)) return 0
  return Math.max(0, Math.trunc(limit))
}

/**
 * Open/testing assumptions ordered by priorityScore descending (stable on ties
 * by original index). Returns a new array; never mutates the input.
 */
export function selectPriorityAssumptions(assumptions: Assumption[], limit = 5): Assumption[] {
  return assumptions
    .filter((assumption) => assumption.status === 'open' || assumption.status === 'testing')
    .map((assumption, index) => ({ assumption, index }))
    .sort((a, b) => b.assumption.priorityScore - a.assumption.priorityScore || a.index - b.index)
    .map((entry) => entry.assumption)
    .slice(0, clampLimit(limit))
}

/**
 * Active decisions ordered newest first (stable on equal decidedAt by original
 * index). Returns a new array; never mutates the input.
 */
export function selectRecentDecisions(decisions: Decision[], limit = 3): Decision[] {
  return decisions
    .filter((decision) => decision.status === 'active')
    .map((decision, index) => ({ decision, index, time: Date.parse(decision.decidedAt) }))
    .sort((a, b) => {
      const diff = (Number.isNaN(b.time) ? 0 : b.time) - (Number.isNaN(a.time) ? 0 : a.time)
      return diff || a.index - b.index
    })
    .map((entry) => entry.decision)
    .slice(0, clampLimit(limit))
}
