import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db, resetDb } from '@/db/db'

// 语言在**加载时**决定：模拟英文界面，验证写进去的是英文内容。
vi.mock('@/lib/i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/i18n')>()
  return { ...actual, getLocale: () => 'en' as const }
})

const { loadSampleProject } = await import('@/services/sample-project')

beforeEach(async () => {
  await resetDb()
})

describe('示例项目 · 英文界面', () => {
  it('写入的是英文名称、假设与报告，不夹中文', async () => {
    const refs = await loadSampleProject()
    const pid = refs.project.id

    expect(refs.project.name).toContain('Sample')
    expect(refs.project.description).toContain('fresh-food')

    const assumptions = await db.assumptions.where('projectId').equals(pid).toArray()
    expect(assumptions.some((a) => a.statement.includes('willingness') || a.statement.includes('¥300+'))).toBe(true)
    expect(assumptions.every((a) => !/[\u4e00-\u9fff]/.test(a.statement))).toBe(true)

    const reports = await db.reports.where('projectId').equals(pid).toArray()
    expect(reports[0].title).toContain('discovery report')
    expect(/[\u4e00-\u9fff]/.test(reports[0].content)).toBe(false)

    // 与中文版同构：假设 10 条、实验 5 条、OST 8 个节点。
    expect(assumptions).toHaveLength(10)
    expect(await db.experiments.where('projectId').equals(pid).count()).toBe(5)
    expect(await db.ost_nodes.where('projectId').equals(pid).count()).toBe(8)
  })
})
