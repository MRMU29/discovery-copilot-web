import type { z } from 'zod'
import { decisionsRepo } from '@/db/repositories'
import { nowIso } from '@/lib/clock'
import { createAssumption, updateAssumption, type ScoreChangeActor } from './assumptions'
import { createExperiment } from './experiments'
import { createOstNode } from './ost'
import { createReport } from './reports'
import { createProject } from './projects'
import { assumptionSchema, experimentSchema, type Project } from '@/schemas/entities'

/**
 * 示例项目（命令 7 新手指引）：静态数据「宠物鲜食外卖」，一键写入 IndexedDB，
 * 零 AI 调用。走服务层落库——priorityScore、score_events、容量与完整性校验
 * 全部沿用正式写路径；每次加载生成新 id，可与用户项目并存。OST 坐标按
 * OstCanvas 节点宽 220px 的网格布局预排。
 */

type SampleAssumption = {
  key: string
  statement: string
  type: z.infer<typeof assumptionSchema>['type']
  impact: number
  risk: number
  confidence: number | null
  /** 示例里预置一条已证伪的假设，让「已排除的假设」一加载就有内容。 */
  status?: z.infer<typeof assumptionSchema>['status']
}

type SampleExperiment = {
  key: string
  assumptionKey: string
  hypothesis: string
  method: string
  successCriteria: string
  status: z.infer<typeof experimentSchema>['status']
  result: string | null
  /** 可选：仅示例中已完成的那条带结论，让新用户一进来就看到看板效果。 */
  outcome?: z.infer<typeof experimentSchema>['outcome']
  metric?: string
  actualValue?: string
  evidenceType?: z.infer<typeof experimentSchema>['evidenceType']
  evidenceStrength?: z.infer<typeof experimentSchema>['evidenceStrength']
  ifSupported?: string
  ifRefuted?: string
}

const ASSUMPTIONS: SampleAssumption[] = [
  {
    key: 'value-willingness',
    statement: '城市养宠家庭愿意为每周订阅的定制鲜食支付每月 300 元以上',
    type: 'value',
    impact: 5,
    risk: 4,
    confidence: null,
  },
  {
    key: 'value-convenience',
    statement: '自制鲜食的时间成本是目标用户放弃鲜食的首要原因',
    type: 'value',
    impact: 4,
    risk: 4,
    confidence: null,
  },
  {
    key: 'usability-first-order',
    statement: '目标用户能在 3 分钟内不看说明完成首次下单选餐',
    type: 'usability',
    impact: 4,
    risk: 4,
    confidence: 0.3,
  },
  {
    key: 'feasibility-cold-chain',
    statement: '按周生产的鲜食在 72 小时冷链配送后仍能保持品质稳定',
    type: 'feasibility',
    impact: 4,
    risk: 3,
    confidence: null,
  },
  {
    key: 'viability-margin',
    statement: '客单价 75 元时毛利率能覆盖冷链配送与获客成本',
    type: 'viability',
    impact: 4,
    risk: 3,
    confidence: 0.5,
  },
  {
    key: 'gtm-community',
    statement: '小区宠物社群团长渠道能带来每月 200 个以上新客',
    type: 'go-to-market',
    impact: 3,
    risk: 4,
    confidence: null,
  },
  {
    key: 'strategy-wedge',
    statement: '从鲜食订阅切入比从零食单品切入更能建立复购壁垒',
    type: 'strategy',
    impact: 5,
    risk: 3,
    confidence: 0.6,
  },
  {
    key: 'legal-license',
    statement: '鲜食生产不需要食品生产许可证以外的额外宠物食品审批',
    type: 'legal',
    impact: 2,
    risk: 5,
    confidence: null,
  },
  {
    key: 'pricing-sensitivity',
    statement: '涨价 10% 不会让现有订阅用户的流失率超过 5%',
    type: 'viability',
    impact: 4,
    risk: 3,
    // 85% 的信心，但唯一的证据是几个人的口头反馈（弱）——假设卡会标出这个错配。
    confidence: 0.85,
  },
  {
    key: 'channel-commission',
    statement: '小区团长分销能把单客获客成本压到 40 元以内，并替代自建社群投放',
    type: 'go-to-market',
    impact: 3,
    risk: 4,
    confidence: 0.8,
    // 这条在示例里已经被实验推翻：墓地与「为什么不做了」一加载就能看到。
    status: 'invalidated',
  },
]

const EXPERIMENTS: SampleExperiment[] = [
  {
    key: 'exp-fake-door',
    assumptionKey: 'value-willingness',
    hypothesis: '若在宠物社群投放「鲜食订阅」假门入口，则 10% 以上的浏览者会留下订阅意向',
    method: '假门测试：3 个试点小区社群投放入口页，运行 7 天记录浏览与留资',
    successCriteria: '7 天留资率 ≥ 10%，收集意向 ≥ 60 条',
    status: 'planned',
    result: null,
  },
  {
    key: 'exp-wizard-of-oz',
    assumptionKey: 'value-convenience',
    hypothesis: '若由人工每周为 10 户家庭配送定制鲜食，则 6 户以上会连续订阅第 2 期',
    method: 'Wizard of Oz：人工模拟订阅服务跑 2 期，观察实际续订行为并访谈',
    successCriteria: '10 户中 ≥ 6 户续订第 2 期',
    status: 'running',
    result: null,
  },
  {
    key: 'exp-prototype-order',
    assumptionKey: 'usability-first-order',
    hypothesis: '若提供 6 款预设菜单模板，则 80% 体验用户能在 3 分钟内完成首单选餐',
    method: '原型任务测试：12 名目标用户在可点击原型上完成选餐任务，记录耗时与卡点',
    successCriteria: '12 人中 ≥ 9 人在 3 分钟内完成且无需帮助',
    status: 'completed',
    result: '12 人中 10 人在 3 分钟内完成（83%），卡点集中在过敏原筛选——已反馈菜单结构。',
    outcome: 'supported',
    metric: '3 分钟内完成首单的人数',
    actualValue: '10 / 12（83%）',
  },
  {
    key: 'exp-price-elasticity',
    assumptionKey: 'pricing-sensitivity',
    hypothesis: '若把月费从 300 元调到 330 元，则 3 个月内的订阅流失率 ≤ 5%',
    method: '对 24 位在订阅用户做价格告知，观察 3 个月内的续订行为',
    successCriteria: '24 位中 ≥ 23 位续订（流失率 ≤ 5%）',
    status: 'completed',
    result: '实际只有 19 位续订（流失 21%），另有 6 位明确表示涨价过高。',
    outcome: 'refuted',
    metric: '3 个月流失率',
    actualValue: '21%',
    evidenceType: 'quote',
    evidenceStrength: 'weak',
    ifSupported: '把新价格推到全量，并同步调整毛利模型',
    ifRefuted: '保留原价，改为按配送频次收费',
  },
  {
    key: 'exp-channel-cost',
    assumptionKey: 'channel-commission',
    hypothesis: '若通过小区团长分销，则单客获客成本 ≤ 40 元，且首月留存 ≥ 50%',
    method: '在 2 个小区各找 1 名团长试跑 3 周，按来源追踪每一单的佣金与赠品成本',
    successCriteria: '获客成本 ≤ 40 元/人，首月留存 ≥ 50%（37 单样本）',
    status: 'completed',
    result:
      '两个小区共 37 单，单客获客成本 86 元：团长抽佣 15%，另要求每单搭赠 2 份试吃装。成本高于自建社群投放（约 52 元），未达阈值。',
    outcome: 'refuted',
    metric: '单客获客成本',
    actualValue: '86 元',
    evidenceType: 'behavioral',
    evidenceStrength: 'strong',
    ifSupported: '把团长模式复制到 6 个小区，并把抽佣谈到 10%',
    ifRefuted: '放弃团长分销，回到自建社群投放，并复核 52 元的成本口径',
  },
]

export const SAMPLE_PROJECT_DESCRIPTION =
  '面向城市养宠家庭的鲜食外卖订阅：按周定制菜单、冷链到家，解决「想喂鲜食但没时间做」的问题。目标用户是一二线城市、月宠物支出 500 元以上的养猫养狗家庭；期望 3 个月内用最小成本验证订阅需求与单位经济模型。'

export const SAMPLE_PROJECT_NAME = '示例 · 宠物鲜食外卖'

export interface SampleProjectRefs {
  project: Project
  assumptionIds: Record<string, string>
  experimentIds: Record<string, string>
}

/**
 * 写入完整示例项目并返回各实体 id（浏览器验收与测试都用它断言）。
 * 演示数据的评分事件 changedBy 记为 'user'（它不是 AI 建议）。
 */
export async function loadSampleProject(): Promise<SampleProjectRefs> {
  const project = await createProject({ name: SAMPLE_PROJECT_NAME, description: SAMPLE_PROJECT_DESCRIPTION })

  const assumptionIds: Record<string, string> = {}
  for (const a of ASSUMPTIONS) {
    const row = await createAssumption(
      project.id,
      { statement: a.statement, type: a.type, impact: a.impact, risk: a.risk, confidence: a.confidence },
      { changedBy: 'user' satisfies ScoreChangeActor },
    )
    assumptionIds[a.key] = row.id
    if (a.status && a.status !== 'open') {
      // 示例里的「已证伪」走正式写路径，绑带的 score_events 与容量校验都不会绕过。
      await updateAssumption(row.id, { status: a.status }, { changedBy: 'user' satisfies ScoreChangeActor })
    }
  }

  const experimentIds: Record<string, string> = {}
  for (const e of EXPERIMENTS) {
    const row = await createExperiment(project.id, {
      hypothesis: e.hypothesis,
      method: e.method,
      successCriteria: e.successCriteria,
      status: e.status,
      result: e.result,
      assumptionId: assumptionIds[e.assumptionKey],
      ...(e.outcome ? { outcome: e.outcome } : {}),
      ...(e.metric ? { metric: e.metric } : {}),
      ...(e.actualValue ? { actualValue: e.actualValue } : {}),
      ...(e.evidenceType ? { evidenceType: e.evidenceType } : {}),
      ...(e.evidenceStrength ? { evidenceStrength: e.evidenceStrength } : {}),
      ...(e.ifSupported ? { ifSupported: e.ifSupported } : {}),
      ...(e.ifRefuted ? { ifRefuted: e.ifRefuted } : {}),
    })
    experimentIds[e.key] = row.id
  }

  const ts = nowIso()
  // 一条「因为证据而改方向」的决策：与上面那条已证伪假设配成一对。
  await decisionsRepo.put({
    id: crypto.randomUUID(),
    projectId: project.id,
    statement: '放弃团长分销，回到自建社群投放',
    rationale: '团长模式实测 86 元/单，高于自建投放的约 52 元，且需要额外赠品成本。',
    decidedAt: ts,
    linkedAssumptionIds: [assumptionIds['channel-commission']],
    linkedExperimentIds: [experimentIds['exp-channel-cost']],
    status: 'active',
    supersededAt: null,
    createdAt: ts,
    updatedAt: ts,
  })

  await createOstChain(project.id, assumptionIds, experimentIds)

  await createReport(project.id, {
    title: '宠物鲜食外卖 · 发现报告（示例）',
    content: SAMPLE_REPORT,
    generatedSections: ['背景', '假设优先级', '实验计划', '结论与下一步'],
    generatedAt: nowIso(),
  })

  // 决策日志的 service（含容量、被推翻语义）属 C 任务；示例数据只需要两条可回的种子行，
  // 因此直接走 repo，避免在 A 任务里提前造一套 service 再被 C 重写。
  await decisionsRepo.put({
    id: crypto.randomUUID(),
    projectId: project.id,
    statement: '先用假门测试验证付费意愿，再决定是否投入产品开发',
    rationale: '价值假设的验证成本最低；若付费意愿不成立，后续菜单与供应链投入全部作废。',
    decidedAt: ts,
    linkedAssumptionIds: [assumptionIds['value-willingness']],
    linkedExperimentIds: [experimentIds['exp-fake-door']],
    status: 'active',
    supersededAt: null,
    createdAt: ts,
    updatedAt: ts,
  })
  await decisionsRepo.put({
    id: crypto.randomUUID(),
    projectId: project.id,
    statement: '首期只做微信小程序，不开发原生 App',
    rationale: '开发资源有限，小程序足够验证下单与订阅流程。',
    decidedAt: ts,
    linkedAssumptionIds: [],
    linkedExperimentIds: [],
    status: 'superseded',
    supersededAt: ts,
    createdAt: ts,
    updatedAt: ts,
  })

  return { project, assumptionIds, experimentIds }
}

async function createOstChain(
  projectId: string,
  assumptionIds: Record<string, string>,
  experimentIds: Record<string, string>,
): Promise<void> {
  const outcome = await createOstNode(projectId, {
    type: 'outcome',
    parentId: null,
    title: '验证：试点小区的鲜食订阅需求真实存在',
    position: { x: 1090, y: 40 },
  })

  const oppDemand = await createOstNode(projectId, {
    type: 'opportunity',
    parentId: outcome.id,
    title: '养宠家庭想喂鲜食，但被制作时间劝退',
    position: { x: 700, y: 240 },
    linkedAssumptionId: assumptionIds['value-convenience'],
  })
  const oppPrice = await createOstNode(projectId, {
    type: 'opportunity',
    parentId: outcome.id,
    title: '现有鲜食配送价格高、订阅门槛高',
    position: { x: 1480, y: 240 },
    linkedAssumptionId: assumptionIds['viability-margin'],
  })

  await createOstNode(projectId, {
    type: 'solution',
    parentId: oppDemand.id,
    title: '小区团购 + 自提点，砍掉末端配送成本',
    position: { x: 480, y: 470 },
  })
  const solSubscription = await createOstNode(projectId, {
    type: 'solution',
    parentId: oppDemand.id,
    title: '每周订阅菜单 + 72 小时冷链包',
    position: { x: 920, y: 470 },
    linkedAssumptionId: assumptionIds['feasibility-cold-chain'],
  })
  const solTrial = await createOstNode(projectId, {
    type: 'solution',
    parentId: oppPrice.id,
    title: '首单 9.9 元体验装降低尝试门槛',
    position: { x: 1360, y: 470 },
    linkedAssumptionId: assumptionIds['gtm-community'],
  })

  await createOstNode(projectId, {
    type: 'experiment',
    parentId: solSubscription.id,
    title: '实验：假门测试订阅意向（7 天留资率）',
    position: { x: 820, y: 700 },
    linkedExperimentId: experimentIds['exp-fake-door'],
    linkedAssumptionId: assumptionIds['value-willingness'],
  })
  await createOstNode(projectId, {
    type: 'experiment',
    parentId: solTrial.id,
    title: '实验：原型选餐任务测试（3 分钟首单）',
    position: { x: 1420, y: 700 },
    linkedExperimentId: experimentIds['exp-prototype-order'],
    linkedAssumptionId: assumptionIds['usability-first-order'],
  })
}


const SAMPLE_REPORT = `## 背景
面向城市养宠家庭的鲜食外卖订阅：按周定制菜单、冷链到家，解决「想喂鲜食但没时间做」的问题。

## 假设优先级
- 最高优先分：付费意愿（价值，20.0）——直接决定收入模型，当前零证据。
- 已有部分证据：首单选餐可用性（信心 30%）与单位经济模型（信心 50%）。
- 法律合规（风险 5）虽优先分不高，但一旦判断错误即叫停，保持关注。

## 实验计划
1. 假门测试（待执行）：7 天留资率 ≥ 10% 即验证付费意向。
2. Wizard of Oz（进行中）：10 户人工配送，观察第 2 期续订行为。
3. 原型选餐任务（已完成）：83% 用户 3 分钟内完成首单，可用性风险下降。

## 结论与下一步
价值假设仍是最大缺口：优先执行假门测试，同时跟进 Wizard of Oz 的续订数据；若两实验均达标，进入 MVP 范围裁决。`