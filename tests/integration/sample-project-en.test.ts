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

    // 证据溯源示例同样走英文：假设与机会节点的素材标题、摘录与引用都不夹中文。
    const sourcedAssumption = assumptions.find((a) => a.sources.length > 0)
    expect(sourcedAssumption).toBeDefined()
    const nodes = await db.ost_nodes.where('projectId').equals(pid).toArray()
    const sourcedNode = nodes.find((n) => n.type === 'opportunity' && n.sources.length > 0)
    expect(sourcedNode).toBeDefined()
    const texts = [
      ...sourcedAssumption!.sources.flatMap((source) => [
        source.title,
        source.excerpt,
        source.summary ?? '',
        ...source.keyPoints.flatMap((point) => [point.text, point.quote]),
      ]),
      ...sourcedNode!.sources.flatMap((source) => [
        source.title,
        source.excerpt,
        source.summary ?? '',
        ...source.keyPoints.flatMap((point) => [point.text, point.quote]),
      ]),
    ]
    expect(texts.some((text) => /[\u4e00-\u9fff]/.test(text))).toBe(false)
  })
})
