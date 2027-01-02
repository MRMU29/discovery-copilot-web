import type { OstNode } from '@/schemas/entities'

export type OstNodeType = OstNode['type']

/**
 * §5.3 chain: outcome ← opportunity ← solution ← experiment. Roots are outcome-only.
 *
 * Pure constant with no db/service imports: the service write path
 * (`src/services/ost.ts`), the import validator and the offline CLI all read
 * this one authority, so the rule cannot drift between them.
 */
export const REQUIRED_PARENT: Record<Exclude<OstNodeType, 'outcome'>, OstNodeType> = {
  opportunity: 'outcome',
  solution: 'opportunity',
  experiment: 'solution',
}
