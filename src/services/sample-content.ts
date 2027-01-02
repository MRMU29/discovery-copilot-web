import type { z } from 'zod'
import type { Locale } from '@/lib/i18n'
import type { assumptionSchema, experimentSchema } from '@/schemas/entities'

/**
 * 示例项目的**内容**（中英两套），与写入逻辑分开放。
 *
 * 为什么只有两种语言：示例是教学材料，不是产品文案。八套业务数据（假设、实验、
 * 报告、决策、OST 标题）维护成本高且翻译质量没法保证；与其八种都半生不熟，
 * 不如把中文和英文写扎实，其余语言回落到英文。
 *
 * 语言在**加载时**决定，之后就是普通数据：切界面语言不会改写已写入的项目。
 */

export type SampleSource = {
  title: string
  url?: string
  excerpt: string
  summary?: string
  keyPoints?: { text: string; quote: string }[]
}

export type SampleAssumption = {
  key: string
  statement: string
  type: z.infer<typeof assumptionSchema>['type']
  impact: number
  risk: number
  confidence: number | null
  /** 示例里预置一条已证伪的假设，让「已排除的假设」一加载就有内容。 */
  status?: z.infer<typeof assumptionSchema>['status']
  /** 证据溯源（v0.3.1）：示例里给一条假设挂带逐字引用的访谈素材。 */
  sources?: SampleSource[]
}

export type SampleExperiment = {
  key: string
  assumptionKey: string
  hypothesis: string
  method: string
  successCriteria: string
  status: z.infer<typeof experimentSchema>['status']
  result: string | null
  outcome?: z.infer<typeof experimentSchema>['outcome']
  metric?: string
  actualValue?: string
  evidenceType?: z.infer<typeof experimentSchema>['evidenceType']
  evidenceStrength?: z.infer<typeof experimentSchema>['evidenceStrength']
  ifSupported?: string
  ifRefuted?: string
  sources?: SampleSource[]
}

export type SampleDecision = {
  statement: string
  rationale: string
  assumptionKey: string | null
  experimentKey: string | null
  status: 'active' | 'superseded'
}

export type SampleOstTitles = {
  outcome: string
  oppDemand: string
  /** 证据溯源（v0.3.1）：示例里给「需求痛点」机会节点挂一条访谈素材。 */
  oppDemandSources: SampleSource[]
  oppPrice: string
  solGroup: string
  solSubscription: string
  solTrial: string
  expFakeDoor: string
  expPrototype: string
}

export interface SampleContent {
  name: string
  description: string
  reportTitle: string
  sections: string[]
  report: string
  assumptions: SampleAssumption[]
  experiments: SampleExperiment[]
  decisions: SampleDecision[]
  ost: SampleOstTitles
}

const ZH: SampleContent = {
  name: '示例 · 宠物鲜食外卖',
  description:
    '面向城市养宠家庭的鲜食外卖订阅：按周定制菜单、冷链到家，解决「想喂鲜食但没时间做」的问题。目标用户是一二线城市、月宠物支出 500 元以上的养猫养狗家庭；期望 3 个月内用最小成本验证订阅需求与单位经济模型。',
  reportTitle: '宠物鲜食外卖 · 发现报告（示例）',
  sections: ['背景', '假设优先级', '实验计划', '结论与下一步'],
  report: `## 背景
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
价值假设仍是最大缺口：优先执行假门测试，同时跟进 Wizard of Oz 的续订数据；若两实验均达标，进入 MVP 范围裁决。`,
  assumptions: [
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
      sources: [
        {
          title: '用户访谈 01：为什么不自己做饭',
          excerpt:
            '我其实想给它做鲜食，但下班到家都八点了，切肉、配菜、分装再洗一堆碗，一周就放弃了。周末做一次又怕放坏。',
          summary: '想喂鲜食，但工作日晚间没时间自制，也担心周末批量做好后存放变质。',
          keyPoints: [
            { text: '想喂鲜食，但工作日晚上没时间做', quote: '下班到家都八点了，切肉、配菜、分装再洗一堆碗' },
            { text: '周末批量做又担心放坏', quote: '周末做一次又怕放坏' },
          ],
        },
      ],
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
  ],
  experiments: [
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
      sources: [
        {
          title: '用户访谈 03：首次选餐',
          excerpt:
            '我看了半天不知道选哪个，主要不知道一袋够吃几顿。后来是客服告诉我按体重算的，我才下了单。',
          summary: '新用户首次选餐卡在「分量换算」，需要人工提示才能继续。',
          keyPoints: [
            { text: '主要卡点是不知道一袋能吃几顿', quote: '不知道一袋够吃几顿' },
            { text: '靠客服按体重换算才完成首单', quote: '客服告诉我按体重算的' },
          ],
        },
      ],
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
  ],
  decisions: [
    {
      statement: '先用假门测试验证付费意愿，再决定是否投入产品开发',
      rationale: '价值假设的验证成本最低；若付费意愿不成立，后续菜单与供应链投入全部作废。',
      assumptionKey: 'value-willingness',
      experimentKey: 'exp-fake-door',
      status: 'active',
    },
    {
      statement: '首期只做微信小程序，不开发原生 App',
      rationale: '开发资源有限，小程序足够验证下单与订阅流程。',
      assumptionKey: null,
      experimentKey: null,
      status: 'superseded',
    },
    {
      statement: '放弃团长分销，回到自建社群投放',
      rationale: '团长模式实测 86 元/单，高于自建投放的约 52 元，且需要额外赠品成本。',
      assumptionKey: 'channel-commission',
      experimentKey: 'exp-channel-cost',
      status: 'active',
    },
  ],
  ost: {
    outcome: '验证：试点小区的鲜食订阅需求真实存在',
    oppDemand: '养宠家庭想喂鲜食，但被制作时间劝退',
    oppDemandSources: [
      {
        title: '用户访谈 02：愿意为什么付钱',
        excerpt: '要是有人按周把配好的鲜食送到家，我肯定订。一个月多花两三百能省下每个周末，我觉得值。',
        summary: '用户对「按周配送的鲜食订阅」有明确付费意向，看重省下周末时间。',
        keyPoints: [
          { text: '按周配送到家就愿意订阅', quote: '要是有人按周把配好的鲜食送到家，我肯定订' },
          { text: '每月多花两三百换回周末时间值得', quote: '一个月多花两三百能省下每个周末，我觉得值' },
        ],
      },
    ],
    oppPrice: '现有鲜食配送价格高、订阅门槛高',
    solGroup: '小区团购 + 自提点，砍掉末端配送成本',
    solSubscription: '每周订阅菜单 + 72 小时冷链包',
    solTrial: '首单 9.9 元体验装降低尝试门槛',
    expFakeDoor: '实验：假门测试订阅意向（7 天留资率）',
    expPrototype: '实验：原型选餐任务测试（3 分钟首单）',
  },
}

const EN: SampleContent = {
  name: 'Sample · Fresh pet-food subscription',
  description:
    'A weekly fresh-food subscription for urban pet owners: tailored menus delivered cold-chain, solving “want to feed fresh but have no time to cook”. Target: cat and dog households in tier-1/2 cities spending ¥500+/month on their pets. Goal: validate subscription demand and unit economics in 3 months at the lowest possible cost.',
  reportTitle: 'Fresh pet-food subscription · discovery report (sample)',
  sections: ['Background', 'Assumption priority', 'Experiment plan', 'Conclusion and next steps'],
  report: `## Background
A weekly fresh-food subscription for urban pet owners: tailored menus delivered cold-chain, solving “want to feed fresh but have no time to cook”.

## Assumption priority
- Highest score: willingness to pay (value, 20.0) — it decides the revenue model and has zero evidence today.
- Partial evidence: first-order usability (30% confidence) and unit economics (50%).
- Legal (risk 5) scores low but a wrong call stops the project — keep watching.

## Experiment plan
1. Fake door (planned): a 7-day sign-up rate ≥ 10% validates payment intent.
2. Wizard of Oz (running): 10 households hand-delivered; watch period-2 renewals.
3. Prototype order task (done): 83% finished within 3 minutes, usability risk down.

## Conclusion and next steps
Willingness to pay is still the biggest gap: run the fake-door test first while following Wizard of Oz renewals; if both pass, move on to MVP scope.`,
  assumptions: [
    {
      key: 'value-willingness',
      statement: 'Urban pet households will pay ¥300+ per month for a weekly fresh-food subscription',
      type: 'value',
      impact: 5,
      risk: 4,
      confidence: null,
    },
    {
      key: 'value-convenience',
      statement: 'The time cost of cooking at home is the main reason target users give up fresh food',
      type: 'value',
      impact: 4,
      risk: 4,
      confidence: null,
      sources: [
        {
          title: 'Interview 01: why not cook at home',
          excerpt:
            'I do want to feed her fresh food, but by the time I get home it is already eight. Chopping, portioning, washing up — I gave up after a week. And if I batch-cook on the weekend I worry it will spoil.',
          summary: 'Wants to feed fresh food but has no weekday time to cook, and worries about spoilage after weekend batch cooking.',
          keyPoints: [
            { text: 'Wants to feed fresh food but has no weekday evening to cook', quote: 'by the time I get home it is already eight' },
            { text: 'Weekend batch cooking raises spoilage worries', quote: 'if I batch-cook on the weekend I worry it will spoil' },
          ],
        },
      ],
    },
    {
      key: 'usability-first-order',
      statement: 'Target users can complete their first order in 3 minutes without reading instructions',
      type: 'usability',
      impact: 4,
      risk: 4,
      confidence: 0.3,
    },
    {
      key: 'feasibility-cold-chain',
      statement: 'Weekly-produced fresh food stays stable after 72 hours of cold-chain delivery',
      type: 'feasibility',
      impact: 4,
      risk: 3,
      confidence: null,
    },
    {
      key: 'viability-margin',
      statement: 'At a ¥75 average order, gross margin covers cold-chain delivery and acquisition',
      type: 'viability',
      impact: 4,
      risk: 3,
      confidence: 0.5,
    },
    {
      key: 'gtm-community',
      statement: 'Neighborhood pet-community leaders can bring 200+ new customers per month',
      type: 'go-to-market',
      impact: 3,
      risk: 4,
      confidence: null,
    },
    {
      key: 'strategy-wedge',
      statement: 'Entering through fresh-food subscriptions builds a stronger repeat-purchase moat than snacks',
      type: 'strategy',
      impact: 5,
      risk: 3,
      confidence: 0.6,
    },
    {
      key: 'legal-license',
      statement: 'Fresh-food production needs no extra pet-food approval beyond the food production licence',
      type: 'legal',
      impact: 2,
      risk: 5,
      confidence: null,
    },
    {
      key: 'pricing-sensitivity',
      statement: 'A 10% price increase will not push churn above 5%',
      type: 'viability',
      impact: 4,
      risk: 3,
      // 85% confidence, but the only evidence is a handful of verbal reactions (weak) —
      // the card flags that mismatch.
      confidence: 0.85,
    },
    {
      key: 'channel-commission',
      statement: 'Neighborhood leader distribution can push acquisition cost below ¥40 and replace owned community ads',
      type: 'go-to-market',
      impact: 3,
      risk: 4,
      confidence: 0.8,
      // Already refuted in the sample: the graveyard is populated on load.
      status: 'invalidated',
    },
  ],
  experiments: [
    {
      key: 'exp-fake-door',
      assumptionKey: 'value-willingness',
      hypothesis: 'If we put a “fresh-food subscription” fake door in pet communities, 10%+ of visitors will leave subscription intent',
      method: 'Fake door: landing page in 3 pilot community groups for 7 days, tracking visits and sign-ups',
      successCriteria: '7-day sign-up rate ≥ 10%, ≥ 60 intents collected',
      status: 'planned',
      result: null,
    },
    {
      key: 'exp-wizard-of-oz',
      assumptionKey: 'value-convenience',
      hypothesis: 'If we hand-deliver custom fresh food to 10 households weekly, 6+ will renew for a second period',
      method: 'Wizard of Oz: run the subscription manually for 2 periods, observe renewals and interview',
      successCriteria: '≥ 6 of 10 households renew for period 2',
      status: 'running',
      result: null,
    },
    {
      key: 'exp-prototype-order',
      assumptionKey: 'usability-first-order',
      hypothesis: 'If we offer 6 preset menu templates, 80% of testers will finish their first order within 3 minutes',
      method: 'Prototype task test: 12 target users order on a clickable prototype; record time and blockers',
      successCriteria: '≥ 9 of 12 finish within 3 minutes without help',
      status: 'completed',
      result: '10 of 12 finished within 3 minutes (83%); blockers clustered on allergen filtering — fed back into the menu structure.',
      outcome: 'supported',
      metric: 'Users finishing the first order within 3 minutes',
      actualValue: '10 / 12 (83%)',
      sources: [
        {
          title: 'Interview 03: first order',
          excerpt:
            'I stared at it for ages, mainly because I could not tell how many meals one bag covers. Support told me to work it out by body weight, and only then did I order.',
          summary: 'New users get stuck on portion conversion and need a human hint before they continue.',
          keyPoints: [
            { text: 'The blocker is not knowing how many meals a bag covers', quote: 'could not tell how many meals one bag covers' },
            { text: 'The order only went through after support converted by body weight', quote: 'Support told me to work it out by body weight' },
          ],
        },
      ],
    },
    {
      key: 'exp-price-elasticity',
      assumptionKey: 'pricing-sensitivity',
      hypothesis: 'If we raise the monthly fee from ¥300 to ¥330, churn stays ≤ 5% within 3 months',
      method: 'Tell 24 active subscribers about the new price and watch renewals over 3 months',
      successCriteria: '≥ 23 of 24 renew (churn ≤ 5%)',
      status: 'completed',
      result: 'Only 19 renewed (21% churn); 6 said the increase was clearly too high.',
      outcome: 'refuted',
      metric: '3-month churn',
      actualValue: '21%',
      evidenceType: 'quote',
      evidenceStrength: 'weak',
      ifSupported: 'Roll the new price out to everyone and adjust the margin model',
      ifRefuted: 'Keep the current price and charge by delivery frequency instead',
    },
    {
      key: 'exp-channel-cost',
      assumptionKey: 'channel-commission',
      hypothesis: 'If we go through neighborhood leaders, acquisition cost stays ≤ ¥40 and first-month retention ≥ 50%',
      method: 'One leader in each of 2 communities for 3 weeks, tracking commission and gift cost per order',
      successCriteria: 'Acquisition cost ≤ ¥40 per customer, first-month retention ≥ 50% (37 orders)',
      status: 'completed',
      result:
        '37 orders across 2 communities, ¥86 per customer: 15% leader commission plus 2 taster packs per order. Higher than owned community ads (~¥52), so the threshold was missed.',
      outcome: 'refuted',
      metric: 'Acquisition cost per customer',
      actualValue: '¥86',
      evidenceType: 'behavioral',
      evidenceStrength: 'strong',
      ifSupported: 'Copy the leader model to 6 communities and negotiate commission down to 10%',
      ifRefuted: 'Drop leader distribution, go back to owned community ads, and re-check the ¥52 baseline',
    },
  ],
  decisions: [
    {
      statement: 'Validate willingness to pay with a fake-door test before investing in product',
      rationale: 'The value assumption is the cheapest to test; if it fails, all menu and supply-chain investment is void.',
      assumptionKey: 'value-willingness',
      experimentKey: 'exp-fake-door',
      status: 'active',
    },
    {
      statement: 'Ship a WeChat mini program first, no native app',
      rationale: 'Limited development capacity; the mini program is enough to validate ordering and subscription.',
      assumptionKey: null,
      experimentKey: null,
      status: 'superseded',
    },
    {
      statement: 'Drop leader distribution and return to owned community ads',
      rationale: 'The leader model measured ¥86 per order versus ~¥52 for owned ads, plus extra gift costs.',
      assumptionKey: 'channel-commission',
      experimentKey: 'exp-channel-cost',
      status: 'active',
    },
  ],
  ost: {
    outcome: 'Proof: real demand for fresh-food subscription in pilot communities',
    oppDemand: 'Pet owners want fresh food, but prep time puts them off',
    oppDemandSources: [
      {
        title: 'Interview 02: what people would pay for',
        excerpt:
          'If someone delivered portioned fresh food every week, I would subscribe today. An extra two or three hundred a month to get my weekends back is worth it.',
        summary: 'Clear willingness to pay for a weekly fresh-food subscription, mainly to win back weekend time.',
        keyPoints: [
          { text: 'Would subscribe immediately to a weekly portioned delivery', quote: 'If someone delivered portioned fresh food every week, I would subscribe today' },
          { text: 'Two to three hundred a month is worth getting weekends back', quote: 'An extra two or three hundred a month to get my weekends back is worth it' },
        ],
      },
    ],
    oppPrice: 'Current fresh-food delivery is expensive with high subscription barriers',
    solGroup: 'Group buying + pickup point to cut last-mile cost',
    solSubscription: 'Weekly subscription menu + 72-hour cold-chain pack',
    solTrial: '¥9.9 first-order trial pack to lower the barrier',
    expFakeDoor: 'Experiment: fake-door subscription intent (7-day sign-up rate)',
    expPrototype: 'Experiment: prototype order task (3-minute first order)',
  },
}

/** 中文（简繁同用一套）；其余语言回落英文。 */
export function sampleContentFor(locale: Locale): SampleContent {
  return locale.startsWith('zh') ? ZH : EN
}

/** 判断「示例是否已加载」时用：两种语言的名称都算。 */
export const SAMPLE_PROJECT_NAMES = [ZH.name, EN.name]
