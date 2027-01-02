import { DomainError } from '@/lib/errors'
import { CAPS } from '@/lib/limits'
import type { Assumption, OstNode, ResearchSource } from '@/schemas/entities'
import { deleteAssumption } from '@/services/assumptions'
import { createOstNode, deleteOstNode } from '@/services/ost'
import { cloneResearchSource } from '@/services/research'
import {
  createExtractedAssumptions,
  type ExtractedAssumption,
  type ExtractedOpportunity,
} from '@/services/source-extract'
import { childSlot } from '@/pages/project/ost/ost-meta'

/**
 * 素材提炼的「应用」编排（UI 层）：机会节点的落点要用 ost-meta 的 childSlot
 * 算（不重叠、排在父 outcome 下方），而 services 层不能反向依赖 pages，
 * 所以这一小段写在这里，服务层调用只负责落库与规则校验。
 */

export interface ApplyExtractedOpportunitiesResult {
  created: number
  /** 落库后的节点快照（含新建的），供批量连续建节点时继续找空位。 */
  nodes: OstNode[]
}

export interface ApplySourceExtractionInput {
  projectId: string
  source: ResearchSource
  /** 所选父 outcome；没有勾选任何候选机会时可传 null。 */
  parentId: string | null
  /** 当前项目全部 OST 节点（决定新节点落点，也用于父节点校验）。 */
  nodes: OstNode[]
  opportunities: readonly ExtractedOpportunity[]
  assumptions: readonly ExtractedAssumption[]
}

export interface ApplySourceExtractionResult {
  opportunities: number
  assumptions: number
}

/**
 * 校验机会节点的父节点与剩余容量，返回父节点。父节点必须是本项目的 outcome
 * （OST 链规则）；容量上限与 createOstNode 保持一致，只是提前到写库之前，
 * 避免「假设已建、机会建到一半才报错」。
 */
export function resolveOpportunityParent(
  nodes: readonly OstNode[],
  parentId: string | null,
  upcoming: number,
): OstNode {
  const parent = parentId ? nodes.find((node) => node.id === parentId) : undefined
  if (!parent) {
    throw new DomainError('PARENT_RULE', '机会节点必须有父节点：请先选择目标结果（outcome）', {
      key: 'errors.ost.opportunityParentRequired',
    })
  }
  if (parent.type !== 'outcome') {
    throw new DomainError('PARENT_RULE', 'opportunity 的父节点必须是 outcome', {
      key: 'errors.ost.opportunityParentMustBeOutcome',
    })
  }
  if (nodes.length + upcoming > CAPS.ostNodes) {
    throw new DomainError(
      'CAPACITY_LIMIT',
      `单项目 OST 节点数将超过上限（现有 ${nodes.length}，上限 ${CAPS.ostNodes}）`,
      { key: 'errors.ost.capacityExceeded', params: { existing: nodes.length, max: CAPS.ostNodes } },
    )
  }
  return parent
}

/**
 * 按勾选的候选创建 OST 机会节点：每条都挂同一素材的独立克隆（新 id），
 * 落点用 childSlot 依次计算，连续创建不会叠在同一格。
 * `createdIds` 逐条记录已落库的节点 id，供编排层在后续失败时回滚。
 */
async function createExtractedOpportunities(
  projectId: string,
  parentId: string | null,
  nodes: readonly OstNode[],
  picks: readonly ExtractedOpportunity[],
  source: ResearchSource,
  createdIds: string[],
): Promise<ApplyExtractedOpportunitiesResult> {
  if (picks.length === 0) return { created: 0, nodes: [...nodes] }
  const parent = resolveOpportunityParent(nodes, parentId, picks.length)
  const working = [...nodes]
  let created = 0
  for (const pick of picks) {
    const row = await createOstNode(projectId, {
      type: 'opportunity',
      parentId: parent.id,
      title: pick.title,
      position: childSlot(working, parent),
      sources: [cloneResearchSource(source)],
    })
    createdIds.push(row.id)
    working.push(row)
    created += 1
  }
  return { created, nodes: working }
}

export async function applyExtractedOpportunities(
  projectId: string,
  parentId: string | null,
  nodes: readonly OstNode[],
  picks: readonly ExtractedOpportunity[],
  source: ResearchSource,
): Promise<ApplyExtractedOpportunitiesResult> {
  const createdIds: string[] = []
  return createExtractedOpportunities(projectId, parentId, nodes, picks, source, createdIds)
}

/**
 * 失败补偿：把本次已落库的行按相反顺序清掉（机会节点 → 假设），
 * 避免「假设已入库、机会只建了一半」的半写状态在重试时继续叠加（M5）。
 * 删除走既有服务（连带清理 score_events / 引用），不直接写表。
 */
async function rollbackPartialApply(
  createdOpportunityIds: readonly string[],
  createdAssumptions: readonly Assumption[],
): Promise<void> {
  for (const id of [...createdOpportunityIds].reverse()) {
    try {
      await deleteOstNode(id)
    } catch {
      // best-effort：继续清理剩余行，原始错误由调用方上抛
    }
  }
  for (const assumption of createdAssumptions) {
    try {
      await deleteAssumption(assumption.id)
    } catch {
      // best-effort
    }
  }
}

/**
 * 一次应用勾选的假设与机会：先做机会侧校验（失败则不写任何东西），
 * 假设走 createAssumptions 单事务批量，随后逐个创建机会节点；
 * 机会创建中途失败时回滚本次新建的假设与已建机会，不留半写。
 */
export async function applySourceExtraction(
  input: ApplySourceExtractionInput,
): Promise<ApplySourceExtractionResult> {
  if (input.opportunities.length > 0) {
    resolveOpportunityParent(input.nodes, input.parentId, input.opportunities.length)
  }
  const createdAssumptions = await createExtractedAssumptions(
    input.projectId,
    input.assumptions,
    input.source,
  )
  const createdOpportunityIds: string[] = []
  try {
    const opportunities = await createExtractedOpportunities(
      input.projectId,
      input.parentId,
      input.nodes,
      input.opportunities,
      input.source,
      createdOpportunityIds,
    )
    return { opportunities: opportunities.created, assumptions: createdAssumptions.length }
  } catch (error) {
    await rollbackPartialApply(createdOpportunityIds, createdAssumptions)
    throw error
  }
}
