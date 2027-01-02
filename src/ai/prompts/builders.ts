import { getBaseDictionary, getLocale, type Locale } from '@/lib/i18n'
import { truncate } from '@/lib/text'
import {
  DESIGN_EXPERIMENTS_PROMPT_V4,
  EXTRACT_SOURCE_PROMPT,
  SUMMARIZE_SOURCE_PROMPT,
  GENERATE_REPORT_PROMPT,
  IDENTIFY_ASSUMPTIONS_PROMPT,
  getPrompt,
} from './index'
import {
  DEFAULT_PROMPT_OPTIONS,
  detailFragment,
  toneFragment,
  type PromptOptions,
  type PromptOptionValues,
} from './options'
import { hostOutputContract } from './output-contract'
import type { PluginPromptTemplate, PromptTask } from '@/schemas/plugin'

/**
 * Prompt builder（Prompt Relay 需求「模板三共享」）：BYOK 与 Relay 共用同一
 * 份 instruction——BYOK 把 instruction 作为 system、inputBlock 作为 user 消息；
 * Relay 把 relayText（指令 + 输入数据 + few-shot 示例）整段交给用户复制。
 * 注册表保持版本化（registerPrompt），builder 只做组装不改指令源。
 */

export interface PromptBundle {
  id: string
  version: string
  /** BYOK system instruction — 与 relayText 共享同一指令核心。 */
  instruction: string
  /** 任务输入数据块（BYOK 的 user 消息 / relayText 的内联部分）。 */
  inputBlock: string
  /** Relay 全文：指令 + 输入数据 + 输出规则 + few-shot 示例。 */
  relayText: string
  /** Effective options, recorded in the usage ledger for reproducibility. */
  options: PromptOptionValues
}

const OUTPUT_RULE = '只输出一个 JSON 对象，不要任何解释、Markdown 代码块或额外文本。'

/**
 * Prompt 语言名（模型比英文名更可靠地遵循带母语括注的指令）。
 * 只影响 P1.1.0 模板里的 {{language}}；few-shot 示例仍为中文，
 * 它只承担"字段格式示范"，本轮不翻译。
 */
const PROMPT_LANGUAGES: Record<Locale, string> = {
  'zh-Hans': 'Simplified Chinese (简体中文)',
  'zh-Hant': 'Traditional Chinese (繁體中文)',
  en: 'English',
  ja: 'Japanese (日本語)',
  ko: 'Korean (한국어)',
  ru: 'Russian (Русский)',
  de: 'German (Deutsch)',
  fr: 'French (Français)',
}

/** 模板里的 {{language}}/{{tone}}/{{detail}} 在组装时解析，不在注册表里固化——版本仍需可复现。 */
function localize(template: string, options: PromptOptions): string {
  return template
    .replaceAll('{{language}}', PROMPT_LANGUAGES[getLocale()])
    .replaceAll('{{tone}}', toneFragment(options.tone))
    .replaceAll('{{detail}}', detailFragment(options.detail))
}

function optionValues(options: PromptOptions): PromptOptionValues {
  return { tone: options.tone, detail: options.detail, language: getLocale() }
}

function composeRelayText(instruction: string, inputBlock: string, example: string): string {
  return [
    instruction,
    '',
    '## 待处理输入',
    inputBlock,
    '',
    '## 输出示例（仅示意格式，数值仅供参照）',
    example,
    '',
    `## 最后强调\n${OUTPUT_RULE}`,
  ].join('\n')
}

interface ResolvedInstruction {
  id: string
  version: string
  instruction: string
}

/**
 * 模板三共享 + 插件模板：插件模板路径的最终 instruction = localize(模板) + 宿主输出契约；
 * 模板无法改写/移除契约（网关在 ai:before-run 之后还会强制校验）。内置路径与现状逐字节一致。
 */
function resolveInstruction(
  task: PromptTask,
  builtin: { id: string; version: string; template: string },
  options: PromptOptions,
  template?: PluginPromptTemplate,
): ResolvedInstruction {
  if (!template) {
    return {
      id: builtin.id,
      version: builtin.version,
      instruction: localize(builtin.template, options),
    }
  }
  return {
    id: `plugin:${template.pluginId}:${template.tplId}`,
    version: template.version,
    instruction: `${localize(template.instruction, options)}\n\n${hostOutputContract(task)}`,
  }
}

export interface IdentifyPromptInput {
  projectName?: string
  context: string
}

export function buildIdentifyPrompt(
  input: IdentifyPromptInput,
  options: PromptOptions = DEFAULT_PROMPT_OPTIONS,
  template?: PluginPromptTemplate,
): PromptBundle {
  const resolved = resolveInstruction(
    'identify-assumptions',
    IDENTIFY_ASSUMPTIONS_PROMPT,
    options,
    template,
  )
  const instruction = resolved.instruction
  const parts: string[] = []
  if (input.projectName) parts.push(`项目名称：${input.projectName}`)
  parts.push(`项目背景与想法：\n${input.context.trim().slice(0, 8000)}`)
  const inputBlock = parts.join('\n\n')
  return {
    id: resolved.id,
    version: resolved.version,
    instruction,
    inputBlock,
    relayText: composeRelayText(
      instruction,
      inputBlock,
      '{"assumptions":[{"statement":"自由职业者愿意为自动报税整理支付每月 10 元","type":"value","rationale":"付费意愿未经验证","suggestedImpact":4,"suggestedRisk":4}]}',
    ),
    options: optionValues(options),
  }
}

export interface ExperimentPromptAssumption {
  statement: string
  type: string
  impact: number
  risk: number
  confidence: number | null
}

export interface ExperimentPromptInput {
  projectName?: string
  assumption: ExperimentPromptAssumption
  context?: string
}

export function buildExperimentPrompt(
  input: ExperimentPromptInput,
  options: PromptOptions = DEFAULT_PROMPT_OPTIONS,
  template?: PluginPromptTemplate,
): PromptBundle {
  const resolved = resolveInstruction(
    'design-experiments',
    getPrompt(DESIGN_EXPERIMENTS_PROMPT_V4.id, DESIGN_EXPERIMENTS_PROMPT_V4.version),
    options,
    template,
  )
  const instruction = resolved.instruction
  const a = input.assumption
  const lines = [
    `假设陈述：${a.statement}`,
    `风险类别：${a.type}（${getBaseDictionary()[`assumption.type.${a.type}`] ?? a.type}）`,
    `影响 ${a.impact} / 风险 ${a.risk} / 信心 ${a.confidence === null ? '未评估' : `${Math.round(a.confidence * 100)}%`}`,
  ]
  const parts = []
  if (input.projectName) parts.push(`项目名称：${input.projectName}`)
  parts.push(`## 待验证假设\n${lines.join('\n')}`)
  if (input.context?.trim()) parts.push(`## 补充背景\n${input.context.trim().slice(0, 4000)}`)
  const inputBlock = parts.join('\n\n')
  return {
    id: resolved.id,
    version: resolved.version,
    instruction,
    inputBlock,
    relayText: composeRelayText(
      instruction,
      inputBlock,
      '{"experiments":[{"hypothesis":"若提供一键导入模板，则 60% 以上用户能在 5 分钟内完成首次导入","method":"假门测试：引导页放置「一键导入」入口，运行 7 天记录展示与点击","successCriteria":"入口点击率 ≥ 25%","ifSupported":"进入可用性测试，把入口并入首次引导","ifRefuted":"停掉入口改造，改为验证付费意愿"}]}',
    ),
    options: optionValues(options),
  }
}

export interface ReportPromptInput {
  projectName?: string
  /** buildReportContext 的聚合产物（builder 只负责截断，不负责聚合）。 */
  context: string
}

export function buildReportPrompt(
  input: ReportPromptInput,
  options: PromptOptions = DEFAULT_PROMPT_OPTIONS,
  template?: PluginPromptTemplate,
): PromptBundle {
  const resolved = resolveInstruction(
    'generate-report',
    getPrompt(GENERATE_REPORT_PROMPT.id, GENERATE_REPORT_PROMPT.version),
    options,
    template,
  )
  const instruction = resolved.instruction
  const parts: string[] = []
  if (input.projectName) parts.push(`项目名称：${input.projectName}`)
  parts.push(`## 项目发现数据\n${input.context.trim().slice(0, 8000)}`)
  const inputBlock = parts.join('\n\n')
  return {
    id: resolved.id,
    version: resolved.version,
    instruction,
    inputBlock,
    relayText: composeRelayText(
      instruction,
      inputBlock,
      '{"title":"宠物鲜食外卖 · 发现报告","sections":["背景","假设优先级","结论与下一步"],"content":"## 背景\\n面向城市养宠家庭的鲜食外卖订阅……\\n## 假设优先级\\n- 付费意愿（价值，优先分 20.0）……\\n## 结论与下一步\\n价值假设仍是最大缺口……"}',
    ),
    options: optionValues(options),
  }
}

/**
 * 资料摘要的输入：标题 + 原文。原文截断在 12000 字符，
 * 超出部分不是「压缩」，而是明确丢弃——摘要只对给定部分负责。
 */
export const SUMMARY_EXCERPT_LIMIT = 12000

export function buildSourceSummaryPrompt(
  input: { title: string; url?: string; excerpt: string },
  options: PromptOptions = DEFAULT_PROMPT_OPTIONS,
  template?: PluginPromptTemplate,
): PromptBundle {
  const resolved = resolveInstruction(
    'summarize-source',
    getPrompt(SUMMARIZE_SOURCE_PROMPT.id, SUMMARIZE_SOURCE_PROMPT.version),
    options,
    template,
  )
  const instruction = resolved.instruction
  const parts = [`## 资料标题\n${input.title}`]
  if (input.url?.trim()) parts.push(`## 出处\n${input.url.trim()}`)
  parts.push(`## 原文\n${input.excerpt.slice(0, SUMMARY_EXCERPT_LIMIT)}`)
  return {
    id: resolved.id,
    version: resolved.version,
    instruction,
    inputBlock: parts.join('\n\n'),
    relayText: composeRelayText(
      instruction,
      parts.join('\n\n'),
      '{"summary":"这段访谈说明用户愿意付费，但对价格敏感。","points":[{"text":"可接受价格上限约 330 元","quote":"超过 330 我就不会续了"}]}',
    ),
    options: optionValues(options),
  }
}

/**
 * 素材提炼的输入：一条素材原文 + 项目上下文 + 去重参考清单。
 * 每段都有截断上限——素材最长可到 2 万字，直接塞进 Prompt 会挤爆预算；
 * 超出部分是明确丢弃（与摘要的 SUMMARY_EXCERPT_LIMIT 同一口径）。
 */
export const EXTRACT_EXCERPT_LIMIT = 8000
export const EXTRACT_EXISTING_MAX = 40
export const EXTRACT_EXISTING_TEXT_LIMIT = 120
export const EXTRACT_DESCRIPTION_LIMIT = 1200

export interface ExtractSourcePromptInput {
  projectName?: string
  projectDescription?: string
  source: { title: string; url?: string; excerpt: string }
  /** 项目已有机会标题：作为去重参考写进输入，不要求在素材里出现。 */
  existingOpportunityTitles?: readonly string[]
  /** 项目已有假设陈述：同上。 */
  existingAssumptionStatements?: readonly string[]
}

function bulletList(items: readonly string[] | undefined): string {
  const lines = (items ?? [])
    .map((text) => text.trim())
    .filter(Boolean)
    .slice(0, EXTRACT_EXISTING_MAX)
    .map((text) => `- ${truncate(text, EXTRACT_EXISTING_TEXT_LIMIT)}`)
  return lines.length > 0 ? lines.join('\n') : '（暂无）'
}

export function buildExtractSourcePrompt(
  input: ExtractSourcePromptInput,
  options: PromptOptions = DEFAULT_PROMPT_OPTIONS,
  template?: PluginPromptTemplate,
): PromptBundle {
  const resolved = resolveInstruction('extract-source', EXTRACT_SOURCE_PROMPT, options, template)
  const instruction = resolved.instruction
  const parts: string[] = []
  if (input.projectName) parts.push(`项目名称：${input.projectName}`)
  if (input.projectDescription?.trim()) {
    parts.push(`## 项目背景\n${input.projectDescription.trim().slice(0, EXTRACT_DESCRIPTION_LIMIT)}`)
  }
  const sourceParts = [`## 素材标题\n${input.source.title}`]
  if (input.source.url?.trim()) sourceParts.push(`## 素材出处\n${input.source.url.trim()}`)
  sourceParts.push(`## 素材原文\n${input.source.excerpt.trim().slice(0, EXTRACT_EXCERPT_LIMIT)}`)
  parts.push(sourceParts.join('\n\n'))
  parts.push(`## 项目已有机会标题（去重参考）\n${bulletList(input.existingOpportunityTitles)}`)
  parts.push(`## 项目已有假设陈述（去重参考）\n${bulletList(input.existingAssumptionStatements)}`)
  const inputBlock = parts.join('\n\n')
  return {
    id: resolved.id,
    version: resolved.version,
    instruction,
    inputBlock,
    relayText: composeRelayText(
      instruction,
      inputBlock,
      '{"opportunities":[{"title":"想喂鲜食但没时间每周备餐"}],"assumptions":[{"statement":"养宠家庭愿意为按周配送的鲜食支付每月 300 元","type":"value","impact":4,"risk":4}]}',
    ),
    options: optionValues(options),
  }
}
