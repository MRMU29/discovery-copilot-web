import type { z } from 'zod'
import { AIError } from '@/ai/errors'
import { hostOutputContract } from '@/ai/prompts/output-contract'
import { PROMPT_DETAILS, PROMPT_TONES } from '@/ai/prompts/options'
import { runAi, type RunAiOptions } from '@/ai/run'
import { estimateCostUsd } from '@/ai/tokens'
import type { AIProvider, BudgetGuard, GenerateJSONResult, GenerateTextResult } from '@/ai/types'
import { translate } from '@/lib/i18n'
import type { PromptTask } from '@/schemas/plugin'
import { getMonthUsage, recordAiRequest } from './ai-usage'
import { getSettings } from './settings'
import { runPluginHook } from './plugins'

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

export type PluginRunAiOptions = RunAiOptions & {
  /** 插件事件 `ai:before-run` 需要知道当前任务；内置路径可不传。 */
  promptTask?: PromptTask
}

/**
 * Tier A `ai:before-run` waterfall：在预算估算/调用之前执行，只允许改写 instruction
 * 与合法 tone/detail 枚举；插件模板路径的宿主输出契约在事件之后强制校验并补回，
 * 监听器无法移除或改写；inputBlock 不在事件载荷内，天然不可改。
 * 无监听者时零开销（runPluginHook 直接返回）。
 */
async function applyBeforeRunHook(options: PluginRunAiOptions): Promise<PluginRunAiOptions> {
  if (!options.promptTask) return options
  const originalOptions = options.promptOptions
  const payload = await runPluginHook('ai:before-run', {
    task: options.promptTask,
    instruction: options.systemPrompt ?? '',
    ...(originalOptions ? { options: { tone: originalOptions.tone, detail: originalOptions.detail } } : {}),
  })
  let instruction = payload.instruction
  const pluginPath = (options.promptId ?? '').startsWith('plugin:')
  if (pluginPath) {
    const contract = hostOutputContract(options.promptTask)
    if (!instruction.endsWith(contract)) instruction = `${instruction}\n\n${contract}`
  }
  let promptOptions = originalOptions
  if (originalOptions && payload.options) {
    const tone = (PROMPT_TONES as readonly string[]).includes(payload.options.tone ?? '')
      ? (payload.options.tone as (typeof PROMPT_TONES)[number])
      : originalOptions.tone
    const detail = (PROMPT_DETAILS as readonly string[]).includes(payload.options.detail ?? '')
      ? (payload.options.detail as (typeof PROMPT_DETAILS)[number])
      : originalOptions.detail
    promptOptions = { ...originalOptions, tone, detail }
  }
  return {
    ...options,
    systemPrompt: instruction,
    ...(promptOptions ? { promptOptions } : {}),
  }
}

/**
 * The service-layer AI entry: injects the budget guard (settings + monthly
 * ledger) and the usage ledger into the IO-free `ai/run` orchestrator.
 */
export async function runAiWithLedger<T>(
  provider: AIProvider,
  options: PluginRunAiOptions & { kind: 'json'; schema: z.ZodType<T> },
): Promise<GenerateJSONResult<T>>
export async function runAiWithLedger(
  provider: AIProvider,
  options: PluginRunAiOptions & { kind: 'text' },
): Promise<GenerateTextResult>
export async function runAiWithLedger(
  provider: AIProvider,
  rawOptions: PluginRunAiOptions,
): Promise<GenerateTextResult | GenerateJSONResult<unknown>> {
  const options = (await applyBeforeRunHook(rawOptions)) as PluginRunAiOptions
  const { promptTask: _task, ...runOptions } = options
  void _task
  const budget: BudgetGuard = {
    estimateCostUsd: async (estimateInputTokens, maxOutputTokens) =>
      runOptions.pricing ? estimateCostUsd(estimateInputTokens, maxOutputTokens, runOptions.pricing) : 0,
    assertWithinBudget: (estimatedUsd) =>
      assertWithinBudget(estimatedUsd, { confirmed: runOptions.budgetConfirmed }),
  }
  return runAi(provider, runOptions as RunAiOptions & { kind: 'text' }, {
    budget,
    onUsage: recordAiRequest,
  })
}
