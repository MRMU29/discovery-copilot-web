import { translate } from '@/lib/i18n'
import { REQUIRED_PARENT } from '../../ost'
import { migrateFile } from '../migrate'
import { DCOPILT_FORMAT, DCOPILT_MAX_BYTES, dcopilotFileSchema, type DcopilotFile } from '../schema'

/**
 * Import — parse / validate / migrate.
 *
 * 「只读」阶段：任何一步不过都返回 issues，绝不碰数据库。
 * 写入由 `./apply` 在单个事务里完成。
 */

export type DcopilotParseResult = { ok: true; file: DcopilotFile } | { ok: false; issues: string[] }

export function parseDcopilotFile(
  text: string,
  options?: { maxBytes?: number },
): DcopilotParseResult {
  const maxBytes = options?.maxBytes ?? DCOPILT_MAX_BYTES
  // 字节而非 UTF-16 码元：纯中文文本 1 字 = 3 字节，用 text.length 会把 60 MB
  // 的中文文件当成 20 MB 放进来，与 UI/README 的「≤20 MB」口径不符。
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    return {
      ok: false,
      issues: [translate('backup.tooLarge', { limit: Math.round(maxBytes / 1024 / 1024) })],
    }
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, issues: [translate('backup.badJson')] }
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, issues: [translate('backup.badShape')] }
  }
  const record = raw as Record<string, unknown>
  if (record.format !== DCOPILT_FORMAT) {
    return { ok: false, issues: [translate('backup.badFormat')] }
  }
  const migrated = migrateFile(record)
  if ('issues' in migrated) return { ok: false, issues: migrated.issues }

  const parsed = dcopilotFileSchema.safeParse(migrated.file)
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 8).map((issue) =>
      translate('common.fieldIssue', { field: issue.path.join('.') || '(根)', message: issue.message }),
    )
    if (parsed.error.issues.length > 8) {
      issues.push(translate('backup.moreIssues', { count: parsed.error.issues.length - 8 }))
    }
    return { ok: false, issues: [translate('backup.schemaRejected'), ...issues] }
  }
  const file = parsed.data

  // §7.4 ④ duplicate ids inside the file → corrupt, reject outright.
  const tables: [string, { id: string }[]][] = [
    ['projects', file.projects],
    ['assumptions', file.assumptions],
    ['experiments', file.experiments],
    ['ostNodes', file.ostNodes],
    ['reports', file.reports],
    ['decisions', file.decisions],
  ]
  for (const [label, rows] of tables) {
    const seen = new Set<string>()
    for (const row of rows) {
      if (seen.has(row.id)) {
        return {
          ok: false,
          issues: [translate('backup.duplicateId', { table: label, id: row.id })],
        }
      }
      seen.add(row.id)
    }
  }

  const integrityIssues = validateIntegrity(file)
  if (integrityIssues.length > 0) {
    return { ok: false, issues: [translate('backup.integrityRejected'), ...integrityIssues.slice(0, 8)] }
  }
  return { ok: true, file }
}

/** Every cross-row reference must resolve inside the file AND stay intra-project. */
function validateIntegrity(file: DcopilotFile): string[] {
  const issues: string[] = []
  const projectIds = new Set(file.projects.map((p) => p.id))
  const assumptionById = new Map(file.assumptions.map((a) => [a.id, a] as const))
  const experimentIds = new Set(file.experiments.map((e) => e.id))
  const nodeById = new Map(file.ostNodes.map((n) => [n.id, n] as const))

  for (const row of file.assumptions) {
    if (!projectIds.has(row.projectId))
      issues.push(translate('backup.assumptionMissingProject', { title: row.statement.slice(0, 16) }))
  }
  for (const row of file.experiments) {
    if (!projectIds.has(row.projectId))
      issues.push(translate('backup.experimentMissingProject', { title: row.hypothesis.slice(0, 16) }))
    if (row.assumptionId) {
      const target = assumptionById.get(row.assumptionId)
      if (!target)
        issues.push(translate('backup.experimentMissingAssumption', { title: row.hypothesis.slice(0, 16) }))
      else if (target.projectId !== row.projectId)
        issues.push(translate('backup.experimentCrossProjectAssumption', { title: row.hypothesis.slice(0, 16) }))
    }
  }
  for (const row of file.ostNodes) {
    const title = row.title.slice(0, 16)
    if (!projectIds.has(row.projectId)) issues.push(translate('backup.ostMissingProject', { title }))
    if (row.parentId) {
      const parent = nodeById.get(row.parentId)
      if (!parent) issues.push(translate('backup.ostMissingParent', { title }))
      else if (parent.projectId !== row.projectId)
        issues.push(translate('backup.ostParentCrossProject', { title }))
    }
    if (row.linkedAssumptionId && !assumptionById.get(row.linkedAssumptionId)) {
      issues.push(translate('backup.ostMissingAssumption', { title }))
    }
    if (row.linkedExperimentId && !experimentIds.has(row.linkedExperimentId)) {
      issues.push(translate('backup.ostMissingExperiment', { title }))
    }
    // §5.3 parent/type chain — REQUIRED_PARENT is the shared authority.
    if (row.type === 'outcome') {
      if (row.parentId != null)
        issues.push(translate('backup.ostOutcomeMustBeRoot', { title }))
    } else if (row.parentId == null) {
      issues.push(translate('backup.ostRequiredParent', { title, type: row.type }))
    } else {
      const parent = nodeById.get(row.parentId)
      if (parent && parent.type !== REQUIRED_PARENT[row.type])
        issues.push(translate('backup.ostWrongParentType', { title, type: row.type, parentType: REQUIRED_PARENT[row.type] }))
    }
    // 父链环检测：沿 parentId 上溯，重复访问即成环；父节点缺失交由 ostMissingParent 报告。
    const seen = new Set<string>([row.id])
    let cursor = row.parentId
    while (cursor != null) {
      if (seen.has(cursor)) {
        issues.push(translate('backup.ostParentCycle', { title }))
        break
      }
      seen.add(cursor)
      const ancestor = nodeById.get(cursor)
      if (!ancestor) break
      cursor = ancestor.parentId
    }
  }
  for (const row of file.reports) {
    if (!projectIds.has(row.projectId))
      issues.push(translate('backup.reportMissingProject', { title: row.title.slice(0, 16) }))
  }
  for (const row of file.decisions) {
    // 决策必须有所属项目；引用悬空不在这里阻断（见 sanitizeDecision）。
    if (!projectIds.has(row.projectId)) {
      issues.push(translate('backup.decisionMissingProject', { title: row.statement.slice(0, 16) }))
    }
  }
  return issues
}
