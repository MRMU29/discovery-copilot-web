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

/** 声明式包在 `installed` 里同 id 的版本必须严格更高，否则 version-not-newer。 */
function buildProblem(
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
          `小组件数据别名重复：${entry.key}`,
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
          `未知的数据查询：${entry.query}`,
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
      problems.push(buildProblem(pluginId, 'unknown-field', '空的数据引用 {{}}', 'error', atPath))
      return null
    }
    const segments = trimmed.split('.')
    if (segments.some((s) => s.length === 0)) {
      problems.push(buildProblem(pluginId, 'unknown-field', `无法解析的数据引用 {{${name}}}`, 'error', atPath))
      return null
    }
    if (segments[0] === 'row') {
      if (mode !== 'scalar' || !rowShape) {
        problems.push(
          buildProblem(pluginId, 'unknown-field', `row 引用只能出现在列表行模板中：{{${name}}}`, 'error', atPath),
        )
        return null
      }
      const fieldSegs = segments.slice(1)
      if (fieldSegs.length === 0) {
        problems.push(buildProblem(pluginId, 'unknown-field', `row 引用缺少字段：{{${name}}}`, 'error', atPath))
        return null
      }
      const resolved = resolveWidgetShape(rowShape, fieldSegs)
      if (!resolved || resolved.kind !== 'primitive') {
        problems.push(buildProblem(pluginId, 'unknown-field', `列表行不存在字段：{{${name}}}`, 'error', atPath))
        return null
      }
      return resolved
    }
    const dataKey = segments[0]
    const query = aliasMap.get(dataKey)
    if (!query) {
      problems.push(buildProblem(pluginId, 'unknown-field', `未知的数据别名：{{${dataKey}}}`, 'error', atPath))
      return null
    }
    const resolved = resolveWidgetShape(WIDGET_QUERY_SHAPES[query], segments.slice(1))
    if (!resolved) {
      problems.push(buildProblem(pluginId, 'unknown-field', `查询 ${query} 不存在字段路径：{{${name}}}`, 'error', atPath))
      return null
    }
    if (mode === 'array') {
      if (resolved.kind !== 'array') {
        problems.push(buildProblem(pluginId, 'unknown-field', `此处需要数组数据：{{${name}}}`, 'error', atPath))
        return null
      }
      return resolved
    }
    if (resolved.kind !== 'primitive') {
      problems.push(buildProblem(pluginId, 'unknown-field', `插值必须指向标量字段：{{${name}}}`, 'error', atPath))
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
          buildProblem(pluginId, 'unknown-field', `此处必须是单个 {{...}} 数据引用：${text}`, 'error', atPath),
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
          `小组件视图节点数超过上限（${PLUGIN_LIMITS.widgetNodesMax}）`,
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
          `小组件视图嵌套深度超过上限（${PLUGIN_LIMITS.widgetDepthMax}）`,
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
              '表格 rows 必须指向对象数组查询',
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
                `表格列字段不存在：${column.field}`,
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
        `插件要求的 apiVersion=${manifest.apiVersion} 高于当前支持的 ${PLUGIN_API_VERSION}`,
        'error',
        'apiVersion',
      ),
    )
  }

  // 保留前缀 & 与内置插件撞 id
  if (PLUGIN_RESERVED_PREFIXES.some((prefix) => manifest.id.startsWith(prefix))) {
    problems.push(
      buildProblem(pluginId, 'id-reserved', `插件 id 不能使用保留前缀（dc- / core-）：${manifest.id}`, 'error', 'id'),
    )
  }
  if (ctx.bundledIds.includes(manifest.id)) {
    problems.push(
      buildProblem(pluginId, 'duplicate-id', `插件 id 与内置插件冲突：${manifest.id}`, 'error', 'id'),
    )
  }

  // 升级：同 id 已安装版本必须严格更低
  const existing = ctx.installed.find((row) => row.id === manifest.id)
  if (existing && compareSemver(manifest.version, existing.version) <= 0) {
    problems.push(
      buildProblem(
        pluginId,
        'version-not-newer',
        `已安装 ${manifest.id} v${existing.version}；升级版本必须更高（收到 v${manifest.version}）`,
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
        `插件需要应用 ≥ ${manifest.minAppVersion}（当前 ${ctx.appVersion}）`,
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
          `未知能力声明：${capability}`,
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
        '声明式插件包不支持 configSchema / settings（仅内置代码插件可用）',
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
          `贡献需要 capabilities 声明 "${capability}"`,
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
  const seenPromptIds = new Set<string>()
  prompts.forEach((prompt, index) => {
    if (seenPromptIds.has(prompt.id)) {
      problems.push(
        buildProblem(
          pluginId,
          'duplicate-id',
          `提示词模板 id 重复：${prompt.id}`,
          'error',
          `contributes.prompts[${index}].id`,
        ),
      )
    }
    seenPromptIds.add(prompt.id)
    for (const placeholder of extractPlaceholders(prompt.instruction)) {
      const name = placeholder.name.trim()
      if (!(PROMPT_PLACEHOLDERS as readonly string[]).includes(name)) {
        problems.push(
          buildProblem(
            pluginId,
            'placeholder-not-allowed',
            `提示词模板只允许 {{language}} / {{tone}} / {{detail}}，发现 {{${placeholder.name}}}`,
            'error',
            `contributes.prompts[${index}].instruction`,
          ),
        )
      }
    }
  })

  const seenCommandIds = new Set<string>()
  commands.forEach((command, index) => {
    if (seenCommandIds.has(command.id)) {
      problems.push(
        buildProblem(
          pluginId,
          'duplicate-id',
          `命令 id 重复：${command.id}`,
          'error',
          `contributes.commands[${index}].id`,
        ),
      )
    }
    seenCommandIds.add(command.id)
    if (command.action.kind === 'navigate' && !isValidNavigateTarget(command.action.to)) {
      problems.push(
        buildProblem(
          pluginId,
          'invalid-command-target',
          `命令跳转目标不在白名单内：${command.action.to}`,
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
              `copy 命令只允许 {{project.name}} / {{project.id}} / {{project.description}} / {{today}}，发现 {{${placeholder.name}}}`,
              'error',
              `contributes.commands[${index}].action.text`,
            ),
          )
        }
      }
    }
  })

  const seenReportIds = new Set<string>()
  reportTemplates.forEach((template, index) => {
    if (seenReportIds.has(template.id)) {
      problems.push(
        buildProblem(
          pluginId,
          'duplicate-id',
          `报告模板 id 重复：${template.id}`,
          'error',
          `contributes.reportTemplates[${index}].id`,
        ),
      )
    }
    seenReportIds.add(template.id)
  })

  const seenWidgetIds = new Set<string>()
  panelWidgets.forEach((widget, index) => {
    if (seenWidgetIds.has(widget.id)) {
      problems.push(
        buildProblem(
          pluginId,
          'duplicate-id',
          `小组件 id 重复：${widget.id}`,
          'error',
          `contributes.panelWidgets[${index}].id`,
        ),
      )
    }
    seenWidgetIds.add(widget.id)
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
            `i18n.${locale} 词条数超过上限（${PLUGIN_LIMITS.i18nKeysPerLocaleMax}）`,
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
          'i18n 缺少 zh-Hans 或 en 基础语言词条，$key 文本会退化为原 key',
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
      problems.push(buildProblem('', 'manifest-invalid', '插件包内容必须是文本', 'error'))
      return { ok: false, problems }
    }
    let raw = text
    if (raw.startsWith('\uFEFF')) {
      raw = raw.slice(1)
      problems.push(buildProblem('', 'bom-stripped', '已忽略文件开头的 UTF-8 BOM', 'warning'))
    }
    if (raw.length > PLUGIN_MAX_BYTES) {
      const id = peekPluginId(raw)
      problems.push(
        buildProblem(id, 'limit-exceeded', `插件包超过大小上限（${PLUGIN_MAX_BYTES} 字节）`, 'error'),
      )
      return { ok: false, problems }
    }
    const byteLength = new TextEncoder().encode(raw).length
    if (byteLength > PLUGIN_MAX_BYTES) {
      const id = peekPluginId(raw)
      problems.push(
        buildProblem(id, 'limit-exceeded', `插件包超过大小上限（${PLUGIN_MAX_BYTES} 字节）`, 'error'),
      )
      return { ok: false, problems }
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      problems.push(buildProblem('', 'manifest-invalid', `JSON 解析失败：${message}`, 'error'))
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
            ? `（未知字段：${(issue as { keys?: string[] }).keys?.join(', ') ?? ''}）`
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
    problems.push(buildProblem('', 'manifest-invalid', `校验过程出现未预期错误：${message}`, 'error'))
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