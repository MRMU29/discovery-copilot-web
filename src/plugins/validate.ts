import { translate } from '@/lib/i18n'
import { PROJECT_SECTIONS } from '@/lib/routes'
import { compareSemver, satisfiesMinApp } from '@/plugins/semver'
import {
  COPY_VARIABLES,
  PLUGIN_API_VERSION,
  PLUGIN_CAPABILITIES,
  PLUGIN_LIMITS,
  PLUGIN_MAX_BYTES,
  PLUGIN_RESERVED_PREFIXES,
  PROMPT_PLACEHOLDERS,
  WIDGET_QUERIES,
  pluginManifestSchema,
  type PluginManifest,
  type PluginProblem,
  type PluginProblemCode,
  type PluginWidgetContribution,
  type WidgetNode,
  type WidgetQuery,
} from '@/schemas/plugin'

/**
 * `.dcplugin` 校验入口：zod strict → 语义 lint → 兼容/冲突检查。
 * **永不抛错**：任何输入都返回 `{ ok, manifest?, problems }`；`ok` 只由
 * error 级问题决定，warning（BOM、incompatible）不阻断安装。
 */

export interface ValidatePluginContext {
  appVersion: string
  bundledIds: readonly string[]
  installed: readonly { id: string; version: string }[]
  source?: string
  /** `bundled` 为内置代码插件（允许 configSchema/settings）；默认声明式。 */
  tier?: 'declarative' | 'bundled'
}

export interface ValidatePluginResult {
  ok: boolean
  manifest?: PluginManifest
  problems: PluginProblem[]
}

/** 构造一条校验问题（pluginId 可为空串，等清单解析成功后再回填）；registry 也复用它。 */
export function buildProblem(
  pluginId: string,
  code: PluginProblemCode,
  message: string,
  severity: PluginProblem['severity'] = 'error',
  path?: string,
): PluginProblem {
  return path === undefined ? { pluginId, code, message, severity } : { pluginId, code, message, path, severity }
}

// ---- 声明式小组件的只读数据形状（校验 `{{path}}` 与表格列字段用）----

interface ShapeObject {
  kind: 'object'
  fields: Record<string, Shape>
}
interface ShapeArray {
  kind: 'array'
  item: Shape
}
interface ShapePrimitive {
  kind: 'primitive'
}
type Shape = ShapeObject | ShapeArray | ShapePrimitive

const PRIM: ShapePrimitive = { kind: 'primitive' }
const obj = (fields: Record<string, Shape>): ShapeObject => ({ kind: 'object', fields })
const arr = (item: Shape): ShapeArray => ({ kind: 'array', item })

export const WIDGET_QUERY_SHAPES: Record<WidgetQuery, Shape> = {
  'project.counts': obj({
    assumptions: PRIM,
    openAssumptions: PRIM,
    testingAssumptions: PRIM,
    validatedAssumptions: PRIM,
    invalidatedAssumptions: PRIM,
    experiments: PRIM,
    decisions: PRIM,
    ostNodes: PRIM,
    reports: PRIM,
  }),
  'assumptions.byStatus': arr(obj({ status: PRIM, count: PRIM })),
  'assumptions.byType': arr(obj({ type: PRIM, count: PRIM })),
  'assumptions.topPriority': arr(
    obj({
      id: PRIM,
      statement: PRIM,
      type: PRIM,
      impact: PRIM,
      risk: PRIM,
      confidence: PRIM,
      priorityScore: PRIM,
      status: PRIM,
    }),
  ),
  'experiments.byStatus': arr(obj({ status: PRIM, count: PRIM })),
  'experiments.outcomes': obj({
    supported: PRIM,
    refuted: PRIM,
    inconclusive: PRIM,
    unlabeled: PRIM,
  }),
  'evidence.coverage': obj({
    total: PRIM,
    labeled: PRIM,
    ratio: PRIM,
    byType: arr(obj({ type: PRIM, count: PRIM })),
    byStrength: arr(obj({ strength: PRIM, count: PRIM })),
  }),
  'decisions.summary': obj({
    total: PRIM,
    active: PRIM,
    superseded: PRIM,
    recent: arr(obj({ id: PRIM, statement: PRIM, decidedAt: PRIM })),
  }),
  'dashboard.summary': obj({
    projects: PRIM,
    activeProjects: PRIM,
    assumptions: PRIM,
    openAssumptions: PRIM,
    experimentsRunning: PRIM,
    staleExperiments: PRIM,
  }),
}

function isWidgetQuery(value: string): value is WidgetQuery {
  return (WIDGET_QUERIES as readonly string[]).includes(value)
}

/** 沿字段路径解析形状；数组上取字段等价于取其行元素字段；未知路径返回 null。 */
export function resolveWidgetShape(shape: Shape, segments: string[]): Shape | null {
  let current: Shape = shape
  let index = 0
  let guard = 0
  while (index < segments.length) {
    guard += 1
    if (guard > 16) return null
    const segment = segments[index]
    if (current.kind === 'object') {
      const next = current.fields[segment]
      if (!next) return null
      current = next
      index += 1
      continue
    }
    if (current.kind === 'array') {
      current = current.item
      continue
    }
    return null
  }
  return current
}

interface PlaceholderRef {
  name: string
}

function extractPlaceholders(text: string): PlaceholderRef[] {
  const found: PlaceholderRef[] = []
  for (const match of text.matchAll(/\{\{([^{}]*)\}\}/g)) {
    found.push({ name: match[1] ?? '' })
  }
  return found
}

function validateWidgetView(
  pluginId: string,
  widgetIndex: number,
  widget: PluginWidgetContribution,
  problems: PluginProblem[],
): void {
  const basePath = `contributes.panelWidgets[${widgetIndex}]`
  const aliasMap = new Map<string, WidgetQuery>()
  widget.data.forEach((entry, dataIndex) => {
    if (aliasMap.has(entry.key)) {
      problems.push(
        buildProblem(
          pluginId,
          'duplicate-id',
          translate('errors.plugins.validate.widgetAliasDuplicate', { key: entry.key }),
          'error',
          `${basePath}.data[${dataIndex}].key`,
        ),
      )
    }
    if (!isWidgetQuery(entry.query)) {
      problems.push(
        buildProblem(
          pluginId,
          'unknown-query',
          translate('errors.plugins.validate.widgetUnknownQuery', { query: entry.query }),
          'error',
          `${basePath}.data[${dataIndex}].query`,
        ),
      )
      return
    }
    aliasMap.set(entry.key, entry.query)
  })

  let nodeCount = 0
  let depthExceeded = false
  let countExceeded = false

  const resolveExpression = (
    name: string,
    atPath: string,
    mode: 'scalar' | 'array',
    rowShape: Shape | null,
  ): Shape | null => {
    const trimmed = name.trim()
    if (!trimmed) {
      problems.push(buildProblem(pluginId, 'unknown-field', translate('errors.plugins.validate.widgetEmptyRef'), 'error', atPath))
      return null
    }
    const segments = trimmed.split('.')
    if (segments.some((s) => s.length === 0)) {
      problems.push(
        buildProblem(
          pluginId,
          'unknown-field',
          translate('errors.plugins.validate.widgetInvalidRef', { ref: `{{${name}}}` }),
          'error',
          atPath,
        ),
      )
      return null
    }
    if (segments[0] === 'row') {
      if (mode !== 'scalar' || !rowShape) {
        problems.push(
          buildProblem(
            pluginId,
            'unknown-field',
            translate('errors.plugins.validate.widgetRowOutsideList', { ref: `{{${name}}}` }),
            'error',
            atPath,
          ),
        )
        return null
      }
      const fieldSegs = segments.slice(1)
      if (fieldSegs.length === 0) {
        problems.push(
          buildProblem(
            pluginId,
            'unknown-field',
            translate('errors.plugins.validate.widgetRowMissingField', { ref: `{{${name}}}` }),
            'error',
            atPath,
          ),
        )
        return null
      }
      const resolved = resolveWidgetShape(rowShape, fieldSegs)
      if (!resolved || resolved.kind !== 'primitive') {
        problems.push(
          buildProblem(
            pluginId,
            'unknown-field',
            translate('errors.plugins.validate.widgetRowUnknownField', { ref: `{{${name}}}` }),
            'error',
            atPath,
          ),
        )
        return null
      }
      return resolved
    }
    const dataKey = segments[0]
    const query = aliasMap.get(dataKey)
    if (!query) {
      problems.push(
        buildProblem(
          pluginId,
          'unknown-field',
          translate('errors.plugins.validate.widgetUnknownAlias', { ref: `{{${dataKey}}}` }),
          'error',
          atPath,
        ),
      )
      return null
    }
    const resolved = resolveWidgetShape(WIDGET_QUERY_SHAPES[query], segments.slice(1))
    if (!resolved) {
      problems.push(
        buildProblem(
          pluginId,
          'unknown-field',
          translate('errors.plugins.validate.widgetUnknownFieldPath', { query, ref: `{{${name}}}` }),
          'error',
          atPath,
        ),
      )
      return null
    }
    if (mode === 'array') {
      if (resolved.kind !== 'array') {
        problems.push(
          buildProblem(
            pluginId,
            'unknown-field',
            translate('errors.plugins.validate.widgetArrayRequired', { ref: `{{${name}}}` }),
            'error',
            atPath,
          ),
        )
        return null
      }
      return resolved
    }
    if (resolved.kind !== 'primitive') {
      problems.push(
        buildProblem(
          pluginId,
          'unknown-field',
          translate('errors.plugins.validate.widgetScalarRequired', { ref: `{{${name}}}` }),
          'error',
          atPath,
        ),
      )
      return null
    }
    return resolved
  }

  const validateTextInterpolation = (
    text: string,
    atPath: string,
    mode: 'scalar' | 'array',
    rowShape: Shape | null,
    requireSingle = false,
  ): Shape | null => {
    const placeholders = extractPlaceholders(text)
    if (requireSingle) {
      const trimmed = text.trim()
      const match = /^\{\{([^{}]*)\}\}$/.exec(trimmed)
      if (!match) {
        problems.push(
          buildProblem(
            pluginId,
            'unknown-field',
            translate('errors.plugins.validate.widgetSingleRefRequired', { text }),
            'error',
            atPath,
          ),
        )
        return null
      }
      if (placeholders.length !== 1) return null
      return resolveExpression(match[1] ?? '', atPath, mode, rowShape)
    }
    let last: Shape | null = null
    for (const placeholder of placeholders) {
      last = resolveExpression(placeholder.name, atPath, 'scalar', rowShape)
    }
    return last
  }

  const walk = (node: WidgetNode, nodePath: string, depth: number, rowShape: Shape | null): void => {
    nodeCount += 1
    if (nodeCount > PLUGIN_LIMITS.widgetNodesMax && !countExceeded) {
      countExceeded = true
      problems.push(
        buildProblem(
          pluginId,
          'limit-exceeded',
          translate('errors.plugins.validate.widgetNodesLimit', { max: PLUGIN_LIMITS.widgetNodesMax }),
          'error',
          `${basePath}.view`,
        ),
      )
    }
    if (depth > PLUGIN_LIMITS.widgetDepthMax && !depthExceeded) {
      depthExceeded = true
      problems.push(
        buildProblem(
          pluginId,
          'limit-exceeded',
          translate('errors.plugins.validate.widgetDepthLimit', { max: PLUGIN_LIMITS.widgetDepthMax }),
          'error',
          nodePath,
        ),
      )
    }
    switch (node.type) {
      case 'stack':
      case 'row':
        node.children.forEach((child, index) => walk(child, `${nodePath}.children[${index}]`, depth + 1, rowShape))
        return
      case 'text':
        validateTextInterpolation(node.text, `${nodePath}.text`, 'scalar', rowShape)
        return
      case 'metric':
        validateTextInterpolation(node.label, `${nodePath}.label`, 'scalar', rowShape)
        validateTextInterpolation(node.value, `${nodePath}.value`, 'scalar', rowShape)
        if (node.hint !== undefined) {
          validateTextInterpolation(node.hint, `${nodePath}.hint`, 'scalar', rowShape)
        }
        return
      case 'badge':
        validateTextInterpolation(node.label, `${nodePath}.label`, 'scalar', rowShape)
        validateTextInterpolation(node.value, `${nodePath}.value`, 'scalar', rowShape)
        return
      case 'progress':
        validateTextInterpolation(node.label, `${nodePath}.label`, 'scalar', rowShape)
        validateTextInterpolation(node.value, `${nodePath}.value`, 'scalar', rowShape)
        return
      case 'list': {
        const rows = validateTextInterpolation(node.items, `${nodePath}.items`, 'array', rowShape, true)
        const itemShape = rows && rows.kind === 'array' ? rows.item : null
        if (node.itemText !== undefined) {
          validateTextInterpolation(node.itemText, `${nodePath}.itemText`, 'scalar', itemShape)
        }
        return
      }
      case 'table': {
        const rows = validateTextInterpolation(node.rows, `${nodePath}.rows`, 'array', rowShape, true)
        if (!rows) return
        if (rows.kind !== 'array' || rows.item.kind !== 'object') {
          problems.push(
            buildProblem(
              pluginId,
              'unknown-field',
              translate('errors.plugins.validate.widgetTableRowsObject'),
              'error',
              `${nodePath}.rows`,
            ),
          )
          return
        }
        const rowFields = rows.item.fields
        node.columns.forEach((column, index) => {
          if (!Object.prototype.hasOwnProperty.call(rowFields, column.field)) {
            problems.push(
              buildProblem(
                pluginId,
                'unknown-field',
                translate('errors.plugins.validate.widgetTableUnknownColumn', { field: column.field }),
                'error',
                `${nodePath}.columns[${index}].field`,
              ),
            )
          }
        })
        return
      }
      case 'divider':
        return
    }
  }

  walk(widget.view, `${basePath}.view`, 1, null)
}

const SETTINGS_TARGET_RE = /^\/settings\/[a-z][a-z0-9-]*$/
const PROJECT_TARGET_RE = new RegExp(
  `^/project/\\{\\{projectId\\}\\}/(${PROJECT_SECTIONS.join('|')})$`,
)

/** 同一插件内同类贡献的 id 去重：重复时追加 `duplicate-id` 并返回检查器，供各列表在循环开头调用。 */
function duplicateIdFlagger(
  pluginId: string,
  labelKey: string,
  section: string,
  problems: PluginProblem[],
): (item: { id: string }, index: number) => void {
  const seen = new Set<string>()
  return (item, index) => {
    if (seen.has(item.id)) {
      problems.push(
        buildProblem(
          pluginId,
          'duplicate-id',
          translate('errors.plugins.validate.duplicateId', {
            label: translate(labelKey),
            id: item.id,
          }),
          'error',
          `contributes.${section}[${index}].id`,
        ),
      )
    }
    seen.add(item.id)
  }
}

function isValidNavigateTarget(to: string): boolean {
  return SETTINGS_TARGET_RE.test(to) || PROJECT_TARGET_RE.test(to)
}

function semanticLint(
  manifest: PluginManifest,
  ctx: ValidatePluginContext,
  problems: PluginProblem[],
): void {
  const pluginId = manifest.id
  const tier = ctx.tier ?? 'declarative'

  // API 版本：当前只接受 1（更高的版本走 api-unsupported 而不是 manifest-invalid）
  if (manifest.apiVersion > PLUGIN_API_VERSION) {
    problems.push(
      buildProblem(
        pluginId,
        'api-unsupported',
        translate('errors.plugins.validate.apiVersionUnsupported', {
          requested: manifest.apiVersion,
          supported: PLUGIN_API_VERSION,
        }),
        'error',
        'apiVersion',
      ),
    )
  }

  // 保留前缀 & 与内置插件撞 id
  if (PLUGIN_RESERVED_PREFIXES.some((prefix) => manifest.id.startsWith(prefix))) {
    problems.push(
      buildProblem(
        pluginId,
        'id-reserved',
        translate('errors.plugins.validate.idReserved', { id: manifest.id }),
        'error',
        'id',
      ),
    )
  }
  if (ctx.bundledIds.includes(manifest.id)) {
    problems.push(
      buildProblem(
        pluginId,
        'duplicate-id',
        translate('errors.plugins.validate.idBundledConflict', { id: manifest.id }),
        'error',
        'id',
      ),
    )
  }

  // 升级：同 id 已安装版本必须严格更低
  const existing = ctx.installed.find((row) => row.id === manifest.id)
  if (existing && compareSemver(manifest.version, existing.version) <= 0) {
    problems.push(
      buildProblem(
        pluginId,
        'version-not-newer',
        translate('errors.plugins.validate.versionNotNewer', {
          id: manifest.id,
          existing: existing.version,
          received: manifest.version,
        }),
        'error',
        'version',
      ),
    )
  }

  // 应用版本兼容：可安装但状态 incompatible，不激活贡献（warning，不阻断安装）
  if (!satisfiesMinApp(manifest.minAppVersion, ctx.appVersion)) {
    problems.push(
      buildProblem(
        pluginId,
        'incompatible',
        translate('errors.plugins.validate.minAppIncompatible', {
          required: manifest.minAppVersion,
          current: ctx.appVersion,
        }),
        'warning',
        'minAppVersion',
      ),
    )
  }

  // capabilities 白名单
  manifest.capabilities.forEach((capability, index) => {
    if (!(PLUGIN_CAPABILITIES as readonly string[]).includes(capability)) {
      problems.push(
        buildProblem(
          pluginId,
          'capability-unknown',
          translate('errors.plugins.validate.capabilityUnknown', { capability }),
          'error',
          `capabilities[${index}]`,
        ),
      )
    }
  })

  const contributes = manifest.contributes
  const prompts = contributes.prompts ?? []
  const commands = contributes.commands ?? []
  const reportTemplates = contributes.reportTemplates ?? []
  const panelWidgets = contributes.panelWidgets ?? []

  // 声明式包不允许 configSchema / settings
  if (
    tier === 'declarative' &&
    (Object.keys(manifest.configSchema).length > 0 || Object.keys(manifest.settings).length > 0)
  ) {
    problems.push(
      buildProblem(
        pluginId,
        'unsupported-config',
        translate('errors.plugins.validate.unsupportedConfig'),
        'error',
        'configSchema',
      ),
    )
  }

  // capabilities 与 contributes 的一致性
  const capabilities = new Set<string>(manifest.capabilities)
  const requireCapability = (present: boolean, capability: string, path: string): void => {
    if (present && !capabilities.has(capability)) {
      problems.push(
        buildProblem(
          pluginId,
          'capability-missing',
          translate('errors.plugins.validate.capabilityMissing', { capability }),
          'error',
          path,
        ),
      )
    }
  }
  requireCapability(prompts.length > 0, 'ai.prompt', 'capabilities')
  requireCapability(commands.length > 0, 'ui.palette', 'capabilities')
  requireCapability(panelWidgets.length > 0, 'ui.widget', 'capabilities')
  requireCapability(reportTemplates.length > 0, 'report.template', 'capabilities')
  const i18n = contributes.i18n
  const i18nLocaleKeys = i18n
    ? Object.entries(i18n).filter(([, entries]) => entries && Object.keys(entries).length > 0)
    : []
  requireCapability(i18nLocaleKeys.length > 0, 'i18n', 'capabilities')

  // 贡献 id 重复（同一插件内）
  const flagPromptDuplicate = duplicateIdFlagger(pluginId, 'errors.plugins.label.prompts', 'prompts', problems)
  prompts.forEach((prompt, index) => {
    flagPromptDuplicate(prompt, index)
    for (const placeholder of extractPlaceholders(prompt.instruction)) {
      const name = placeholder.name.trim()
      if (!(PROMPT_PLACEHOLDERS as readonly string[]).includes(name)) {
        problems.push(
          buildProblem(
            pluginId,
            'placeholder-not-allowed',
            translate('errors.plugins.validate.promptPlaceholderNotAllowed', {
              allowed: '{{language}} / {{tone}} / {{detail}}',
              ref: `{{${placeholder.name}}}`,
            }),
            'error',
            `contributes.prompts[${index}].instruction`,
          ),
        )
      }
    }
  })

  const flagCommandDuplicate = duplicateIdFlagger(pluginId, 'errors.plugins.label.commands', 'commands', problems)
  commands.forEach((command, index) => {
    flagCommandDuplicate(command, index)
    if (command.action.kind === 'navigate' && !isValidNavigateTarget(command.action.to)) {
      problems.push(
        buildProblem(
          pluginId,
          'invalid-command-target',
          translate('errors.plugins.validate.commandTargetNotAllowed', { target: command.action.to }),
          'error',
          `contributes.commands[${index}].action.to`,
        ),
      )
    }
    if (command.action.kind === 'copy') {
      for (const placeholder of extractPlaceholders(command.action.text)) {
        if (!(COPY_VARIABLES as readonly string[]).includes(placeholder.name)) {
          problems.push(
            buildProblem(
              pluginId,
              'placeholder-not-allowed',
              translate('errors.plugins.validate.copyPlaceholderNotAllowed', {
                allowed:
                  '{{project.name}} / {{project.id}} / {{project.description}} / {{today}}',
                ref: `{{${placeholder.name}}}`,
              }),
              'error',
              `contributes.commands[${index}].action.text`,
            ),
          )
        }
      }
    }
  })

  reportTemplates.forEach(
    duplicateIdFlagger(pluginId, 'errors.plugins.label.reportTemplates', 'reportTemplates', problems),
  )

  const flagWidgetDuplicate = duplicateIdFlagger(
    pluginId,
    'errors.plugins.label.widgets',
    'panelWidgets',
    problems,
  )
  panelWidgets.forEach((widget, index) => {
    flagWidgetDuplicate(widget, index)
    validateWidgetView(pluginId, index, widget, problems)
  })

  // i18n：每个 locale ≤ 200 key；至少 zh-Hans 或 en 有内容（否则只告警）
  if (i18n) {
    for (const [locale, entries] of Object.entries(i18n)) {
      if (!entries) continue
      const count = Object.keys(entries).length
      if (count > PLUGIN_LIMITS.i18nKeysPerLocaleMax) {
        problems.push(
          buildProblem(
            pluginId,
            'limit-exceeded',
            translate('errors.plugins.validate.i18nKeysLimit', {
              locale,
              max: PLUGIN_LIMITS.i18nKeysPerLocaleMax,
            }),
            'error',
            `contributes.i18n.${locale}`,
          ),
        )
      }
    }
    const hasBase =
      Object.keys(i18n['zh-Hans'] ?? {}).length > 0 || Object.keys(i18n.en ?? {}).length > 0
    if (i18nLocaleKeys.length > 0 && !hasBase) {
      problems.push(
        buildProblem(
          pluginId,
          'manifest-invalid',
          translate('errors.plugins.validate.i18nBaseMissing'),
          'warning',
          'contributes.i18n',
        ),
      )
    }
  }
}

export function validatePluginPackage(text: string, ctx: ValidatePluginContext): ValidatePluginResult {
  const problems: PluginProblem[] = []
  try {
    if (typeof text !== 'string') {
      problems.push(buildProblem('', 'manifest-invalid', translate('errors.plugins.validate.packageMustBeText'), 'error'))
      return { ok: false, problems }
    }
    let raw = text
    if (raw.startsWith('\uFEFF')) {
      raw = raw.slice(1)
      problems.push(
        buildProblem('', 'bom-stripped', translate('errors.plugins.validate.bomStripped'), 'warning'),
      )
    }
    // 字符数先短路，避免为明显超限的文本编码；字节数再判一次覆盖多字节字符。
    if (raw.length > PLUGIN_MAX_BYTES || new TextEncoder().encode(raw).length > PLUGIN_MAX_BYTES) {
      const id = peekPluginId(raw)
      problems.push(
        buildProblem(
          id,
          'limit-exceeded',
          translate('errors.plugins.validate.packageTooLarge', { max: PLUGIN_MAX_BYTES }),
          'error',
        ),
      )
      return { ok: false, problems }
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      problems.push(
        buildProblem('', 'manifest-invalid', translate('errors.plugins.validate.jsonParseFailed', { message }), 'error'),
      )
      return { ok: false, problems }
    }

    const rawId =
      typeof parsed === 'object' && parsed !== null && typeof (parsed as { id?: unknown }).id === 'string'
        ? ((parsed as { id: string }).id)
        : ''
    const result = pluginManifestSchema.safeParse(parsed)
    if (!result.success) {
      for (const issue of result.error.issues) {
        const code: PluginProblemCode = issue.code === 'too_big' ? 'limit-exceeded' : 'manifest-invalid'
        const path = issue.path.length > 0 ? issue.path.map(String).join('.') : undefined
        const extra =
          issue.code === 'unrecognized_keys'
            ? translate('errors.plugins.validate.unknownKeysSuffix', {
                keys: (issue as { keys?: string[] }).keys?.join(', ') ?? '',
              })
            : ''
        problems.push(
          buildProblem(rawId, code, `${issue.message}${extra}`, 'error', path),
        )
      }
      return { ok: false, problems }
    }

    const manifest = result.data
    // manifest 解析成功后用正式 id 替换 BOM 等早前问题的空 pluginId
    for (const problem of problems) {
      if (!problem.pluginId) problem.pluginId = manifest.id
    }
    semanticLint(manifest, ctx, problems)
    const ok = !problems.some((problem) => problem.severity === 'error')
    return ok ? { ok: true, manifest, problems } : { ok: false, problems }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    problems.push(
      buildProblem('', 'manifest-invalid', translate('errors.plugins.validate.unexpectedError', { message }), 'error'),
    )
    return { ok: false, problems }
  }
}

function peekPluginId(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as { id?: unknown }
    return typeof parsed?.id === 'string' ? parsed.id : ''
  } catch {
    return ''
  }
}
