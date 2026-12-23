import type { z } from 'zod'
import { AIError } from '@/ai/errors'
import { runAi, type RunAiOptions } from '@/ai/run'
import { estimateCostUsd } from '@/ai/tokens'
import type { AIProvider, BudgetGuard, GenerateJSONResult, GenerateTextResult } from '@/ai/types'
import { translate } from '@/lib/i18n'
import { getMonthUsage, recordAiRequest } from './ai-usage'
import { getSettings } from './settings'

/** UI-facing error class (same runtime identity as `ai/errors` for `instanceof`). */
export { AIError } from '@/ai/errors'
/** UI-facing Relay parser (thin alias of `ai/relay/parse`). */
export { parseRelayResult as parseRelayResponse } from '@/ai/relay/parse'
/** UI-facing prompt option constants/types. */
export { PROMPT_DETAILS, PROMPT_TONES, DEFAULT_PROMPT_OPTIONS, type PromptOptions } from '@/ai/prompts/options'

/** Token + USD pre-request estimate shown in the AI dialogs. */
export interface AiRunEstimate {
  inputTokens: number
  usd: number | null
}

/**
 * Budget circuit breaker (§6.4): per-request and monthly USD budgets from
 * settings. On breach the request is REFUSED with a readable message and a
 * `budgetConfirmed` escape hatch — never a silent failure, never a silent
 * pass-through.
 */
export async function assertWithinBudget(
  estimatedUsd: number,
  opts: { confirmed?: boolean } = {},
): Promise<void> {
  if (opts.confirmed) return
  const settings = await getSettings()
  if (settings.perRequestBudgetUsd != null && estimatedUsd > settings.perRequestBudgetUsd) {
    throw new AIError(
      'BUDGET',
      translate('ai.budget.perRequest', { estimated: `$${estimatedUsd}`, limit: `$${settings.perRequestBudgetUsd}` }),
    )
  }
  const month = await getMonthUsage()
  if (settings.monthlyBudgetUsd != null && month.totalUsd + estimatedUsd > settings.monthlyBudgetUsd) {
    throw new AIError(
      'BUDGET',
      translate('ai.budget.monthly', {
        total: `$${month.totalUsd}`,
        estimated: `$${estimatedUsd}`,
        limit: `$${settings.monthlyBudgetUsd}`,
      }),
    )
  }
}

/**
 * The service-layer AI entry: injects the budget guard (settings + monthly
 * ledger) and the usage ledger into the IO-free `ai/run` orchestrator.
 */
export async function runAiWithLedger<T>(
  provider: AIProvider,
  options: RunAiOptions & { kind: 'json'; schema: z.ZodType<T> },
): Promise<GenerateJSONResult<T>>
export async function runAiWithLedger(
  provider: AIProvider,
  options: RunAiOptions & { kind: 'text' },
): Promise<GenerateTextResult>
export async function runAiWithLedger(
  provider: AIProvider,
  options: RunAiOptions,
): Promise<GenerateTextResult | GenerateJSONResult<unknown>> {
  const budget: BudgetGuard = {
    estimateCostUsd: async (estimateInputTokens, maxOutputTokens) =>
      options.pricing ? estimateCostUsd(estimateInputTokens, maxOutputTokens, options.pricing) : 0,
    assertWithinBudget: (estimatedUsd) =>
      assertWithinBudget(estimatedUsd, { confirmed: options.budgetConfirmed }),
  }
  return runAi(provider, options as RunAiOptions & { kind: 'text' }, {
    budget,
    onUsage: recordAiRequest,
  })
}
