import { z } from 'zod'
import { buildSourceSummaryPrompt, SUMMARY_EXCERPT_LIMIT } from '@/ai/prompts/builders'
import { resolvePricing } from '@/ai/pricing'
import { runAiWithLedger } from '@/services/ai-gateway'
import type { AIProvider, GenerateJSONResult } from '@/ai/types'
import { nowIso } from '@/lib/clock'
import {
  RESEARCH_SOURCE_MAX,
  type Experiment,
  type ResearchSource,
} from '@/schemas/entities'
import type { PluginPromptTemplate } from '@/schemas/plugin'
import { updateExperiment } from './experiments'

/**
 * 参考资料（v0.2.8）。
 *
 * 这是「本地资料 + AI 摘要」方案：素材由用户粘贴，AI **只在给定文本内**做摘要，
 * 每条要点必须带一段逐字引用。不做联网检索——那需要另一套隐私说明与协议适配，
 * 见工作区的评估稿。
 *
 * 存在 `experiment.sources` 而不是单独建表：素材天然属于「这次验证」，
 * 且随实验一起进出备份，不需要改 formatVersion。
 */

export const researchSummarySchema = z.object({
  summary: z.string().min(1).max(4000),
  points: z
    .array(
      z.object({
        text: z.string().min(1).max(600),
        quote: z.string().max(600).default(''),
      }),
    )
    .max(12),
})

export type ResearchSummary = z.infer<typeof researchSummarySchema>

export interface NewSourceInput {
  title: string
  url?: string
  excerpt?: string
}

/** 新素材：id 与时间在这里生成，调用方只管内容。 */
export function buildSource(input: NewSourceInput): ResearchSource {
  return {
    id: crypto.randomUUID(),
    title: input.title.trim(),
    url: (input.url ?? '').trim(),
    excerpt: (input.excerpt ?? '').trim().slice(0, 20000),
    summary: null,
    keyPoints: [],
    addedAt: nowIso(),
  }
}

/** 超过上限时静默不添加：调用方负责提示，避免写进去一半。 */
export function canAddSource(experiment: Experiment): boolean {
  return experiment.sources.length < RESEARCH_SOURCE_MAX
}

export async function addResearchSource(experiment: Experiment, input: NewSourceInput): Promise<Experiment> {
  const source = buildSource(input)
  return updateExperiment(experiment.id, { sources: [...experiment.sources, source] })
}

export async function removeResearchSource(experiment: Experiment, sourceId: string): Promise<Experiment> {
  return updateExperiment(experiment.id, {
    sources: experiment.sources.filter((s) => s.id !== sourceId),
  })
}

/** 把摘要写回指定素材；其它素材原样保留。 */
export async function applyResearchSummary(
  experiment: Experiment,
  sourceId: string,
  result: ResearchSummary,
): Promise<Experiment> {
  return updateExperiment(experiment.id, {
    sources: experiment.sources.map((source) =>
      source.id === sourceId
        ? { ...source, summary: result.summary, keyPoints: result.points }
        : source,
    ),
  })
}

/**
 * 调 AI 做摘要。原文超长时按上限截断——截断是**明确丢弃**，
 * 摘要只对给定部分负责，UI 会提示实际送入的长度。
 */
export async function summarizeResearchSource(
  provider: AIProvider,
  source: Pick<ResearchSource, 'title' | 'url' | 'excerpt'>,
  options: {
    projectId?: string
    signal?: AbortSignal
    budgetConfirmed?: boolean
    promptTemplate?: PluginPromptTemplate
  } = {},
): Promise<GenerateJSONResult<ResearchSummary>> {
  const bundle = buildSourceSummaryPrompt(
    {
      title: source.title,
      url: source.url,
      excerpt: source.excerpt,
    },
    undefined,
    options.promptTemplate,
  )
  return runAiWithLedger(provider, {
    kind: 'json',
    schema: researchSummarySchema,
    systemPrompt: bundle.instruction,
    promptId: bundle.id,
    promptVersion: bundle.version,
    promptTask: 'summarize-source',
    promptOptions: bundle.options,
    messages: [{ role: 'user', content: bundle.inputBlock }],
    temperature: 0.2,
    maxTokens: 1500,
    pricing: resolvePricing(provider.config.model) ?? undefined,
    projectId: options.projectId,
    signal: options.signal,
    budgetConfirmed: options.budgetConfirmed,
  })
}

export { SUMMARY_EXCERPT_LIMIT }
