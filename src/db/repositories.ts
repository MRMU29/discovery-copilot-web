import { db } from './db'
import type {
  AiRequest,
  Assumption,
  Decision,
  Experiment,
  OstNode,
  Project,
  Report,
  ScoreEvent,
  SettingsRow,
  Snapshot,
} from '@/schemas/entities'
import type { PluginDataRow, PluginInstallRow, PluginPrefRow } from '@/schemas/plugin'

/**
 * Pure per-table data access — no business rules here (plan §4.3 layering:
 * rules live in src/services, CRUD/queries live here). Return types are
 * inferred: Dexie's PromiseExtended carries the op's key/count and is
 * await-compatible, so annotating Promise<void> would fight the runtime.
 */

export const projectsRepo = {
  countAll() {
    return db.projects.count()
  },
  get(id: string) {
    return db.projects.get(id)
  },
  put(row: Project) {
    return db.projects.put(row)
  },
  delete(id: string) {
    return db.projects.delete(id)
  },
  all() {
    return db.projects.toArray()
  },
}

export const assumptionsRepo = {
  countByProject(projectId: string) {
    return db.assumptions.where('projectId').equals(projectId).count()
  },
  get(id: string) {
    return db.assumptions.get(id)
  },
  put(row: Assumption) {
    return db.assumptions.put(row)
  },
  delete(id: string) {
    return db.assumptions.delete(id)
  },
  byProject(projectId: string) {
    return db.assumptions.where('projectId').equals(projectId).toArray()
  },
  deleteByProject(projectId: string) {
    return db.assumptions.where('projectId').equals(projectId).delete()
  },
  /** Bulk unlink: experiment.assumptionId → null (referential cleanup on assumption delete). */
  unlinkAssumption(assumptionId: string) {
    return db.experiments.where('assumptionId').equals(assumptionId).modify({ assumptionId: null })
  },
}

export const experimentsRepo = {
  countByProject(projectId: string) {
    return db.experiments.where('projectId').equals(projectId).count()
  },
  get(id: string) {
    return db.experiments.get(id)
  },
  put(row: Experiment) {
    return db.experiments.put(row)
  },
  delete(id: string) {
    return db.experiments.delete(id)
  },
  byProject(projectId: string) {
    return db.experiments.where('projectId').equals(projectId).toArray()
  },
  deleteByProject(projectId: string) {
    return db.experiments.where('projectId').equals(projectId).delete()
  },
  byAssumption(assumptionId: string) {
    return db.experiments.where('assumptionId').equals(assumptionId).toArray()
  },
}

export const ostRepo = {
  countByProject(projectId: string) {
    return db.ost_nodes.where('projectId').equals(projectId).count()
  },
  get(id: string) {
    return db.ost_nodes.get(id)
  },
  put(row: OstNode) {
    return db.ost_nodes.put(row)
  },
  childrenOf(projectId: string, parentId: string) {
    return db.ost_nodes
      .where('parentId')
      .equals(parentId)
      .and((n) => n.projectId === projectId)
      .toArray()
  },
  delete(ids: string[]) {
    return db.ost_nodes.bulkDelete(ids)
  },
  byProject(projectId: string) {
    return db.ost_nodes.where('projectId').equals(projectId).toArray()
  },
  deleteByProject(projectId: string) {
    return db.ost_nodes.where('projectId').equals(projectId).delete()
  },
  unlinkAssumption(assumptionId: string) {
    return db.ost_nodes
      .where('linkedAssumptionId')
      .equals(assumptionId)
      .modify({ linkedAssumptionId: null })
  },
  unlinkExperiment(experimentId: string) {
    return db.ost_nodes
      .where('linkedExperimentId')
      .equals(experimentId)
      .modify({ linkedExperimentId: null })
  },
}

export const reportsRepo = {
  countByProject(projectId: string) {
    return db.reports.where('projectId').equals(projectId).count()
  },
  get(id: string) {
    return db.reports.get(id)
  },
  put(row: Report) {
    return db.reports.put(row)
  },
  delete(id: string) {
    return db.reports.delete(id)
  },
  byProject(projectId: string) {
    return db.reports.where('projectId').equals(projectId).toArray()
  },
  deleteByProject(projectId: string) {
    return db.reports.where('projectId').equals(projectId).delete()
  },
}

export const decisionsRepo = {
  get(id: string) {
    return db.decisions.get(id)
  },
  put(row: Decision) {
    return db.decisions.put(row)
  },
  delete(id: string) {
    return db.decisions.delete(id)
  },
  byProject(projectId: string) {
    return db.decisions.where('projectId').equals(projectId).toArray()
  },
  deleteByProject(projectId: string) {
    return db.decisions.where('projectId').equals(projectId).delete()
  },
  countByProject(projectId: string) {
    return db.decisions.where('projectId').equals(projectId).count()
  },
}

export const scoreEventsRepo = {
  async add(event: ScoreEvent) {
    await db.score_events.add(event)
  },
  byAssumption(assumptionId: string) {
    return db.score_events.where('assumptionId').equals(assumptionId).toArray()
  },
  deleteByAssumption(assumptionId: string) {
    return db.score_events.where('assumptionId').equals(assumptionId).delete()
  },
  deleteByProject(projectId: string) {
    return db.score_events.where('projectId').equals(projectId).delete()
  },
}

/** AI usage ledger table — plain CRUD; retention/monthly policy lives in services/ai-usage. */
export const aiRequestsRepo = {
  add(row: Omit<AiRequest, 'id'>) {
    return db.ai_requests.add(row)
  },
  byMonthPrefix(ym: string) {
    return db.ai_requests.where('createdAt').startsWith(ym).toArray()
  },
  belowCreatedAt(iso: string) {
    return db.ai_requests.where('createdAt').below(iso).delete()
  },
  sinceCreatedAt(iso: string) {
    return db.ai_requests.where('createdAt').aboveOrEqual(iso).toArray()
  },
  recent(limit: number) {
    return db.ai_requests.orderBy('createdAt').reverse().limit(limit).toArray()
  },
  /** 项目级清理：删除某项目的全部用量行（projectId 为 null 的全局行不受影响）。 */
  deleteByProject(projectId: string) {
    return db.ai_requests.where('projectId').equals(projectId).delete()
  },
}

export const settingsRepo = {
  get(key: string) {
    return db.settings.get(key)
  },
  put(row: SettingsRow) {
    return db.settings.put(row)
  },
}

/**
 * §7.6 local snapshots — table-level CRUD only. Retention policy (count/byte
 * budget, newest-always-kept) lives in `services/backup/snapshot.ts`.
 */
export const snapshotsRepo = {
  put(row: Snapshot) {
    return db.snapshots.put(row)
  },
  list(limit = 10) {
    return db.snapshots.orderBy('createdAt').reverse().limit(limit).toArray()
  },
  allNewestFirst() {
    return db.snapshots.orderBy('createdAt').reverse().toArray()
  },
  delete(id: string) {
    return db.snapshots.delete(id)
  },
  bulkDelete(ids: string[]) {
    return db.snapshots.bulkDelete(ids)
  },
}

/** Plugin framework tables — plain CRUD; registry/validation policy lives in services/plugins. */
export const pluginInstallsRepo = {
  all() {
    return db.plugin_installs.toArray()
  },
  get(id: string) {
    return db.plugin_installs.get(id)
  },
  put(row: PluginInstallRow) {
    return db.plugin_installs.put(row)
  },
  delete(id: string) {
    return db.plugin_installs.delete(id)
  },
  count() {
    return db.plugin_installs.count()
  },
}

export const pluginPrefsRepo = {
  all() {
    return db.plugin_prefs.toArray()
  },
  get(pluginId: string) {
    return db.plugin_prefs.get(pluginId)
  },
  put(row: PluginPrefRow) {
    return db.plugin_prefs.put(row)
  },
  delete(pluginId: string) {
    return db.plugin_prefs.delete(pluginId)
  },
}

export const pluginDataRepo = {
  all() {
    return db.plugin_data.toArray()
  },
  byPlugin(pluginId: string) {
    return db.plugin_data.where('pluginId').equals(pluginId).toArray()
  },
  get(pluginId: string, key: string) {
    return db.plugin_data.where('[pluginId+key]').equals([pluginId, key]).first()
  },
  put(row: PluginDataRow) {
    return db.plugin_data.put(row)
  },
  deleteKey(pluginId: string, key: string) {
    return db.plugin_data.where('[pluginId+key]').equals([pluginId, key]).delete()
  },
  deleteByPlugin(pluginId: string) {
    return db.plugin_data.where('pluginId').equals(pluginId).delete()
  },
  clearAll() {
    return db.plugin_data.clear()
  },
}
