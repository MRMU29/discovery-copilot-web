import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, resetDb } from '@/db/db'
import { createProject } from '@/services/projects'
import { createExperiment } from '@/services/experiments'
import {
  addResearchSource,
  applyResearchSummary,
  buildSource,
  canAddSource,
  removeResearchSource,
} from '@/services/research'
import { RESEARCH_SOURCE_MAX } from '@/schemas/entities'

beforeEach(async () => {
  await resetDb()
})

async function seed() {
  const project = await createProject({ name: '资料测试' })
  const experiment = await createExperiment(project.id, {
    hypothesis: '若提供模板，则首次导入时间减半',
    method: '可用性测试',
  })
  return { project, experiment }
}

describe('参考资料（本地素材 + AI 摘要）', () => {
  it('新增素材后随实验一起落库，摘要初始为空', async () => {
    const { experiment } = await seed()
    const updated = await addResearchSource(experiment, {
      title: '访谈 07：价格敏感',
      url: 'https://example.com/interview-07',
      excerpt: '超过 330 我就不会续了。',
    })

    expect(updated.sources).toHaveLength(1)
    expect(updated.sources[0].summary).toBeNull()
    expect(updated.sources[0].keyPoints).toEqual([])

    const row = await db.experiments.get(experiment.id)
    expect(row?.sources[0].title).toBe('访谈 07：价格敏感')
    expect(row?.sources[0].addedAt).toBeTruthy()
  })

  it('摘要写回指定素材，其它素材不受影响', async () => {
    const { experiment } = await seed()
    const first = await addResearchSource(experiment, { title: 'A', excerpt: '甲' })
    const second = await addResearchSource(first, { title: 'B', excerpt: '乙' })

    const updated = await applyResearchSummary(second, second.sources[0].id, {
      summary: '用户对价格敏感。',
      points: [{ text: '可接受上限约 330 元', quote: '超过 330 我就不会续了' }],
    })

    expect(updated.sources[0].summary).toBe('用户对价格敏感。')
    expect(updated.sources[0].keyPoints[0].quote).toBe('超过 330 我就不会续了')
    expect(updated.sources[1].summary).toBeNull()
  })

  it('删除素材只移除那一条', async () => {
    const { experiment } = await seed()
    const first = await addResearchSource(experiment, { title: 'A', excerpt: '甲' })
    const second = await addResearchSource(first, { title: 'B', excerpt: '乙' })

    const updated = await removeResearchSource(second, second.sources[0].id)
    expect(updated.sources).toHaveLength(1)
    expect(updated.sources[0].title).toBe('B')
  })

  it('到达上限后 canAddSource 返回 false', () => {
    const full = {
      sources: Array.from({ length: RESEARCH_SOURCE_MAX }, () => buildSource({ title: 'x' })),
    }
    expect(canAddSource(full as never)).toBe(false)
    expect(canAddSource({ sources: [] } as never)).toBe(true)
  })

  it('buildSource 会裁掉空白并截断超长原文', () => {
    const source = buildSource({ title: '  标题  ', url: '  ', excerpt: 'x'.repeat(30000) })
    expect(source.title).toBe('标题')
    expect(source.url).toBe('')
    expect(source.excerpt.length).toBe(20000)
  })
})
