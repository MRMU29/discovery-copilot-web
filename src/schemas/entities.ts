import { z } from 'zod'

/**
 * Single source of truth for all persisted shapes (plan §9.2: TS 类型与 Zod Schema 同步维护 —
 * types are derived, never declared beside). Field names align with the §7.2 .dcopilot
 * file keys; the DB table `ost_nodes` maps to file key `ostNodes` at export time (command 10).
 */

/** The 8 risk categories (plan §5.1 / pm-skills identify-assumptions-new). */
export const ASSUMPTION_TYPES = [
  'value',
  'usability',
  'feasibility',
  'viability',
  'go-to-market',
  'strategy',
  'team',
  'legal',
] as const

/**
 * 参考资料（v0.2.8）：为某条实验收集的本地素材与 AI 摘要。
 * v0.3.1 起同一形状也挂在假设与 OST 机会节点上（证据溯源：谁说的、原话是什么）。
 *
 * 刻意不做联网检索：摘录由用户粘贴，AI 只在**给定文本内**做摘要，
 * 每条要点必须附一段原文引用（quote），保证结论可核对。
 * 不单独建表、不升 formatVersion：素材随 owner 一起导出，旧数据由 zod 默认值补齐 `[]`。
 */
export const RESEARCH_SOURCE_MAX = 20

export const researchSourceSchema = z.object({
  id: z.string(),
  title: z.string().min(1).max(300),
  /** 原文出处链接，可空（很多素材是线下访谈或截图）。 */
  url: z.string().max(2000).default(''),
  /** 用户粘贴的原文，AI 只读这一段。 */
  excerpt: z.string().max(20000).default(''),
  /** AI 摘要：null = 还没生成。 */
  summary: z.string().max(4000).nullable().default(null),
  /** 要点 + 逐字引用；quote 为空表示该要点没有原文支撑（Prompt 要求避免）。 */
  keyPoints: z
    .array(
      z.object({
        text: z.string().min(1).max(600),
        quote: z.string().max(600).default(''),
      }),
    )
    .max(12)
    .default([]),
  addedAt: z.string(),
})

export type ResearchSource = z.infer<typeof researchSourceSchema>

export const projectSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(120),
  description: z.string().max(2000).default(''),
  status: z.enum(['active', 'archived']).default('active'),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** Recycle bin (§7.6): null = not deleted. */
  deletedAt: z.string().nullable().default(null),
})

export const assumptionSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  type: z.enum(ASSUMPTION_TYPES),
  statement: z.string().min(1).max(2000),
  impact: z.number().int().min(1).max(5),
  risk: z.number().int().min(1).max(5),
  /** null = 证据未评估 (§5.2); counts as 0 in the score. */
  confidence: z.number().min(0).max(1).nullable().default(null),
  /** Derived on write via computePriorityScore; default(0) only normalizes legacy rows on read. */
  priorityScore: z.number().default(0),
  status: z.enum(['open', 'testing', 'validated', 'invalidated', 'archived']).default('open'),
  /** 参考资料（v0.3.1）：支撑这条假设的访谈/观察素材，默认空数组，旧数据不需要迁移。 */
  sources: z.array(researchSourceSchema).max(RESEARCH_SOURCE_MAX).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
})

const scoreSnapshotSchema = z.object({
  impact: z.number(),
  risk: z.number(),
  confidence: z.number().nullable(),
  priorityScore: z.number(),
})

export const scoreEventSchema = z.object({
  /** Auto-increment primary key assigned by Dexie on add; absent before insert. */
  seq: z.number().int().optional(),
  assumptionId: z.string(),
  projectId: z.string(),
  changedBy: z.enum(['user', 'ai-suggestion']),
  changedAt: z.string(),
  /** null = creation event (§5.2 audit). */
  before: scoreSnapshotSchema.nullable(),
  after: scoreSnapshotSchema,
})

/**
 * 证据类型（v0.2.7）：这条结论是靠什么撑起来的。
 * 三类足以区分「听来的 / 看到的 / 推出来的」，再多一个选项就只是让用户犹豫。
 */
export const EVIDENCE_TYPES = ['quote', 'behavioral', 'secondary'] as const

/** 证据强度：结论有多站得住。刻意只做三档，五档在单人使用场景里分不出来。 */
export const EVIDENCE_STRENGTHS = ['weak', 'medium', 'strong'] as const

export const experimentSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  assumptionId: z.string().nullable().default(null),
  hypothesis: z.string().min(1).max(2000),
  method: z.string().min(1).max(1000),
  successCriteria: z.string().max(2000).nullable().default(null),
  status: z.enum(['planned', 'running', 'completed', 'dropped']).default('planned'),
  result: z.string().max(5000).nullable().default(null),
  /** 实验结论：null = 尚未评估（与 assumption.confidence 的 null 语义一致）。 */
  outcome: z.enum(['supported', 'refuted', 'inconclusive']).nullable().default(null),
  /** 证据类型：null = 未标注。旧数据与旧 .dcopilot 由 default 兜住，不升 formatVersion。 */
  evidenceType: z.enum(EVIDENCE_TYPES).nullable().default(null),
  /** 证据强度：null = 未标注。 */
  evidenceStrength: z.enum(EVIDENCE_STRENGTHS).nullable().default(null),
  /** 观测指标名，如「首次导入耗时」；空串 = 未填。 */
  metric: z.string().max(200).default(''),
  /** 实测值，自由文本（保留「12 分钟」「快了 40%」这类非数值写法）。 */
  actualValue: z.string().max(200).default(''),
  /**
   * 预演决策（v0.2.8）：跑实验之前先说好「结论为真 / 为假时我会做什么」。
   * 目的是防止结论出来后为了不浪费投入而扭曲解读。null = 没写。
   */
  ifSupported: z.string().max(1000).nullable().default(null),
  ifRefuted: z.string().max(1000).nullable().default(null),
  /** 参考资料：本地素材 + AI 摘要，默认空数组，旧数据不需要迁移。 */
  sources: z.array(researchSourceSchema).max(RESEARCH_SOURCE_MAX).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const OST_NODE_TYPES = ['outcome', 'opportunity', 'solution', 'experiment'] as const

export const ostNodeSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  type: z.enum(OST_NODE_TYPES),
  /** Only `outcome` may be a root (§5.3 chain: outcome ← opportunity ← solution ← experiment). */
  parentId: z.string().nullable().default(null),
  title: z.string().min(1).max(200),
  position: z.object({ x: z.number(), y: z.number() }).default({ x: 0, y: 0 }),
  linkedAssumptionId: z.string().nullable().default(null),
  linkedExperimentId: z.string().nullable().default(null),
  /** 机会层量化（v0.2.7）：重要度 / 满足度各 1–5，null = 未评分。只对 opportunity 有意义。 */
  importance: z.number().int().min(1).max(5).nullable().default(null),
  satisfaction: z.number().int().min(1).max(5).nullable().default(null),
  /**
   * 参考资料（v0.3.1）：字段对所有节点通用，UI 只给 opportunity 开放入口。
   * 旧数据/旧备份由 default 补齐 `[]`，不升 formatVersion。
   */
  sources: z.array(researchSourceSchema).max(RESEARCH_SOURCE_MAX).default([]),
  createdAt: z.string(),
})

export const reportSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  title: z.string().min(1).max(200),
  content: z.string().max(500_000).default(''),
  generatedAt: z.string().nullable().default(null),
  generatedSections: z.array(z.string()).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
})

/**
 * Non-sensitive settings ONLY (§5.1: 严格排除 Secret). strictObject makes
 * secret-shaped fields structurally impossible; the settings service also
 * rejects secret-looking keys explicitly for a readable error.
 */
/**
 * 决策日志（v0.2.3）：只追加、可标注被推翻，不提供改正文的能力。
 * 它引用假设/实验而不是嵌入它们——删除假设时只清理引用，决策本体保留。
 */
export const DECISION_STATUS = ['active', 'superseded'] as const

export const decisionSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  /** 决策本身，一句话。 */
  statement: z.string().min(1).max(200),
  /** 依据（可引用假设/实验的结论）。 */
  rationale: z.string().max(2000).default(''),
  /** 决策日期，ISO 字符串；创建时取 nowIso()，本版本不提供改期 UI。 */
  decidedAt: z.string(),
  linkedAssumptionIds: z.array(z.string()).default([]),
  linkedExperimentIds: z.array(z.string()).default([]),
  /** 只追加不修改：被推翻时置 superseded，不删行。 */
  status: z.enum(DECISION_STATUS).default('active'),
  supersededAt: z.string().nullable().default(null),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const settingsSchema = z.strictObject({
  theme: z.enum(['dark', 'light', 'system']).default('system'),
  /** UI locale (src/lib/i18n). Old rows/backup files without it fall back to zh-Hans. */
  language: z.enum(['zh-Hans', 'zh-Hant', 'en', 'ja', 'ko', 'ru', 'de', 'fr']).default('zh-Hans'),
  defaultProviderId: z.string().nullable().default(null),
  /**
   * AI 执行模式（Prompt Relay 需求）：byok = 配置 Key 全自动；relay = 生成
   * Prompt 交给用户外部 agent、粘贴结果回应用（零配置默认）；hybrid = 有
   * Provider 走 byok、否则回落 relay。
   */
  aiMode: z.enum(['byok', 'relay', 'hybrid']).default('relay'),
  /** §6.4 预算熔断（USD）。null = 不设限；确认后可单次绕过（budgetConfirmed）。 */
  perRequestBudgetUsd: z.number().positive().nullable().default(null),
  monthlyBudgetUsd: z.number().positive().nullable().default(null),
  /**
   * Last successful `.dcopilot` export (ISO). The browser is the only copy of the
   * data, so the dashboard nudges when this is null or stale. Never exported:
   * another device's backup age says nothing about this device.
   */
  lastBackupAt: z.string().nullable().default(null),
  updatedAt: z.string(),
})

/** §6.4 用量记录：每次 AI 请求的元数据；仅存本地，不随 .dcopilot 导出。 */
export const aiRequestSchema = z.object({
  id: z.number().int().optional(),
  providerId: z.string(),
  projectId: z.string().nullable().default(null),
  model: z.string(),
  kind: z.enum(['text', 'json']),
  promptId: z.string(),
  promptVersion: z.string(),
  /** Effective prompt parameters (§v0.2.4). Absent on rows recorded before 1.2.0. */
  promptOptions: z
    .object({
      tone: z.enum(['neutral', 'direct', 'warm']),
      detail: z.enum(['brief', 'standard', 'deep']),
      language: z.string(),
    })
    .optional(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  estimatedUsd: z.number().nullable().default(null),
  status: z.enum(['ok', 'error']),
  errorCode: z.string().nullable().default(null),
  durationMs: z.number().int().nonnegative(),
  createdAt: z.string(),
})

export type AiRequest = z.infer<typeof aiRequestSchema>

/**
 * §7.6 pre-import snapshot: a full .dcopilot payload kept locally (latest 3)
 * as the second line of defense behind transaction rollback. Snapshot rows
 * never export with .dcopilot files and never surface as project data.
 */
export const snapshotSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  /** Stringified .dcopilot file — restore/download use it verbatim. */
  payload: z.string(),
  projectCount: z.number().int().nonnegative(),
  appVersion: z.string(),
})

export type Snapshot = z.infer<typeof snapshotSchema>

/**
 * §6.1 Provider configuration — non-secret by construction (strictObject).
 * Structurally identical to the runtime contract `ProviderConfig` in
 * src/ai/types.ts; this schema is the single source of truth for the
 * persisted `ai_providers` rows. Keys never live here (§6.3: session only).
 */
/** Read/normalize path: structural validation only, so legacy http rows stay loadable. */
export const providerConfigSchema = z.strictObject({
  id: z.string(),
  label: z.string().min(1).max(60),
  kind: z.enum(['openai-compatible', 'gemini']),
  baseUrl: z.url(),
  model: z.string().min(1).max(120),
  createdAt: z.string(),
})

/** Write path only: new endpoints must be https (loopback mock is the exception). */
export const providerConfigWriteSchema = providerConfigSchema.extend({
  baseUrl: z.url().refine(
    (value) => {
      const url = new URL(value)
      return url.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    },
    { message: 'Provider 端点必须使用 https（仅本地回环地址允许 http）' },
  ),
})

export type ProviderConfigRow = z.infer<typeof providerConfigSchema>

export const settingsRowSchema = settingsSchema.extend({ key: z.string() })

export type Project = z.infer<typeof projectSchema>
export type Assumption = z.infer<typeof assumptionSchema>
export type ScoreEvent = z.infer<typeof scoreEventSchema>
export type Experiment = z.infer<typeof experimentSchema>
export type OstNode = z.infer<typeof ostNodeSchema>
export type Report = z.infer<typeof reportSchema>
export type Decision = z.infer<typeof decisionSchema>
export type Settings = z.infer<typeof settingsSchema>
export type SettingsRow = z.infer<typeof settingsRowSchema>
