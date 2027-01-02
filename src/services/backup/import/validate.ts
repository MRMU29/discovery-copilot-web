import { REQUIRED_PARENT } from '@/lib/ost-chain'
import type { FileIssue } from '../issues'
import { migrateFile } from '../migrate'
import { DCOPILT_FORMAT, DCOPILT_MAX_BYTES, dcopilotFileSchema, type DcopilotFile } from '../schema'

/**
 * `.dcopilot` read-only validation — ONE implementation for every reader.
 *
 * The browser import (`./parse.ts`) and the offline CLI (`cli/`) call this
 * exact function, so "what counts as a valid file" can never drift between
 * the two. Nothing here touches the DB, React or the i18n runtime: issues
 * come back as `{ key, params, message }` and each caller decides how to
 * present them.
 *
 * Order (any failure stops before the next step):
 *   byte cap → JSON → object shape → format → migration chain → zod schema
 *   → duplicate ids inside the file (§7.4 ④) → referential integrity.
 */

export type DcopilotValidateResult = { ok: true; file: DcopilotFile } | { ok: false; issues: FileIssue[] }

/** Field label used when a zod issue has an empty path; the CLI prints it as-is. */
export const ROOT_FIELD_PLACEHOLDER = '(root)'

export function validateDcopilotText(
  text: string,
  options?: { maxBytes?: number },
): DcopilotValidateResult {
  const maxBytes = options?.maxBytes ?? DCOPILT_MAX_BYTES
  // 字节而非 UTF-16 码元：纯中文文本 1 字 = 3 字节，用 text.length 会把 60 MB
  // 的中文文件当成 20 MB 放进来，与 UI/README 的「≤20 MB」口径不符。
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    const limit = Math.round(maxBytes / 1024 / 1024)
    return fail({
      key: 'backup.tooLarge',
      params: { limit },
      message: `file exceeds the ${limit} MB size limit`,
    })
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (error) {
    return fail({
      key: 'backup.badJson',
      message: `file is not valid JSON (${error instanceof Error ? error.message : String(error)})`,
    })
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return fail({
      key: 'backup.badShape',
      message: 'file is not a .dcopilot object',
    })
  }
  const record = raw as Record<string, unknown>
  if (record.format !== DCOPILT_FORMAT) {
    return fail({
      key: 'backup.badFormat',
      message: `format is ${JSON.stringify(record.format ?? null)}, expected "${DCOPILT_FORMAT}"`,
    })
  }
  const migrated = migrateFile(record)
  if ('issues' in migrated) return { ok: false, issues: migrated.issues }

  const parsed = dcopilotFileSchema.safeParse(migrated.file)
  if (!parsed.success) {
    const issues: FileIssue[] = [
      { key: 'backup.schemaRejected', message: 'file failed schema validation:' },
    ]
    for (const issue of parsed.error.issues.slice(0, 8)) {
      const field = issue.path.join('.') || ROOT_FIELD_PLACEHOLDER
      issues.push({
        key: 'common.fieldIssue',
        params: { field, message: issue.message },
        message: `${field}: ${issue.message}`,
      })
    }
    if (parsed.error.issues.length > 8) {
      const count = parsed.error.issues.length - 8
      issues.push({
        key: 'backup.moreIssues',
        params: { count },
        message: `...and ${count} more schema issues`,
      })
    }
    return { ok: false, issues }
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
  for (const [table, rows] of tables) {
    const seen = new Set<string>()
    for (const row of rows) {
      if (seen.has(row.id)) {
        return fail({
          key: 'backup.duplicateId',
          params: { table, id: row.id },
          message: `duplicate id ${JSON.stringify(row.id)} inside ${table}`,
        })
      }
      seen.add(row.id)
    }
  }

  const integrityIssues = validateIntegrity(file)
  if (integrityIssues.length > 0) {
    return {
      ok: false,
      issues: [
        { key: 'backup.integrityRejected', message: 'cross-row references are broken:' },
        ...integrityIssues.slice(0, 8),
      ],
    }
  }
  return { ok: true, file }
}

function fail(issue: FileIssue): DcopilotValidateResult {
  return { ok: false, issues: [issue] }
}

/** Every cross-row reference must resolve inside the file AND stay intra-project. */
function validateIntegrity(file: DcopilotFile): FileIssue[] {
  const issues: FileIssue[] = []
  const projectIds = new Set(file.projects.map((p) => p.id))
  const assumptionById = new Map(file.assumptions.map((a) => [a.id, a] as const))
  const experimentById = new Map(file.experiments.map((e) => [e.id, e] as const))
  const nodeById = new Map(file.ostNodes.map((n) => [n.id, n] as const))

  for (const row of file.assumptions) {
    if (!projectIds.has(row.projectId)) {
      const title = row.statement.slice(0, 16)
      issues.push({
        key: 'backup.assumptionMissingProject',
        params: { title },
        message: `assumption "${title}..." references a project not present in the file`,
      })
    }
  }
  for (const row of file.experiments) {
    const title = row.hypothesis.slice(0, 16)
    if (!projectIds.has(row.projectId)) {
      issues.push({
        key: 'backup.experimentMissingProject',
        params: { title },
        message: `experiment "${title}..." references a project not present in the file`,
      })
    }
    if (row.assumptionId) {
      const target = assumptionById.get(row.assumptionId)
      if (!target) {
        issues.push({
          key: 'backup.experimentMissingAssumption',
          params: { title },
          message: `experiment "${title}..." references an assumption not present in the file`,
        })
      } else if (target.projectId !== row.projectId) {
        issues.push({
          key: 'backup.experimentCrossProjectAssumption',
          params: { title },
          message: `experiment "${title}..." references an assumption from another project`,
        })
      }
    }
  }
  for (const row of file.ostNodes) {
    const title = row.title.slice(0, 16)
    if (!projectIds.has(row.projectId)) {
      issues.push({
        key: 'backup.ostMissingProject',
        params: { title },
        message: `OST node "${title}" references a project not present in the file`,
      })
    }
    if (row.parentId) {
      const parent = nodeById.get(row.parentId)
      if (!parent) {
        issues.push({
          key: 'backup.ostMissingParent',
          params: { title },
          message: `OST node "${title}" has a parent node not present in the file`,
        })
      } else if (parent.projectId !== row.projectId) {
        issues.push({
          key: 'backup.ostParentCrossProject',
          params: { title },
          message: `OST node "${title}" has a parent node belonging to another project`,
        })
      }
    }
    // 两个链接与 experiments.assumptionId 同口径：目标必须存在且与节点同项目
    // （应用写路径 ost.ts assertLinkedRefs 就是这么强制的）。否则单项目导出会
    // 产出「自己导不回来」的文件。
    if (row.linkedAssumptionId) {
      const target = assumptionById.get(row.linkedAssumptionId)
      if (!target) {
        issues.push({
          key: 'backup.ostMissingAssumption',
          params: { title },
          message: `OST node "${title}" links to an assumption not present in the file`,
        })
      } else if (target.projectId !== row.projectId) {
        issues.push({
          key: 'backup.ostCrossProjectAssumption',
          params: { title },
          message: `OST node "${title}" links to an assumption from another project`,
        })
      }
    }
    if (row.linkedExperimentId) {
      const target = experimentById.get(row.linkedExperimentId)
      if (!target) {
        issues.push({
          key: 'backup.ostMissingExperiment',
          params: { title },
          message: `OST node "${title}" links to an experiment not present in the file`,
        })
      } else if (target.projectId !== row.projectId) {
        issues.push({
          key: 'backup.ostCrossProjectExperiment',
          params: { title },
          message: `OST node "${title}" links to an experiment from another project`,
        })
      }
    }
    // §5.3 parent/type chain — REQUIRED_PARENT is the shared authority.
    if (row.type === 'outcome') {
      if (row.parentId != null) {
        issues.push({
          key: 'backup.ostOutcomeMustBeRoot',
          params: { title },
          message: `OST node "${title}" has an invalid type chain: outcome must be a root node`,
        })
      }
    } else if (row.parentId == null) {
      const type = row.type
      issues.push({
        key: 'backup.ostRequiredParent',
        params: { title, type },
        message: `OST node "${title}" has an invalid type chain: ${type} requires a parent node`,
      })
    } else {
      const parent = nodeById.get(row.parentId)
      if (parent && parent.type !== REQUIRED_PARENT[row.type]) {
        const type = row.type
        const parentType = REQUIRED_PARENT[row.type]
        issues.push({
          key: 'backup.ostWrongParentType',
          params: { title, type, parentType },
          message: `OST node "${title}" has an invalid type chain: a ${type} must sit under a ${parentType}`,
        })
      }
    }
    // 父链环检测：沿 parentId 上溯，重复访问即成环；父节点缺失交由 ostMissingParent 报告。
    const seen = new Set<string>([row.id])
    let cursor = row.parentId
    while (cursor != null) {
      if (seen.has(cursor)) {
        issues.push({
          key: 'backup.ostParentCycle',
          params: { title },
          message: `OST node "${title}" has a cycle in its parent chain`,
        })
        break
      }
      seen.add(cursor)
      const ancestor = nodeById.get(cursor)
      if (!ancestor) break
      cursor = ancestor.parentId
    }
  }
  for (const row of file.reports) {
    if (!projectIds.has(row.projectId)) {
      const title = row.title.slice(0, 16)
      issues.push({
        key: 'backup.reportMissingProject',
        params: { title },
        message: `report "${title}..." references a project not present in the file`,
      })
    }
  }
  for (const row of file.decisions) {
    // 决策必须有所属项目；引用悬空不在这里阻断（见 sanitizeDecision）。
    if (!projectIds.has(row.projectId)) {
      const title = row.statement.slice(0, 16)
      issues.push({
        key: 'backup.decisionMissingProject',
        params: { title },
        message: `decision "${title}..." references a project not present in the file`,
      })
    }
  }
  return issues
}
