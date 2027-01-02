import type { z } from 'zod'
import { db } from '@/db/db'
import { projectsRepo, reportsRepo } from '@/db/repositories'
import { nowIso } from '@/lib/clock'
import { DomainError } from '@/lib/errors'
import { CAPS } from '@/lib/limits'
import { reportSchema, type Report } from '@/schemas/entities'
import { readRow, readRows } from './row-codec'

export type ReportInput = Omit<z.input<typeof reportSchema>, 'id' | 'projectId' | 'createdAt' | 'updatedAt'>
export type ReportPatch = Partial<Omit<z.input<typeof reportSchema>, 'id' | 'projectId' | 'createdAt'>>

export async function createReport(projectId: string, input: ReportInput): Promise<Report> {
  return db.transaction('rw', [db.projects, db.reports], async () => {
    const project = await projectsRepo.get(projectId)
    if (!project || project.deletedAt) {
      throw new DomainError('NOT_FOUND', `项目不存在或已在回收站: ${projectId}`, {
        key: 'errors.project.notFoundOrTrashed',
        params: { id: projectId },
      })
    }
    const count = await reportsRepo.countByProject(projectId)
    if (count >= CAPS.reports) {
      throw new DomainError('CAPACITY_LIMIT', `单项目报告数已达上限 ${CAPS.reports}`, {
        key: 'errors.report.capacity',
        params: { max: CAPS.reports },
      })
    }
    const ts = nowIso()
    const row = reportSchema.parse({ ...input, id: crypto.randomUUID(), projectId, createdAt: ts, updatedAt: ts })
    await reportsRepo.put(row)
    return row
  })
}

export async function updateReport(id: string, patch: ReportPatch): Promise<Report> {
  return db.transaction('rw', [db.reports], async () => {
    const raw = await reportsRepo.get(id)
    if (!raw) {
      throw new DomainError('NOT_FOUND', `报告不存在: ${id}`, {
        key: 'errors.report.notFound',
        params: { id },
      })
    }
    const row = reportSchema.parse({ ...readRow(reportSchema, 'errors.rowCodec.corruptRow.report', raw), ...patch, updatedAt: nowIso() })
    await reportsRepo.put(row)
    return row
  })
}

export async function getReport(id: string): Promise<Report> {
  const raw = await reportsRepo.get(id)
  if (!raw) {
    throw new DomainError('NOT_FOUND', `报告不存在: ${id}`, {
      key: 'errors.report.notFound',
      params: { id },
    })
  }
  return readRow(reportSchema, 'errors.rowCodec.corruptRow.report', raw)
}

export async function listReportsByProject(projectId: string): Promise<Report[]> {
  const rows = await reportsRepo.byProject(projectId)
  return readRows(reportSchema, 'errors.rowCodec.corruptRow.report', rows).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/** Read-only count for project overview stats. */
export async function countReportsByProject(projectId: string): Promise<number> {
  return reportsRepo.countByProject(projectId)
}

/**
 * 跨项目只读视图（阶段复盘）用：全表归一化，顺序无关、由调用方分组。
 * 与 listAllAssumptions / listAllExperiments / listAllDecisions 同一形态。
 */
export async function listAllReports(): Promise<Report[]> {
  const rows = await db.reports.toArray()
  return readRows(reportSchema, 'errors.rowCodec.corruptRow.report', rows)
}

export async function deleteReport(id: string): Promise<void> {
  await db.transaction('rw', [db.reports], async () => {
    const raw = await reportsRepo.get(id)
    if (!raw) {
      throw new DomainError('NOT_FOUND', `报告不存在: ${id}`, {
        key: 'errors.report.notFound',
        params: { id },
      })
    }
    await reportsRepo.delete(id)
  })
}
