import type { Assumption, Decision, Experiment, OstNode, Project, Report } from '@/schemas/entities'
import type { DcopilotFile } from '@/services/backup/schema'
import { validateDcopilotText } from '@/services/backup/import/validate'
import { APP_VERSION } from '../plugins/helpers'

/**
 * Code-generated `.dcopilot` fixtures for the CLI tests (no committed .dcopilot
 * files — they are gitignored and must never be tracked). All names and texts
 * are invented; nothing comes from a real project.
 */

export const T0 = '2026-12-01T09:00:00.000Z'
export const T1 = '2026-12-15T09:00:00.000Z'

export function project(id: string, overrides: Partial<Project> = {}): Project {
  return {
    id,
    name: `Project ${id}`,
    description: '',
    status: 'active',
    createdAt: T0,
    updatedAt: T0,
    deletedAt: null,
    ...overrides,
  }
}

export function assumption(projectId: string, id: string, overrides: Partial<Assumption> = {}): Assumption {
  return {
    id,
    projectId,
    type: 'value',
    statement: `Assumption ${id}`,
    impact: 3,
    risk: 3,
    confidence: null,
    priorityScore: 0,
    status: 'open',
    sources: [],
    createdAt: T0,
    updatedAt: T0,
    ...overrides,
  }
}

export function experiment(projectId: string, id: string, overrides: Partial<Experiment> = {}): Experiment {
  return {
    id,
    projectId,
    assumptionId: null,
    hypothesis: `Hypothesis ${id}`,
    method: 'interview',
    successCriteria: null,
    status: 'planned',
    result: null,
    outcome: null,
    evidenceType: null,
    evidenceStrength: null,
    metric: '',
    actualValue: '',
    ifSupported: null,
    ifRefuted: null,
    sources: [],
    createdAt: T0,
    updatedAt: T0,
    ...overrides,
  }
}

export function ostNode(projectId: string, id: string, overrides: Partial<OstNode> = {}): OstNode {
  return {
    id,
    projectId,
    type: 'outcome',
    parentId: null,
    title: `Node ${id}`,
    position: { x: 0, y: 0 },
    linkedAssumptionId: null,
    linkedExperimentId: null,
    importance: null,
    satisfaction: null,
    sources: [],
    createdAt: T0,
    ...overrides,
  }
}

export function decision(projectId: string, id: string, overrides: Partial<Decision> = {}): Decision {
  return {
    id,
    projectId,
    statement: `Decision ${id}`,
    rationale: '',
    decidedAt: T0,
    linkedAssumptionIds: [],
    linkedExperimentIds: [],
    status: 'active',
    supersededAt: null,
    createdAt: T0,
    updatedAt: T0,
    ...overrides,
  }
}

export interface FileParts {
  projects: Project[]
  assumptions?: Assumption[]
  experiments?: Experiment[]
  ostNodes?: OstNode[]
  reports?: Report[]
  decisions?: Decision[]
  overrides?: Record<string, unknown>
}

/** Raw v2 `.dcopilot` payload (plain JSON, as it would be written to disk). */
export function makeFile(parts: FileParts): Record<string, unknown> {
  return {
    format: 'discovery-copilot',
    formatVersion: 2,
    appVersion: APP_VERSION,
    exportedAt: T0,
    projects: parts.projects,
    assumptions: parts.assumptions ?? [],
    experiments: parts.experiments ?? [],
    ostNodes: parts.ostNodes ?? [],
    reports: parts.reports ?? [],
    decisions: parts.decisions ?? [],
    settings: null,
    ...parts.overrides,
  }
}

/** Runs a fixture through the shared validator; throws when the fixture is invalid. */
export function loadFixture(file: Record<string, unknown>): DcopilotFile {
  const result = validateDcopilotText(JSON.stringify(file))
  if (!result.ok) {
    throw new Error(`fixture rejected: ${result.issues.map((issue) => issue.message).join('; ')}`)
  }
  return result.file
}

/**
 * Rich sample export. Health numbers produced by it (all projects):
 *   assumptionsWithEvidence  1/3  (a1 via e1; a4 is archived)
 *   experimentsWithThreshold 2/3  (e1, e2 state a number)
 *   contestedOpportunities   1/2  (n2 has two solutions)
 *   decisionsWithEvidence    1/3  (d1 cites e1, the only concluded experiment)
 */
export function sampleFile(): Record<string, unknown> {
  return makeFile({
    projects: [
      project('p1', { name: '对账助手', description: '面向中小企业的自动对账' }),
      project('p2', { name: '旧项目', status: 'archived' }),
    ],
    assumptions: [
      assumption('p1', 'a1', {
        statement: '中小企业主愿意为自动对账付费',
        type: 'value',
        impact: 4,
        risk: 4,
        priorityScore: 16,
      }),
      assumption('p1', 'a2', {
        statement: '新用户能在 3 分钟内完成首次对账',
        type: 'usability',
        confidence: 0.4,
        priorityScore: 10.8,
        status: 'testing',
      }),
      assumption('p1', 'a3', { statement: '银行接口成本可控', type: 'viability', status: 'validated' }),
      assumption('p2', 'a4', { statement: '旧项目的归档假设', status: 'archived' }),
    ],
    experiments: [
      experiment('p1', 'e1', {
        assumptionId: 'a1',
        hypothesis: '若放置假门入口则 25% 以上点击',
        method: 'fake door landing page',
        successCriteria: '点击率 ≥ 25%',
        status: 'completed',
        outcome: 'supported',
        evidenceType: 'behavioral',
        evidenceStrength: 'medium',
        metric: '点击率',
        actualValue: '31%',
      }),
      experiment('p1', 'e2', {
        assumptionId: 'a2',
        hypothesis: '首次对账可在 3 分钟内完成',
        method: 'usability test',
        successCriteria: '6 人中有 5 人独立完成',
        status: 'running',
        result: '已完成 3 人',
      }),
      experiment('p1', 'e3', {
        assumptionId: 'a3',
        hypothesis: '单账户接口月成本低于 500 元',
        method: 'vendor quote',
        status: 'dropped',
      }),
    ],
    ostNodes: [
      ostNode('p1', 'n1', { type: 'outcome', title: '对账零负担' }),
      ostNode('p1', 'n2', { type: 'opportunity', parentId: 'n1', title: '月末对账耗时' }),
      ostNode('p1', 'n3', { type: 'solution', parentId: 'n2', title: '银行流水自动导入' }),
      ostNode('p1', 'n4', { type: 'solution', parentId: 'n2', title: '发票 OCR 识别' }),
      ostNode('p1', 'n5', { type: 'opportunity', parentId: 'n1', title: '多账户视图' }),
      ostNode('p1', 'n6', { type: 'solution', parentId: 'n5', title: '账户聚合面板' }),
    ],
    decisions: [
      decision('p1', 'd1', {
        statement: '先做假门测试，再决定是否开发',
        rationale: '验证成本最低',
        linkedAssumptionIds: ['a1'],
        linkedExperimentIds: ['e1'],
      }),
      decision('p1', 'd2', {
        statement: '优先做可用性测试',
        linkedAssumptionIds: ['a2'],
        linkedExperimentIds: ['e2'],
        decidedAt: T1,
      }),
      decision('p1', 'd3', { statement: '暂不处理多账户视图', decidedAt: T1 }),
    ],
  })
}

/**
 * A later export of the same data: p1 renamed, p3 added, a2 invalidated, a5
 * added, e2 concluded (refuted) and completed, e3 removed, d1 superseded and
 * d4 added.
 */
export function sampleFileLater(): Record<string, unknown> {
  const base = sampleFile()
  const projects = base.projects as Project[]
  const assumptions = base.assumptions as Assumption[]
  const experiments = base.experiments as Experiment[]
  const decisions = base.decisions as Decision[]

  return {
    ...base,
    exportedAt: T1,
    projects: [
      { ...projects[0]!, name: '对账助手 Pro', updatedAt: T1 },
      projects[1]!,
      project('p3', { name: '新项目', createdAt: T1, updatedAt: T1 }),
    ],
    assumptions: [
      assumptions[0]!,
      { ...assumptions[1]!, status: 'invalidated', updatedAt: T1 },
      assumptions[2]!,
      assumptions[3]!,
      assumption('p3', 'a5', { statement: '新项目的假设', createdAt: T1, updatedAt: T1 }),
    ],
    experiments: [
      experiments[0]!,
      {
        ...experiments[1]!,
        status: 'completed',
        outcome: 'refuted',
        evidenceType: 'behavioral',
        evidenceStrength: 'strong',
        result: '5 人中 2 人独立完成',
        updatedAt: T1,
      },
    ],
    decisions: [
      { ...decisions[0]!, status: 'superseded', supersededAt: T1, updatedAt: T1 },
      decisions[1]!,
      decisions[2]!,
      decision('p1', 'd4', {
        statement: '3 分钟目标不可达，改为引导式导入',
        rationale: '可用性测试未达标',
        linkedExperimentIds: ['e2'],
        decidedAt: T1,
        createdAt: T1,
        updatedAt: T1,
      }),
    ],
  }
}

/** Same content as the input, but as a v1 payload (no decisions key). */
export function asV1(file: Record<string, unknown>): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...file, formatVersion: 1 }
  delete copy.decisions
  return copy
}
