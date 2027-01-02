import { z } from 'zod'
import { buildIdentifyPrompt, type IdentifyPromptInput } from '@/ai/prompts/builders'
import type { PromptOptions } from '@/ai/prompts/options'
import { resolvePricing } from '@/ai/pricing'
import { estimateCostUsd, estimateMessagesTokens } from '@/ai/tokens'
import { runAiWithLedger, type AiRunEstimate } from '@/services/ai-gateway'
import type { AIProvider, GenerateJSONResult } from '@/ai/types'
import { db } from '@/db/db'
import { DomainError } from '@/lib/errors'
import { assumptionsRepo } from '@/db/repositories'
import { CAPS } from '@/lib/limits'
import { ASSUMPTION_TYPES } from '@/schemas/entities'
import type { PluginPromptTemplate } from '@/schemas/plugin'
import { createAssumption } from './assumptions'

/**
 * AI-side of §5.2「AI 仅可提出建议」: the model proposes statements plus
 * impact/risk suggestions, never confidence — evidence is the user's call.
 * Everything lands in the review dialog before any row is written.
 */

const identifiedAssumptionSchema = z.object({
  statement: z.string().min(5).max(500),
  type: z.enum(ASSUMPTION_TYPES),
  rationale: z.string().min(1).max(300),
  suggestedImpact: z.number().int().min(1).max(5),
  suggestedRisk: z.number().int().min(1).max(5),
})

/** Wider floor than the prompt asks for — the model decides count, we bound it. */
export const identifyResultSchema = z.object({
  assumptions: z.array(identifiedAssumptionSchema).min(3).max(12),
})

export type IdentifiedAssumption = z.infer<typeof identifiedAssumptionSchema>

export interface IdentifyOptions {
  projectId?: string
  projectName?: string
  /** User-provided background: product idea, audience, constraints (max ~8k chars). */
  context: string
  /** 语气/详略由调用方选择；缺省与 1.1.0 行为一致。 */
  promptOptions?: PromptOptions
  /** 生效的插件模板（纯数据对象）；缺省走内置模板。 */
  promptTemplate?: PluginPromptTemplate
  signal?: AbortSignal
  /** §6.4 熔断确认后的单次绕过（UI「本次继续」）。 */
  budgetConfirmed?: boolean
}

/** UI-facing: prompt bundle for the Relay panel (same bundle as the BYOK call). */
export { buildIdentifyPrompt }

/** Pre-request estimate for the identify dialog: instruction + raw context, maxTokens 2048. */
export function estimateIdentifyRun(
  input: IdentifyPromptInput,
  promptOptions: PromptOptions,
  model: string,
  promptTemplate?: PluginPromptTemplate,
): AiRunEstimate {
  const pricing = resolvePricing(model)
  const inputTokens = estimateMessagesTokens([
    { content: buildIdentifyPrompt(input, promptOptions, promptTemplate).instruction },
    { content: input.context },
  ])
  return { inputTokens, usd: pricing ? estimateCostUsd(inputTokens, 2048, pricing) : null }
}

export async function identifyAssumptions(
  provider: AIProvider,
  options: IdentifyOptions,
): Promise<GenerateJSONResult<IdentifiedAssumption[]>> {
  const context = options.context.trim()
  if (context.length < 10) {
    throw new DomainError('INVALID_INPUT', '请先填写至少 10 个字的项目背景或想法描述。', {
      key: 'errors.assumptionAi.contextTooShort',
    })
  }

  // Prompt Relay「模板三共享」：BYOK system=instruction、user=inputBlock，
  // Relay 路径由 UI 用同一 bundle 的 relayText 走复制-粘贴。
  const bundle = buildIdentifyPrompt(
    { projectName: options.projectName, context },
    options.promptOptions,
    options.promptTemplate,
  )

  const result = await runAiWithLedger(provider, {
    kind: 'json',
    schema: identifyResultSchema,
    systemPrompt: bundle.instruction,
    promptId: bundle.id,
    promptVersion: bundle.version,
    promptTask: 'identify-assumptions',
    promptOptions: bundle.options,
    messages: [{ role: 'user', content: bundle.inputBlock }],
    temperature: 0.7,
    maxTokens: 2048,
    pricing: resolvePricing(provider.config.model) ?? undefined,
    projectId: options.projectId,
    signal: options.signal,
    budgetConfirmed: options.budgetConfirmed,
  })
  // Flatten the envelope — callers only care about the list.
  return { data: result.data.assumptions, usage: result.usage, attempts: result.attempts }
}

export interface ApplyResult {
  created: number
  skipped: number
}

/**
 * Persists user-reviewed suggestions as assumptions (changedBy 'ai-suggestion'
 * so the audit trail shows where the initial scores came from). Silently caps
 * at the project's remaining capacity instead of half-failing mid-batch.
 */
export async function applyIdentifiedAssumptions(
  projectId: string,
  picks: IdentifiedAssumption[],
): Promise<ApplyResult> {
  const capacity = CAPS.assumptions - (await assumptionsRepo.countByProject(projectId))
  const applicable = picks.slice(0, Math.max(0, capacity))
  // All-or-nothing: a failure halfway used to leave a partial batch behind with no
  // way to tell the user which rows landed. Nested transactions reuse this zone.
  return db.transaction('rw', [db.projects, db.assumptions, db.score_events], async () => {
    let created = 0
    for (const pick of applicable) {
      await createAssumption(
        projectId,
        {
          statement: pick.statement,
          type: pick.type,
          impact: pick.suggestedImpact,
          risk: pick.suggestedRisk,
          confidence: null,
        },
        { changedBy: 'ai-suggestion' },
      )
      created += 1
    }
    return { created, skipped: picks.length - created }
  })
}
