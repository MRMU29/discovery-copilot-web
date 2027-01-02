import { isConfidenceEvidenceMismatch, strongestEvidenceByAssumption } from '@/lib/evidence-signal'
import { projectPath } from '@/lib/routes'
import type { Assumption, Decision, Experiment } from '@/schemas/entities'

/**
 * 「下一步」推荐（v0.2.5）：把已经算好的优先分变成可执行动作。
 *
 * 纯函数：输入三张表，输出按优先分排序的动作列表。不读库、不看 UI，
 * 因此可以直接用单测钉住判定规则。每条动作附带 `evidenceMismatch`
 * （证据错配信号）仅供徽标显示——不改 priorityScore，也不参与排序。
 *
 * 判定顺序（每条假设取第一个命中的）：
 *   1. 无（未丢弃的）实验        → design-experiment
 *   2. 有实验且有 outcome        → 记过决策就结束，否则 record-decision
 *   3. 有 running / completed    → record-result（缺结论）
 *   4. 只剩 planned              → run-experiment
 */

export type NextActionKind =
  | 'design-experiment'
  | 'run-experiment'
  | 'record-result'
  | 'record-decision'

export interface NextAction {
  kind: NextActionKind
  assumption: Assumption
  /** record-result / record-decision 时指向触发它的那条实验。 */
  experiment: Experiment | null
  /**
   * 「置信度高、证据弱」的错配信号（口径同假设卡的徽标：取该假设名下最强的
   * 一条带结论实验）。只用于显示徽标——**不参与 priorityScore、不参与排序**。
   */
  evidenceMismatch?: boolean
}

export interface NextActionInput {
  assumptions: Assumption[]
  experiments: Experiment[]
  decisions: Decision[]
  /** 默认 5 条：总览页只给最该动的几个。 */
  limit?: number
}

export function buildNextActions({
  assumptions,
  experiments,
  decisions,
  limit = 5,
}: NextActionInput): NextAction[] {
  // 只有 active 决策才算「已经记过」——被推翻的决策不再代表当前结论。
  const decided = new Set(
    decisions.filter((d) => d.status === 'active').flatMap((d) => d.linkedAssumptionIds),
  )

  const experimentsByAssumption = new Map<string, Experiment[]>()
  for (const experiment of experiments) {
    if (!experiment.assumptionId) continue
    const list = experimentsByAssumption.get(experiment.assumptionId) ?? []
    list.push(experiment)
    experimentsByAssumption.set(experiment.assumptionId, list)
  }

  const actions: NextAction[] = []
  for (const assumption of assumptions) {
    // archived / validated / invalidated 都不再需要动作：结论已经落过。
    if (assumption.status === 'archived') continue
    if (assumption.status === 'validated' || assumption.status === 'invalidated') continue

    const related = (experimentsByAssumption.get(assumption.id) ?? [])
      .filter((experiment) => experiment.status !== 'dropped')
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

    if (related.length === 0) {
      actions.push({ kind: 'design-experiment', assumption, experiment: null })
      continue
    }

    const concluded = related.find((experiment) => experiment.outcome !== null)
    if (concluded) {
      if (!decided.has(assumption.id)) {
        actions.push({ kind: 'record-decision', assumption, experiment: concluded })
      }
      continue
    }

    const inFlight = related.find(
      (experiment) => experiment.status === 'running' || experiment.status === 'completed',
    )
    if (inFlight) {
      actions.push({ kind: 'record-result', assumption, experiment: inFlight })
      continue
    }

    actions.push({ kind: 'run-experiment', assumption, experiment: related[0] })
  }

  // 错配信号与假设卡同一口径：用整张实验表（含 dropped）里带结论的那些，
  // 取最强的一条。这里只附加显示标记，下面的排序公式保持原样。
  const strongestEvidence = strongestEvidenceByAssumption(experiments)

  return actions
    .map((action) => ({
      ...action,
      evidenceMismatch: isConfidenceEvidenceMismatch(
        action.assumption.confidence,
        strongestEvidence.get(action.assumption.id),
      ),
    }))
    .sort(
      (a, b) =>
        b.assumption.priorityScore - a.assumption.priorityScore ||
        b.assumption.updatedAt.localeCompare(a.assumption.updatedAt),
    )
    .slice(0, limit)
}

/** 工作台跨项目视图用的最小项目形状（只需要 id 与名称）。 */
export interface PendingProject {
  id: string
  name: string
}

export interface PendingRow {
  project: PendingProject
  action: NextAction
}

export interface PendingSummary {
  /** 每个项目的待处理动作数——项目卡的徽标用。 */
  countsByProject: Map<string, number>
  /** 跨项目 Top N，每个项目最多一条，避免单个项目把列表占满。 */
  top: PendingRow[]
}

/**
 * 把 `buildNextActions` 铺到所有项目上：既给出每项目的待办数，也给出一条
 * 跨项目的「先动哪个」。排序口径与项目内一致（优先分降序）。
 */
export function summarizePending(
  projects: PendingProject[],
  assumptions: Assumption[],
  experiments: Experiment[],
  decisions: Decision[],
  limit = 5,
): PendingSummary {
  const buckets = new Map<
    string,
    { assumptions: Assumption[]; experiments: Experiment[]; decisions: Decision[] }
  >()
  for (const project of projects) {
    buckets.set(project.id, { assumptions: [], experiments: [], decisions: [] })
  }
  for (const row of assumptions) buckets.get(row.projectId)?.assumptions.push(row)
  for (const row of experiments) buckets.get(row.projectId)?.experiments.push(row)
  for (const row of decisions) buckets.get(row.projectId)?.decisions.push(row)

  const countsByProject = new Map<string, number>()
  const firsts: PendingRow[] = []
  for (const project of projects) {
    const bucket = buckets.get(project.id)
    if (!bucket) continue
    const actions = buildNextActions({ ...bucket, limit: Number.POSITIVE_INFINITY })
    countsByProject.set(project.id, actions.length)
    const first = actions[0]
    if (first) firsts.push({ project: { id: project.id, name: project.name }, action: first })
  }

  const top = firsts
    .sort(
      (a, b) =>
        b.action.assumption.priorityScore - a.action.assumption.priorityScore ||
        b.action.assumption.updatedAt.localeCompare(a.action.assumption.updatedAt),
    )
    .slice(0, limit)

  return { countsByProject, top }
}

/** 动作 → CTA 文案键（组件与工作台共用同一份，避免两处措辞分叉）。 */
export const NEXT_ACTION_CTA_KEY: Record<NextActionKind, string> = {
  'design-experiment': 'next.cta.design',
  'run-experiment': 'next.cta.run',
  'record-result': 'next.cta.result',
  'record-decision': 'next.cta.decision',
}

/** 动作 → 原因文案键。 */
export const NEXT_ACTION_REASON_KEY: Record<NextActionKind, string> = {
  'design-experiment': 'next.reason.design',
  'run-experiment': 'next.reason.run',
  'record-result': 'next.reason.result',
  'record-decision': 'next.reason.decision',
}

/**
 * 动作对应的落地页：设计实验带假设 id（实验页据此预选并打开 AI 对话框），
 * 记录决策带同名参数预勾；其余落到列表视图。
 */
export function nextActionHref(projectId: string, kind: NextActionKind, assumptionId: string): string {
  const experiments = projectPath(projectId, 'experiments')
  if (kind === 'design-experiment') return `${experiments}?assumption=${assumptionId}`
  if (kind === 'record-decision') return `${projectPath(projectId, 'decisions')}?assumption=${assumptionId}`
  return `${experiments}?view=list`
}
