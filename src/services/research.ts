import { z } from 'zod'
import { buildSourceSummaryPrompt, SUMMARY_EXCERPT_LIMIT } from '@/ai/prompts/builders'
import { resolvePricing } from '@/ai/pricing'
import { runAiWithLedger } from '@/services/ai-gateway'
import type { AIProvider, GenerateJSONResult } from '@/ai/types'
import { db } from '@/db/db'
import { assumptionsRepo, experimentsRepo, ostRepo } from '@/db/repositories'
import { nowIso } from '@/lib/clock'
import { DomainError } from '@/lib/errors'
import {
  assumptionSchema,
  experimentSchema,
  ostNodeSchema,
  RESEARCH_SOURCE_MAX,
  type Assumption,
  type Experiment,
  type OstNode,
  type ResearchSource,
} from '@/schemas/entities'
import type { PluginPromptTemplate } from '@/schemas/plugin'
import { updateAssumption } from './assumptions'
import { updateExperiment } from './experiments'
import { moveOstNode } from './ost'
import { readRow } from './row-codec'

/**
 * 参考资料（v0.2.8；v0.3.1 泛化到假设与 OST 机会节点）。
 *
 * 这是「本地资料 + AI 摘要」方案：素材由用户粘贴，AI **只在给定文本内**做摘要，
 * 每条要点必须带一段逐字引用。不做联网检索——那需要另一套隐私说明与协议适配，
 * 见工作区的评估稿。
 *
 * 存在各 owner 自己的 `sources` 字段（实验 / 假设 / OST 节点）而不是单独建表：
 * 素材随 owner 一起进出备份，不需要改 formatVersion。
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

/** 能挂素材的三类实体：实验、假设、OST 节点（UI 只给机会节点开放入口）。 */
export type ResearchOwnerKind = 'experiment' | 'assumption' | 'ostNode'

/** 三类 owner 的最小共同形状：写入按 kind 分发到各自既有的服务层写路径。 */
export interface ResearchOwner {
  kind: ResearchOwnerKind
  id: string
  projectId: string
  sources: ResearchSource[]
}

export type ResearchOwnerRow = Experiment | Assumption | OstNode

export function experimentOwner(row: Pick<Experiment, 'id' | 'projectId' | 'sources'>): ResearchOwner {
  return { kind: 'experiment', id: row.id, projectId: row.projectId, sources: row.sources }
}

export function assumptionOwner(row: Pick<Assumption, 'id' | 'projectId' | 'sources'>): ResearchOwner {
  return { kind: 'assumption', id: row.id, projectId: row.projectId, sources: row.sources }
}

export function ostNodeOwner(row: Pick<OstNode, 'id' | 'projectId' | 'sources'>): ResearchOwner {
  return { kind: 'ostNode', id: row.id, projectId: row.projectId, sources: row.sources }
}

/** 与 researchSourceSchema 的字段上限一致：超长统一截断，不留给 zod 抛错（M9）。 */
const SOURCE_TITLE_MAX = 300
const SOURCE_URL_MAX = 2000
const SOURCE_EXCERPT_MAX = 20000

/**
 * 克隆到新建假设 / 机会上的素材只保留有界原文：克隆是「证据快照」（出处、
 * 摘要、要点与可引用的开篇），完整原文仍留在原 owner 的那一条素材上。
 * 一次提炼最多新建 5 条假设 + 5 条机会，整份 20,000 字原文克隆 10 份就是
 * 200,000 字（中文约 600 KB）——会让 .dcopilot 全量导出更快撞上 20 MB
 * 导入上限，并让 IndexedDB 里的同一份原文被反复存储（H5）。
 */
export const CLONED_SOURCE_EXCERPT_MAX = 2000

/** 按 UTF-16 码元截断，但不把代理对劈成孤立半字符。 */
function truncateUtf16(text: string, max: number): string {
  if (text.length <= max) return text
  const last = text.charCodeAt(max - 1)
  const cut = last >= 0xd800 && last <= 0xdbff ? max - 1 : max
  return text.slice(0, cut)
}

/** 新素材：id 与时间在这里生成，调用方只管内容。 */
export function buildSource(input: NewSourceInput): ResearchSource {
  return {
    id: crypto.randomUUID(),
    title: truncateUtf16(input.title.trim(), SOURCE_TITLE_MAX),
    url: truncateUtf16((input.url ?? '').trim(), SOURCE_URL_MAX),
    excerpt: truncateUtf16((input.excerpt ?? '').trim(), SOURCE_EXCERPT_MAX),
    summary: null,
    keyPoints: [],
    addedAt: nowIso(),
  }
}

/** 超过上限时静默不添加：调用方负责提示，避免写进去一半。 */
export function canAddSource(sources: readonly ResearchSource[]): boolean {
  return sources.length < RESEARCH_SOURCE_MAX
}

/**
 * 把一条素材克隆一份挂到别的实体上（如「从素材提炼出的假设/机会」）：
 * 新 id、新的加入时间，保留标题/出处/摘要/要点；原文按 CLONED_SOURCE_EXCERPT_MAX
 * 截断（有界克隆，见常量注释）；原 owner 的素材不受影响。
 */
export function cloneResearchSource(source: ResearchSource): ResearchSource {
  return {
    ...source,
    id: crypto.randomUUID(),
    excerpt: truncateUtf16(source.excerpt, CLONED_SOURCE_EXCERPT_MAX),
    keyPoints: source.keyPoints.map((point) => ({ ...point })),
    addedAt: nowIso(),
  }
}

/** 素材写回各自 owner 现有的写路径；假设的写入记为用户操作（不产生分数审计事件）。 */
async function writeSources(owner: ResearchOwner, sources: ResearchSource[]): Promise<ResearchOwnerRow> {
  switch (owner.kind) {
    case 'experiment':
      return updateExperiment(owner.id, { sources })
    case 'assumption':
      return updateAssumption(owner.id, { sources }, { changedBy: 'user' })
    case 'ostNode':
      return moveOstNode(owner.id, { sources })
  }
}

/** 读最新的 owner 行（归一化）；不信任调用方手里的 sources 快照。 */
async function readLatestOwner(owner: ResearchOwner): Promise<ResearchOwnerRow> {
  switch (owner.kind) {
    case 'experiment': {
      const raw = await experimentsRepo.get(owner.id)
      if (!raw) {
        throw new DomainError('NOT_FOUND', `实验不存在: ${owner.id}`, {
          key: 'errors.experiment.notFound',
          params: { id: owner.id },
        })
      }
      return readRow(experimentSchema, 'errors.rowCodec.corruptRow.experiment', raw)
    }
    case 'assumption': {
      const raw = await assumptionsRepo.get(owner.id)
      if (!raw) {
        throw new DomainError('NOT_FOUND', `假设不存在: ${owner.id}`, {
          key: 'errors.assumption.notFound',
          params: { id: owner.id },
        })
      }
      return readRow(assumptionSchema, 'errors.rowCodec.corruptRow.assumption', raw)
    }
    case 'ostNode': {
      const raw = await ostRepo.get(owner.id)
      if (!raw) {
        throw new DomainError('NOT_FOUND', `OST 节点不存在: ${owner.id}`, {
          key: 'errors.ost.nodeNotFound',
          params: { id: owner.id },
        })
      }
      return readRow(ostNodeSchema, 'errors.rowCodec.corruptRow.ostNode', raw)
    }
  }
}

/**
 * 素材读-改-写在一个事务里：先重读最新 owner 行再合并（M8）。调用方传入的
 * `owner.sources` 仅供 UI 渲染，写路径不拿它做底——两个标签页或连点两次时，
 * 后写不会拿旧快照覆盖先写。
 *
 * 外层作用域含三条写路径用到的全部表（updateAssumption 还写 score_events，
 * moveOstNode 的关联校验读 assumptions/experiments）；内层 update* 以子事务
 * 加入同一事务。
 */
async function mutateOwnerSources(
  owner: ResearchOwner,
  mutate: (sources: ResearchSource[]) => ResearchSource[],
): Promise<ResearchOwnerRow> {
  return db.transaction(
    'rw',
    [db.assumptions, db.score_events, db.experiments, db.ost_nodes],
    async () => {
      const current = await readLatestOwner(owner)
      return writeSources(owner, mutate(current.sources))
    },
  )
}

export async function addResearchSource(owner: ResearchOwner, input: NewSourceInput): Promise<ResearchOwnerRow> {
  return mutateOwnerSources(owner, (sources) => {
    if (!canAddSource(sources)) {
      throw new DomainError('CAPACITY_LIMIT', `参考资料最多 ${RESEARCH_SOURCE_MAX} 条`, {
        key: 'errors.research.sourceLimit',
        params: { max: RESEARCH_SOURCE_MAX },
      })
    }
    return [...sources, buildSource(input)]
  })
}

export async function removeResearchSource(owner: ResearchOwner, sourceId: string): Promise<ResearchOwnerRow> {
  return mutateOwnerSources(owner, (sources) => sources.filter((s) => s.id !== sourceId))
}

/** 把摘要写回指定素材；其它素材原样保留。 */
export async function applyResearchSummary(
  owner: ResearchOwner,
  sourceId: string,
  result: ResearchSummary,
): Promise<ResearchOwnerRow> {
  return mutateOwnerSources(owner, (sources) =>
    sources.map((source) =>
      source.id === sourceId
        ? { ...source, summary: result.summary, keyPoints: result.points }
        : source,
    ),
  )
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
