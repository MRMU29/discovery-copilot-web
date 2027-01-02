import { z } from 'zod'
import { buildExtractSourcePrompt, type ExtractSourcePromptInput } from '@/ai/prompts/builders'
import type { PromptOptions } from '@/ai/prompts/options'
import { resolvePricing } from '@/ai/pricing'
import { estimateCostUsd, estimateMessagesTokens } from '@/ai/tokens'
import { runAiWithLedger, type AiRunEstimate } from '@/services/ai-gateway'
import { DomainError } from '@/lib/errors'
import { translate } from '@/lib/i18n'
import type { AIProvider, GenerateJSONResult } from '@/ai/types'
import { ASSUMPTION_TYPES, type Assumption, type OstNode, type ResearchSource } from '@/schemas/entities'
import type { PluginPromptTemplate } from '@/schemas/plugin'
import { createAssumptions, listAssumptionsByProject } from './assumptions'
import { listOstNodesByProject } from './ost'
import { getProject } from './projects'
import { cloneResearchSource } from './research'

/**
 * 素材提炼（T1b）：给一条参考资料（ResearchSource.excerpt）与项目上下文，让模型
 * 提炼候选 OST 机会与候选假设。
 *
 * 同一套「AI 仅建议」纪律：模型只输出候选文本 + 风险类别 + impact/risk，
 * **不输出 confidence、证据类型或证据强度**（证据归用户判断）；一切入库前
 * 都要经过审核对话框，由用户勾选确认。
 */

export const EXTRACT_RESULT_MAX = 5

const extractedOpportunitySchema = z.object({
  title: z.string().trim().min(1).max(200),
})

const extractedAssumptionSchema = z.object({
  statement: z.string().trim().min(5).max(500),
  type: z.enum(ASSUMPTION_TYPES),
  impact: z.number().int().min(1).max(5),
  risk: z.number().int().min(1).max(5),
})

/**
 * 两份清单各自最多 5 条；缺字段按空数组兜底（线索不足时模型可能只给一类）。
 * 不接收（也不保留）confidence / 证据类字段——zod 默认剥掉未知键，提示词层面
 * 也明令禁止输出，两道闸都关着。
 */
export const extractSourceResultSchema = z.object({
  opportunities: z.array(extractedOpportunitySchema).max(EXTRACT_RESULT_MAX).default([]),
  assumptions: z.array(extractedAssumptionSchema).max(EXTRACT_RESULT_MAX).default([]),
})

export type ExtractedOpportunity = z.infer<typeof extractedOpportunitySchema>
export type ExtractedAssumption = z.infer<typeof extractedAssumptionSchema>
export type ExtractSourceResult = z.infer<typeof extractSourceResultSchema>

export interface ExtractSourceOptions {
  projectId?: string
  projectName?: string
  projectDescription?: string
  source: Pick<ResearchSource, 'title' | 'url' | 'excerpt'>
  /** 去重参考：项目现有机会标题（截断在 builder 里做）。 */
  existingOpportunityTitles?: readonly string[]
  /** 去重参考：项目现有假设陈述。 */
  existingAssumptionStatements?: readonly string[]
  /** 语气/详略由调用方选择。 */
  promptOptions?: PromptOptions
  /** 生效的插件模板（纯数据对象）；缺省走内置模板。 */
  promptTemplate?: PluginPromptTemplate
  signal?: AbortSignal
  /** §6.4 熔断确认后的单次绕过（UI「本次继续」）。 */
  budgetConfirmed?: boolean
}

/** UI-facing: prompt bundle for the Relay panel (same bundle as the BYOK call). */
export { buildExtractSourcePrompt }

export function extractPromptInput(options: {
  projectName?: string
  projectDescription?: string
  source: Pick<ResearchSource, 'title' | 'url' | 'excerpt'>
  existingOpportunityTitles?: readonly string[]
  existingAssumptionStatements?: readonly string[]
}): ExtractSourcePromptInput {
  return {
    projectName: options.projectName,
    projectDescription: options.projectDescription,
    source: {
      title: options.source.title,
      url: options.source.url,
      excerpt: options.source.excerpt,
    },
    existingOpportunityTitles: options.existingOpportunityTitles,
    existingAssumptionStatements: options.existingAssumptionStatements,
  }
}

/** Pre-request estimate for the extract dialog: instruction + assembled input, maxTokens 2048. */
export function estimateExtractSourceRun(
  input: ExtractSourcePromptInput,
  promptOptions: PromptOptions,
  model: string,
  promptTemplate?: PluginPromptTemplate,
): AiRunEstimate {
  const pricing = resolvePricing(model)
  const bundle = buildExtractSourcePrompt(input, promptOptions, promptTemplate)
  const inputTokens = estimateMessagesTokens([
    { content: bundle.instruction },
    { content: bundle.inputBlock },
  ])
  return { inputTokens, usd: pricing ? estimateCostUsd(inputTokens, 2048, pricing) : null }
}

export async function extractSourceCandidates(
  provider: AIProvider,
  options: ExtractSourceOptions,
): Promise<GenerateJSONResult<ExtractSourceResult>> {
  if (!options.source.excerpt.trim()) {
    throw new DomainError('INVALID_INPUT', translate('research.extractNoExcerpt'), {
      key: 'research.extractNoExcerpt',
    })
  }
  const bundle = buildExtractSourcePrompt(extractPromptInput(options), options.promptOptions, options.promptTemplate)
  const result = await runAiWithLedger(provider, {
    kind: 'json',
    schema: extractSourceResultSchema,
    systemPrompt: bundle.instruction,
    promptId: bundle.id,
    promptVersion: bundle.version,
    promptTask: 'extract-source',
    promptOptions: bundle.options,
    messages: [{ role: 'user', content: bundle.inputBlock }],
    // 提炼要求「只依据原文」：温度压低减少脑补，但仍允许把口语素材归纳成一句话。
    temperature: 0.3,
    maxTokens: 2048,
    pricing: resolvePricing(provider.config.model) ?? undefined,
    projectId: options.projectId,
    signal: options.signal,
    budgetConfirmed: options.budgetConfirmed,
  })
  return { data: result.data, usage: result.usage, attempts: result.attempts }
}

/** 对话框需要一次拉齐的项目上下文：去重参考 + 机会的父节点候选。 */
export interface ExtractProjectContext {
  projectName?: string
  projectDescription?: string
  nodes: OstNode[]
  assumptions: Assumption[]
}

export async function loadExtractContext(projectId: string): Promise<ExtractProjectContext> {
  const [project, assumptions, nodes] = await Promise.all([
    getProject(projectId),
    listAssumptionsByProject(projectId),
    listOstNodesByProject(projectId),
  ])
  return {
    projectName: project.name,
    projectDescription: project.description,
    nodes,
    assumptions,
  }
}

/**
 * 按用户勾选的候选创建假设：每条都带一份素材克隆（新 id、保留原文与摘要），
 * 审计记 changedBy 'ai-suggestion'；容量上限由 createAssumptions 抛 DomainError。
 * 返回新建行，供编排层在后续步骤失败时按 id 回滚。
 */
export async function createExtractedAssumptions(
  projectId: string,
  picks: readonly ExtractedAssumption[],
  source: ResearchSource,
): Promise<Assumption[]> {
  if (picks.length === 0) return []
  return createAssumptions(
    projectId,
    picks.map((pick) => ({
      statement: pick.statement,
      type: pick.type,
      impact: pick.impact,
      risk: pick.risk,
      confidence: null,
      sources: [cloneResearchSource(source)],
    })),
    { changedBy: 'ai-suggestion' },
  )
}

/** 同上，只返回创建条数（对话框展示用）。 */
export async function applyExtractedAssumptions(
  projectId: string,
  picks: readonly ExtractedAssumption[],
  source: ResearchSource,
): Promise<number> {
  return (await createExtractedAssumptions(projectId, picks, source)).length
}
