import type { z } from 'zod'
import { classifyAIError } from './errors'
import { nowIso } from '@/lib/clock'
import type { AiRequest } from '@/schemas/entities'
import { computeCost, estimateMessagesTokens } from './tokens'
import type {
  AIProvider,
  BudgetGuard,
  GenerateJSONResult,
  GenerateOptions,
  GenerateTextResult,
  TokenPricing,
} from './types'

export interface RunAiOptions extends GenerateOptions {
  kind: 'text' | 'json'
  /** Required when kind = 'json'. */
  schema?: z.ZodType<unknown>
  /** Usage-ledger overrides for feature prompts; defaults: chat / chat-json v1.0.0. */
  promptId?: string
  promptVersion?: string
  /** Tone/detail/language actually used; recorded so a request is reproducible. */
  promptOptions?: {
    tone: 'neutral' | 'direct' | 'warm'
    detail: 'brief' | 'standard' | 'deep'
    language: string
  }
  projectId?: string
  /** §6.4 熔断确认后的绕过标记（单次有效）。 */
  budgetConfirmed?: boolean
  pricing?: TokenPricing
}

/**
 * Injected ports (services/ai-gateway wires the real budget guard + usage
 * ledger). The ai layer itself owns no storage or settings access.
 */
export interface RunAiDeps {
  budget?: BudgetGuard
  /** Ledger write port; errors thrown here must never mask the call result/error. */
  onUsage?: (row: Omit<AiRequest, 'id'>) => Promise<void>
}

/**
 * Orchestrates one AI call: budget pre-check → provider call → usage row
 * (§6.4). Usage logging never masks the original error; every attempt — ok
 * or failed — lands in ai_requests with its prompt version and cost estimate.
 */
export async function runAi<T>(
  provider: AIProvider,
  options: RunAiOptions & { kind: 'json'; schema: z.ZodType<T> },
  deps: RunAiDeps,
): Promise<GenerateJSONResult<T>>
export async function runAi(
  provider: AIProvider,
  options: RunAiOptions & { kind: 'text' },
  deps: RunAiDeps,
): Promise<GenerateTextResult>
export async function runAi(
  provider: AIProvider,
  options: RunAiOptions,
  deps: RunAiDeps,
): Promise<GenerateTextResult | GenerateJSONResult<unknown>> {
  const started = Date.now()
  if (options.pricing && !options.budgetConfirmed && deps.budget) {
    const estimated = await deps.budget.estimateCostUsd(
      estimateMessagesTokens(options.messages),
      options.maxTokens ?? 1024,
    )
    await deps.budget.assertWithinBudget(estimated)
  }

  try {
    const result =
      options.kind === 'json'
        ? await provider.generateJSON(options, options.schema!)
        : await provider.generateText(options)
    const cost = options.pricing ? computeCost(result.usage, options.pricing) : null
    try {
      await deps.onUsage?.({
        providerId: provider.config.id,
        projectId: options.projectId ?? null,
        model: provider.config.model,
        kind: options.kind,
        promptId: options.promptId ?? (options.kind === 'json' ? 'chat-json' : 'chat'),
        promptVersion: options.promptVersion ?? '1.0.0',
        promptOptions: options.promptOptions,
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
        estimatedUsd: cost?.totalUsd ?? null,
        status: 'ok',
        errorCode: null,
        durationMs: Date.now() - started,
        createdAt: nowIso(),
      })
    } catch {
      // usage logging must never mask the successful result
    }
    return result
  } catch (err) {
    const aiError = classifyAIError(err)
    try {
      await deps.onUsage?.({
        providerId: provider.config.id,
        projectId: options.projectId ?? null,
        model: provider.config.model,
        kind: options.kind,
        promptId: options.promptId ?? (options.kind === 'json' ? 'chat-json' : 'chat'),
        promptVersion: options.promptVersion ?? '1.0.0',
        promptOptions: options.promptOptions,
        // Failed calls may still have consumed tokens (JSON repair attempts);
        // record them so the monthly cost view is not silently optimistic.
        inputTokens: aiError.usage?.inputTokens ?? 0,
        outputTokens: aiError.usage?.outputTokens ?? 0,
        estimatedUsd:
          options.pricing && aiError.usage ? computeCost(aiError.usage, options.pricing).totalUsd : null,
        status: 'error',
        errorCode: aiError.code,
        durationMs: Date.now() - started,
        createdAt: nowIso(),
      })
    } catch {
      // usage logging must never mask the original error
    }
    throw aiError
  }
}
