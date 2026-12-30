import { z } from 'zod'

/**
 * dc-plugin / 1 契约（L0，纯 zod，无 `@/` 别名）。
 *
 * 这里是插件清单、五类贡献、三张持久化表与问题码的唯一契约来源：
 * `src/plugins/**`（校验/注册表）、`src/services/plugins.ts`、`src/db/**` 都只
 * 依赖本文件，因此不会产生 `db → plugins` 反向边。字段级细节见
 * 《插件框架系统-设计方案》§3.1–3.5。
 */

export const PLUGIN_API_VERSION = 1
export const PLUGIN_PACKAGE_SCHEMA = 'dc-plugin/1'
export const PLUGIN_MAX_BYTES = 256 * 1024

export const PLUGIN_LOCALES = ['zh-Hans', 'zh-Hant', 'en', 'ja', 'ko', 'ru', 'de', 'fr'] as const
export type PluginLocale = (typeof PLUGIN_LOCALES)[number]

export const PROMPT_TASKS = [
  'identify-assumptions',
  'design-experiments',
  'generate-report',
  'summarize-source',
] as const
export type PromptTask = (typeof PROMPT_TASKS)[number]

export const PLUGIN_CAPABILITIES = [
  'ai.prompt',
  'ui.palette',
  'ui.widget',
  'report.template',
  'i18n',
  'storage',
] as const
export type PluginCapability = (typeof PLUGIN_CAPABILITIES)[number]

export const WIDGET_QUERIES = [
  'project.counts',
  'assumptions.byStatus',
  'assumptions.byType',
  'assumptions.topPriority',
  'experiments.byStatus',
  'experiments.outcomes',
  'evidence.coverage',
  'decisions.summary',
  'dashboard.summary',
] as const
export type WidgetQuery = (typeof WIDGET_QUERIES)[number]

export const WIDGET_SLOTS = ['dashboard', 'project.overview'] as const
export type WidgetSlot = (typeof WIDGET_SLOTS)[number]

export const WIDGET_COMPONENTS = [
  'stack',
  'row',
  'text',
  'metric',
  'badge',
  'list',
  'table',
  'progress',
  'divider',
] as const

export const COMMAND_BUILTINS = ['new-assumption', 'export-backup', 'toggle-theme'] as const
export type CommandBuiltin = (typeof COMMAND_BUILTINS)[number]

export const PLUGIN_LIMITS = {
  descriptionMax: 500,
  authorMax: 80,
  licenseMax: 40,
  promptsMax: 20,
  commandsMax: 20,
  reportTemplatesMax: 10,
  panelWidgetsMax: 8,
  reportSectionsMax: 12,
  reportHeadingMax: 80,
  reportHintMax: 200,
  instructionMin: 20,
  instructionMax: 8000,
  copyTextMax: 2000,
  widgetDataMax: 3,
  widgetDepthMax: 4,
  widgetNodesMax: 60,
  widgetRowsMax: 10,
  widgetColumnsMax: 4,
  widgetRowChildrenMax: 3,
  widgetTextMax: 300,
  widgetOrderMax: 999,
  widgetOrderDefault: 100,
  i18nKeysPerLocaleMax: 200,
  i18nValueMax: 600,
  pluginDataValueMaxBytes: 8 * 1024,
  pluginDataPerPluginMaxBytes: 256 * 1024,
  pluginDataGlobalMaxBytes: 2 * 1024 * 1024,
  installedPluginsMax: 30,
} as const

/** 插件 id：小写字母开头，允许 `-` 与数字；`dc-` / `core-` 保留。 */
export const PLUGIN_ID_RE = /^[a-z][a-z0-9-]{1,39}$/
export const PLUGIN_ITEM_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/
export const PLUGIN_SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
export const PLUGIN_DATA_KEY_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/
export const PLUGIN_I18N_KEY_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/
export const PLUGIN_CONFIG_KEY_RE = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/
export const PLUGIN_WIDGET_DATA_KEY_RE = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/

export const PLUGIN_RESERVED_PREFIXES = ['dc-', 'core-'] as const

/** Prompt 模板允许的占位符（宿主按当前 options 替换）。 */
export const PROMPT_PLACEHOLDERS = ['language', 'tone', 'detail'] as const
/** `copy` 命令允许的运行时变量。 */
export const COPY_VARIABLES = ['project.name', 'project.id', 'project.description', 'today'] as const

export const PLUGIN_PROBLEM_CODES = [
  'bom-stripped',
  'manifest-invalid',
  'id-reserved',
  'duplicate-id',
  'version-not-newer',
  'api-unsupported',
  'incompatible',
  'capability-missing',
  'capability-unknown',
  'unsupported-config',
  'placeholder-not-allowed',
  'invalid-command-target',
  'unknown-query',
  'unknown-field',
  'limit-exceeded',
  'apply-failed',
  'storage-quota',
] as const
export type PluginProblemCode = (typeof PLUGIN_PROBLEM_CODES)[number]

export interface PluginProblem {
  pluginId: string
  code: PluginProblemCode
  message: string
  path?: string
  severity: 'error' | 'warning'
}

const semverString = z.string().regex(PLUGIN_SEMVER_RE, '版本号必须是普通 x.y.z（非预发布）')

// ---- 贡献：prompts ----

export const pluginPromptContributionSchema = z.strictObject({
  task: z.enum(PROMPT_TASKS),
  id: z.string().regex(PLUGIN_ITEM_ID_RE),
  version: semverString,
  title: z.string().min(1).max(120),
  description: z.string().max(300).default(''),
  instruction: z.string().min(PLUGIN_LIMITS.instructionMin).max(PLUGIN_LIMITS.instructionMax),
})
export type PluginPromptContribution = z.infer<typeof pluginPromptContributionSchema>

// ---- 贡献：commands ----

export const pluginCommandActionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('navigate'), to: z.string().min(1).max(200) }),
  z.strictObject({ kind: z.literal('builtin'), name: z.enum(COMMAND_BUILTINS) }),
  z.strictObject({ kind: z.literal('copy'), text: z.string().min(1).max(PLUGIN_LIMITS.copyTextMax) }),
])
export type PluginCommandAction = z.infer<typeof pluginCommandActionSchema>

export const pluginCommandContributionSchema = z.strictObject({
  id: z.string().regex(PLUGIN_ITEM_ID_RE),
  title: z.string().min(1).max(120),
  description: z.string().max(200).default(''),
  when: z.enum(['always', 'project']).default('always'),
  action: pluginCommandActionSchema,
})
export type PluginCommandContribution = z.infer<typeof pluginCommandContributionSchema>

// ---- 贡献：reportTemplates ----

export const pluginReportSectionSchema = z.strictObject({
  heading: z.string().min(1).max(PLUGIN_LIMITS.reportHeadingMax),
  hint: z.string().max(PLUGIN_LIMITS.reportHintMax).optional(),
})

export const pluginReportTemplateContributionSchema = z.strictObject({
  id: z.string().regex(PLUGIN_ITEM_ID_RE),
  title: z.string().min(1).max(120),
  description: z.string().max(300).default(''),
  sections: z.array(pluginReportSectionSchema).min(1).max(PLUGIN_LIMITS.reportSectionsMax),
})
export type PluginReportTemplateContribution = z.infer<typeof pluginReportTemplateContributionSchema>

// ---- 贡献：panelWidgets（声明式视图）----

export interface WidgetColumn {
  label: string
  field: string
}

export type WidgetNode =
  | { type: 'stack'; children: WidgetNode[] }
  | { type: 'row'; children: WidgetNode[] }
  | { type: 'text'; text: string }
  | { type: 'metric'; label: string; value: string; hint?: string }
  | { type: 'badge'; label: string; value: string }
  | { type: 'list'; items: string; itemText?: string; empty?: string }
  | { type: 'table'; rows: string; columns: WidgetColumn[] }
  | { type: 'progress'; label: string; value: string; max?: number }
  | { type: 'divider' }

export const widgetNodeSchema: z.ZodType<WidgetNode> = z.lazy(() =>
  z.discriminatedUnion('type', [
    z.strictObject({
      type: z.literal('stack'),
      children: z.array(widgetNodeSchema).min(1).max(PLUGIN_LIMITS.widgetNodesMax),
    }),
    z.strictObject({
      type: z.literal('row'),
      children: z.array(widgetNodeSchema).min(1).max(PLUGIN_LIMITS.widgetRowChildrenMax),
    }),
    z.strictObject({
      type: z.literal('text'),
      text: z.string().min(1).max(PLUGIN_LIMITS.widgetTextMax),
    }),
    z.strictObject({
      type: z.literal('metric'),
      label: z.string().min(1).max(120),
      value: z.string().min(1).max(120),
      hint: z.string().max(200).optional(),
    }),
    z.strictObject({
      type: z.literal('badge'),
      label: z.string().min(1).max(120),
      value: z.string().min(1).max(120),
    }),
    z.strictObject({
      type: z.literal('list'),
      items: z.string().min(1).max(200),
      itemText: z.string().max(300).optional(),
      empty: z.string().max(200).optional(),
    }),
    z.strictObject({
      type: z.literal('table'),
      rows: z.string().min(1).max(200),
      columns: z
        .array(
          z.strictObject({
            label: z.string().min(1).max(80),
            field: z.string().min(1).max(60),
          }),
        )
        .min(1)
        .max(PLUGIN_LIMITS.widgetColumnsMax),
    }),
    z.strictObject({
      type: z.literal('progress'),
      label: z.string().min(1).max(120),
      value: z.string().min(1).max(120),
      max: z.number().positive().optional(),
    }),
    z.strictObject({
      type: z.literal('divider'),
    }),
  ]),
) as z.ZodType<WidgetNode>

export const pluginWidgetDataSchema = z.strictObject({
  key: z.string().regex(PLUGIN_WIDGET_DATA_KEY_RE),
  query: z.string().min(1).max(60),
  params: z
    .strictObject({
      limit: z.number().int().min(1).max(PLUGIN_LIMITS.widgetRowsMax).optional(),
    })
    .default({}),
})
export type PluginWidgetData = z.infer<typeof pluginWidgetDataSchema>

export const pluginWidgetContributionSchema = z.strictObject({
  id: z.string().regex(PLUGIN_ITEM_ID_RE),
  title: z.string().min(1).max(120),
  description: z.string().max(300).default(''),
  slot: z.enum(WIDGET_SLOTS),
  order: z
    .number()
    .int()
    .min(0)
    .max(PLUGIN_LIMITS.widgetOrderMax)
    .default(PLUGIN_LIMITS.widgetOrderDefault),
  data: z.array(pluginWidgetDataSchema).min(1).max(PLUGIN_LIMITS.widgetDataMax),
  view: widgetNodeSchema,
})
export type PluginWidgetContribution = z.infer<typeof pluginWidgetContributionSchema>

// ---- 贡献：i18n ----

const localeEntriesSchema = z.record(
  z.string().regex(PLUGIN_I18N_KEY_RE),
  z.string().max(PLUGIN_LIMITS.i18nValueMax),
)

export const pluginI18nContributionSchema = z
  .object({
    'zh-Hans': localeEntriesSchema.optional(),
    'zh-Hant': localeEntriesSchema.optional(),
    en: localeEntriesSchema.optional(),
    ja: localeEntriesSchema.optional(),
    ko: localeEntriesSchema.optional(),
    ru: localeEntriesSchema.optional(),
    de: localeEntriesSchema.optional(),
    fr: localeEntriesSchema.optional(),
  })
  .strict()
export type PluginI18nContribution = z.infer<typeof pluginI18nContributionSchema>

// ---- 贡献汇总 ----

export const pluginContributesSchema = z.strictObject({
  prompts: z.array(pluginPromptContributionSchema).max(PLUGIN_LIMITS.promptsMax).optional(),
  commands: z.array(pluginCommandContributionSchema).max(PLUGIN_LIMITS.commandsMax).optional(),
  reportTemplates: z
    .array(pluginReportTemplateContributionSchema)
    .max(PLUGIN_LIMITS.reportTemplatesMax)
    .optional(),
  panelWidgets: z
    .array(pluginWidgetContributionSchema)
    .max(PLUGIN_LIMITS.panelWidgetsMax)
    .optional(),
  i18n: pluginI18nContributionSchema.optional(),
})
export type PluginContributes = z.infer<typeof pluginContributesSchema>

// ---- Tier A configSchema（v1 仅内置代码插件可用）----

const configFieldBase = {
  label: z.string().min(1).max(120),
  description: z.string().max(300).optional(),
}

export const pluginConfigFieldSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('string'),
    ...configFieldBase,
    default: z.string().max(2000).optional(),
    maxLength: z.number().int().min(1).max(2000).optional(),
  }),
  z.strictObject({
    type: z.literal('number'),
    ...configFieldBase,
    default: z.number().optional(),
    min: z.number().optional(),
    max: z.number().optional(),
  }),
  z.strictObject({
    type: z.literal('boolean'),
    ...configFieldBase,
    default: z.boolean().optional(),
  }),
  z.strictObject({
    type: z.literal('enum'),
    ...configFieldBase,
    default: z.string().max(200).optional(),
    options: z
      .array(
        z.strictObject({
          value: z.string().min(1).max(100),
          label: z.string().min(1).max(120),
        }),
      )
      .min(1)
      .max(12),
  }),
])
export type PluginConfigField = z.infer<typeof pluginConfigFieldSchema>

export const pluginConfigSchemaSchema = z.record(
  z.string().regex(PLUGIN_CONFIG_KEY_RE),
  pluginConfigFieldSchema,
)

export const pluginConfigValuesSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean()]),
)
export type PluginConfigValues = z.infer<typeof pluginConfigValuesSchema>

/** Tier A 配置校验的独立错误码（不进入 PLUGIN_PROBLEM_CODES 契约）。 */
export const PLUGIN_CONFIG_ERROR_CODES = [
  'stringType',
  'stringTooLong',
  'numberType',
  'numberMin',
  'numberMax',
  'booleanType',
  'enumValue',
  'unknownKey',
  'unknownPlugin',
] as const
export type PluginConfigErrorCode = (typeof PLUGIN_CONFIG_ERROR_CODES)[number]
export type PluginConfigErrorParams = Record<string, string | number>

export class PluginConfigError extends Error {
  readonly code: PluginConfigErrorCode
  readonly key: string
  readonly params: PluginConfigErrorParams

  constructor(
    code: PluginConfigErrorCode,
    message: string,
    opts: { key?: string; params?: PluginConfigErrorParams } = {},
  ) {
    super(message)
    this.name = 'PluginConfigError'
    this.code = code
    this.key = opts.key ?? ''
    this.params = opts.params ?? {}
  }
}

// ---- 清单 ----

export const pluginManifestSchema = z.strictObject({
  $schema: z.literal(PLUGIN_PACKAGE_SCHEMA).optional(),
  id: z.string().regex(PLUGIN_ID_RE),
  name: z.string().min(1).max(60),
  version: semverString,
  apiVersion: z.number().int().min(1),
  minAppVersion: semverString.default('0.2.8'),
  enabledByDefault: z.boolean().default(true),
  description: z.string().max(PLUGIN_LIMITS.descriptionMax).default(''),
  author: z.string().max(PLUGIN_LIMITS.authorMax).default(''),
  license: z.string().max(PLUGIN_LIMITS.licenseMax).default(''),
  homepage: z.url().optional(),
  capabilities: z.array(z.string().min(1).max(40)).max(12).default([]),
  contributes: pluginContributesSchema.default({}),
  configSchema: pluginConfigSchemaSchema.default({}),
  settings: pluginConfigValuesSchema.default({}),
})
export type PluginManifest = z.infer<typeof pluginManifestSchema>

/** 输入形态（默认值可缺省）——给 `definePlugin` 与测试用。 */
export type PluginManifestInput = z.input<typeof pluginManifestSchema>

// ---- 持久化行（三张新表，Dexie v6）----

export const pluginInstallRowSchema = z.strictObject({
  id: z.string(),
  version: z.string(),
  manifest: pluginManifestSchema,
  integrity: z.string(),
  sourceFileName: z.string().max(200).optional(),
  installedAt: z.string(),
  updatedAt: z.string(),
})
export type PluginInstallRow = z.infer<typeof pluginInstallRowSchema>

export const pluginPrefRowSchema = z.strictObject({
  pluginId: z.string(),
  enabled: z.boolean(),
  config: pluginConfigValuesSchema.default({}),
  updatedAt: z.string(),
})
export type PluginPrefRow = z.infer<typeof pluginPrefRowSchema>

export const pluginDataRowSchema = z.strictObject({
  pluginId: z.string(),
  key: z.string().regex(PLUGIN_DATA_KEY_RE),
  value: z.unknown(),
  updatedAt: z.string(),
})
export type PluginDataRow = z.infer<typeof pluginDataRowSchema>

// ---- 供 AI 层消费的插件模板（结构类型，避免 ai → plugins 依赖）----

export interface PluginPromptTemplate {
  pluginId: string
  tplId: string
  version: string
  task: PromptTask
  title: string
  description: string
  /** 原始 instruction（保留占位符），由 builder 在组装时 localize。 */
  instruction: string
}

// ---- 供 UI / 服务消费的运行时视图类型（纯结构，避免 ui → plugins/registry 依赖）----

export type PluginTier = 'builtin' | 'declarative'
export type PluginRuntimeStatus = 'active' | 'disabled' | 'incompatible'

export interface PluginContributionCounts {
  prompts: number
  commands: number
  reportTemplates: number
  panelWidgets: number
  i18nKeys: number
}

/** 内核已合并的贡献（manifest 声明 + 内置代码注册），保留 `$key` 原文。 */
export interface PluginContributions {
  prompts: PluginPromptContribution[]
  commands: PluginCommandContribution[]
  reportTemplates: PluginReportTemplateContribution[]
  panelWidgets: PluginWidgetContribution[]
}

export interface PluginRuntimeInfo {
  id: string
  version: string
  name: string
  description: string
  author: string
  license: string
  homepage?: string
  tier: PluginTier
  enabled: boolean
  compatible: boolean
  status: PluginRuntimeStatus
  manifest: PluginManifest
  integrity: string
  sourceFileName?: string
  installedAt?: string
  updatedAt?: string
  contributionCounts: PluginContributionCounts
  /** 插件声明的全部贡献（含停用/不兼容；用于插件页计数与历史标题查询）。 */
  contributions: PluginContributions
  /** 仅 `status === 'active'` 时携带贡献；UI 消费唯一入口，不再自行过滤 status。 */
  activeContributions: PluginContributions
}

export interface PluginRegistrySnapshot {
  initialized: boolean
  plugins: PluginRuntimeInfo[]
  /** 运行时问题（如 Tier A `apply` 失败）：插件页直接展示，不静默降级。 */
  problems: PluginProblem[]
}

export interface ResolvedPluginCommand {
  ref: string
  pluginId: string
  pluginName: string
  contribution: PluginCommandContribution
  title: string
  description: string
}

export interface ResolvedReportTemplate {
  ref: string
  pluginId: string
  pluginName: string
  title: string
  description: string
  sections: { heading: string; hint?: string }[]
}

export interface ResolvedWidget {
  ref: string
  pluginId: string
  pluginName: string
  contribution: PluginWidgetContribution
  title: string
  description: string
}

export const pluginProblemSchema = z.object({
  pluginId: z.string(),
  code: z.enum(PLUGIN_PROBLEM_CODES),
  message: z.string(),
  path: z.string().optional(),
  severity: z.enum(['error', 'warning']),
})
