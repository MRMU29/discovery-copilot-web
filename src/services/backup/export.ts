import { db } from '@/db/db'
import { projectsRepo } from '@/db/repositories'
import { nowIso } from '@/lib/clock'
import { DomainError } from '@/lib/errors'
import { translate } from '@/lib/i18n'
import { fileNameSlug } from '@/lib/report-export'
import { getSettings } from '../settings'
import {
  DCOPILT_FORMAT,
  DCOPILT_FORMAT_VERSION,
  DCOPILT_MAX_BYTES,
  dcopilotFileSchema,
  type DcopilotFile,
} from './schema'

/**
 * Builds the file for ALL projects (backup) or one project (AC-08 both
 * scopes). Rows are read raw and re-validated by dcopilotFileSchema so the
 * written file is always schema-clean.
 */
export async function buildDcopilotFile(scope: 'all' | string): Promise<DcopilotFile> {
  const allProjects = await projectsRepo.all()
  const projects = scope === 'all' ? allProjects : allProjects.filter((p) => p.id === scope)
  if (scope !== 'all' && projects.length === 0) {
    throw new DomainError('NOT_FOUND', translate('backup.projectNotFound', { id: scope }), {
      key: 'backup.projectNotFound',
      params: { id: scope },
    })
  }
  const ids = new Set(projects.map((p) => p.id))
  const [assumptions, experiments, ostNodes, reports, decisions, settings] = await Promise.all([
    db.assumptions.toArray(),
    db.experiments.toArray(),
    db.ost_nodes.toArray(),
    db.reports.toArray(),
    db.decisions.toArray(),
    getSettings(),
  ])
  return dcopilotFileSchema.parse({
    format: DCOPILT_FORMAT,
    formatVersion: DCOPILT_FORMAT_VERSION,
    appVersion: __APP_VERSION__,
    exportedAt: nowIso(),
    projects,
    assumptions: assumptions.filter((a) => ids.has(a.projectId)),
    experiments: experiments.filter((e) => ids.has(e.projectId)),
    ostNodes: ostNodes.filter((n) => ids.has(n.projectId)),
    reports: reports.filter((r) => ids.has(r.projectId)),
    decisions: decisions.filter((d) => ids.has(d.projectId)),
    // Backup age is device-local: exporting it would make a restored file claim a
    // freshness it does not have.
    settings: settings ? { ...settings, lastBackupAt: null } : null,
  })
}

/**
 * `.dcopilot` 的下载文本：守卫的字节计量与 `downloadFile` 写入的是同一段文本，
 * 不再用紧凑 JSON 量、用美化 JSON 写，避免临界值漏放。
 */
export function serializeDcopilotFile(file: DcopilotFile): string {
  return JSON.stringify(file, null, 2)
}

/**
 * `.dcopilot` 序列化后的 UTF-8 字节数（与导入上限 20 MB 同一口径）。
 *
 * 口径说明：量的是 `serializeDcopilotFile` 的 **pretty 文本**（缩进 2），
 * 即手动导出下载到磁盘、也是导入端读取的同一段文本——不是紧凑 JSON。
 * 快照的体积另算：快照 payload 用紧凑 `JSON.stringify(file)`（见 snapshot.ts），
 * 与 24 MB 快照预算同口径；两者不可直接比较（同一份数据紧凑口径更小）。
 */
export function exportPayloadBytes(file: DcopilotFile): number {
  return new TextEncoder().encode(serializeDcopilotFile(file)).byteLength
}

/**
 * 手动导出前的体量守卫：超过 20 MB 的文件就算导出了也导不回来（导入端同样拒收）。
 * 只在手动导出入口调用——`buildDcopilotFile` / `createSnapshot` 不拦，
 * 否则覆盖式导入前的自动快照会被超限数据阻断，恢复流程反而走不下去。
 */
export function assertDcopilotExportFits(file: DcopilotFile): void {
  if (exportPayloadBytes(file) > DCOPILT_MAX_BYTES) {
    const mb = DCOPILT_MAX_BYTES / (1024 * 1024)
    throw new DomainError('CAPACITY_LIMIT', translate('settings.dataBackup.exportTooLarge', { mb }), {
      key: 'settings.dataBackup.exportTooLarge',
      params: { mb },
    })
  }
}

/** `名称-YYYYMMDD.dcopilot`（日期便于多份备份并存于下载目录）。 */
export function dcopilotFileName(name: string): string {
  const stamp = new Date().toISOString().slice(0, 10).replaceAll('-', '')
  return `${fileNameSlug(name, 'backup')}-${stamp}.dcopilot`
}
