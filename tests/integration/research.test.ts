import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, resetDb } from '@/db/db'
import { createProject } from '@/services/projects'
import { createAssumption } from '@/services/assumptions'
import { createExperiment } from '@/services/experiments'
import { createOstNode } from '@/services/ost'
import {
  addResearchSource,
  applyResearchSummary,
  assumptionOwner,
  buildSource,
  canAddSource,
  CLONED_SOURCE_EXCERPT_MAX,
  cloneResearchSource,
  experimentOwner,
  ostNodeOwner,
  removeResearchSource,
  type ResearchOwner,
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
  const assumption = await createAssumption(project.id, {
    statement: '用户愿意为每周订阅付费',
    type: 'value',
    impact: 4,
    risk: 3,
    confidence: null,
  })
  const outcome = await createOstNode(project.id, { type: 'outcome', parentId: null, title: '养宠家庭吃得省心' })
  const opportunity = await createOstNode(project.id, {
    type: 'opportunity',
    parentId: outcome.id,
    title: '想喂鲜食但没时间做',
  })
  return { project, experiment, assumption, opportunity }
}

describe('参考资料（本地素材 + AI 摘要）', () => {
  it('新增素材后随实验一起落库，摘要初始为空', async () => {
    const { experiment } = await seed()
    const updated = await addResearchSource(experimentOwner(experiment), {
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
    const first = await addResearchSource(experimentOwner(experiment), { title: 'A', excerpt: '甲' })
    const second = await addResearchSource({ ...experimentOwner(experiment), sources: first.sources }, { title: 'B', excerpt: '乙' })

    const updated = await applyResearchSummary(
      { ...experimentOwner(experiment), sources: second.sources },
      second.sources[0].id,
      {
        summary: '用户对价格敏感。',
        points: [{ text: '可接受上限约 330 元', quote: '超过 330 我就不会续了' }],
      },
    )

    expect(updated.sources[0].summary).toBe('用户对价格敏感。')
    expect(updated.sources[0].keyPoints[0].quote).toBe('超过 330 我就不会续了')
    expect(updated.sources[1].summary).toBeNull()
  })

  it('删除素材只移除那一条', async () => {
    const { experiment } = await seed()
    const first = await addResearchSource(experimentOwner(experiment), { title: 'A', excerpt: '甲' })
    const second = await addResearchSource({ ...experimentOwner(experiment), sources: first.sources }, { title: 'B', excerpt: '乙' })

    const updated = await removeResearchSource(
      { ...experimentOwner(experiment), sources: second.sources },
      second.sources[0].id,
    )
    expect(updated.sources).toHaveLength(1)
    expect(updated.sources[0].title).toBe('B')
  })

  it('假设 owner：素材写进 assumption.sources，摘要与删除同样生效', async () => {
    const { assumption } = await seed()
    const withSource = await addResearchSource(assumptionOwner(assumption), {
      title: '访谈 01：为什么不自己做饭',
      excerpt: '下班到家都八点了，切肉、配菜、分装再洗一堆碗，一周就放弃了。',
    })

    const stored = await db.assumptions.get(assumption.id)
    expect(stored?.sources).toHaveLength(1)
    expect(stored?.sources[0].title).toBe('访谈 01：为什么不自己做饭')
    // 写素材不该改变优先分或字段本身
    expect(stored?.priorityScore).toBe(assumption.priorityScore)
    expect(stored?.statement).toBe(assumption.statement)

    const summarized = await applyResearchSummary(assumptionOwner(withSource), withSource.sources[0].id, {
      summary: '工作日晚间没时间自制鲜食。',
      points: [{ text: '时间成本高', quote: '一周就放弃了' }],
    })
    expect(summarized.sources[0].summary).toBe('工作日晚间没时间自制鲜食。')
    expect((await db.assumptions.get(assumption.id))?.sources[0].keyPoints[0].quote).toBe('一周就放弃了')

    const removed = await removeResearchSource(assumptionOwner(summarized), summarized.sources[0].id)
    expect(removed.sources).toHaveLength(0)
    expect((await db.assumptions.get(assumption.id))?.sources).toEqual([])
  })

  it('OST 机会 owner：素材写进 ostNode.sources，且不丢标题与位置', async () => {
    const { opportunity } = await seed()
    const withSource = await addResearchSource(ostNodeOwner(opportunity), {
      title: '访谈 02：愿意为什么付钱',
      excerpt: '要是有人按周把配好的鲜食送到家，我肯定订。',
    })

    const stored = await db.ost_nodes.get(opportunity.id)
    expect(stored?.sources).toHaveLength(1)
    expect(stored?.sources[0].title).toBe('访谈 02：愿意为什么付钱')
    expect(stored?.title).toBe(opportunity.title)
    expect(stored?.position).toEqual(opportunity.position)
    expect(stored?.type).toBe('opportunity')

    const summarized = await applyResearchSummary(ostNodeOwner(withSource), withSource.sources[0].id, {
      summary: '对按周配送有付费意向。',
      points: [{ text: '按周搭配送到家就愿意订', quote: '我肯定订' }],
    })
    expect(summarized.sources[0].summary).toBe('对按周配送有付费意向。')

    const removed = await removeResearchSource(ostNodeOwner(summarized), summarized.sources[0].id)
    expect(removed.sources).toHaveLength(0)
    expect((await db.ost_nodes.get(opportunity.id))?.sources).toEqual([])
  })

  it('到达上限后 canAddSource 返回 false', () => {
    const full = Array.from({ length: RESEARCH_SOURCE_MAX }, () => buildSource({ title: 'x' }))
    expect(canAddSource(full)).toBe(false)
    expect(canAddSource([])).toBe(true)
    expect(canAddSource(full.slice(0, RESEARCH_SOURCE_MAX - 1))).toBe(true)
  })

  it('三类 owner 在 20 条上限后都拒绝继续添加', async () => {
    const { experiment, assumption, opportunity } = await seed()
    const full = Array.from({ length: RESEARCH_SOURCE_MAX }, () => buildSource({ title: 'x' }))
    // 上限以库里最新行为准（写路径事务内重读），所以先把满额素材真实落库。
    await db.experiments.put({ ...experiment, sources: full })
    await db.assumptions.put({ ...assumption, sources: full })
    await db.ost_nodes.put({ ...opportunity, sources: full })
    const owners: ResearchOwner[] = [
      experimentOwner(experiment),
      assumptionOwner(assumption),
      ostNodeOwner(opportunity),
    ]
    for (const owner of owners) {
      await expect(addResearchSource(owner, { title: '第二十一条' })).rejects.toMatchObject({
        code: 'CAPACITY_LIMIT',
      })
    }
    // 上限内仍可写入（以假设为例，走真实落库路径）
    await db.assumptions.put({ ...assumption, sources: full.slice(0, RESEARCH_SOURCE_MAX - 1) })
    const updated = await addResearchSource(assumptionOwner(assumption), { title: '第二十条' })
    expect(updated.sources).toHaveLength(RESEARCH_SOURCE_MAX)
  })

  it('并发添加素材不丢：写路径事务内重读最新行再合并（M8）', async () => {
    const { assumption } = await seed()
    const staleOwner = assumptionOwner(assumption) // sources: [] 的旧快照
    await Promise.all([
      addResearchSource(staleOwner, { title: 'A', excerpt: '甲' }),
      addResearchSource(staleOwner, { title: 'B', excerpt: '乙' }),
    ])
    const stored = await db.assumptions.get(assumption.id)
    expect(stored?.sources.map((s) => s.title).sort()).toEqual(['A', 'B'])

    // 删除同样基于最新行：拿旧快照删一条不应把另一条也抹掉
    await removeResearchSource(staleOwner, stored!.sources[0]!.id)
    expect((await db.assumptions.get(assumption.id))?.sources).toHaveLength(1)
  })

  it('buildSource 会裁掉空白并截断超长原文', () => {
    const source = buildSource({ title: '  标题  ', url: '  ', excerpt: 'x'.repeat(30000) })
    expect(source.title).toBe('标题')
    expect(source.url).toBe('')
    expect(source.excerpt.length).toBe(20000)
  })

  it('buildSource 按 schema 上限统一截断 title/url/excerpt，且不劈开代理对（M9）', () => {
    const source = buildSource({
      title: '题'.repeat(301),
      url: 'https://example.com/' + 'a'.repeat(2000),
      excerpt: '文'.repeat(20001),
    })
    expect(source.title).toHaveLength(300)
    expect(source.url).toHaveLength(2000)
    expect(source.excerpt).toHaveLength(20000)

    // 第 20,000 个码元落在代理对中间时回退一位，不产生孤立代理项
    const boundary = buildSource({ title: 't', excerpt: 'a'.repeat(19999) + '😀' })
    expect(boundary.excerpt).toHaveLength(19999)
    expect(/[\uD800-\uDFFF]/.test(boundary.excerpt)).toBe(false)
  })

  it('cloneResearchSource 的克隆原文有界（≤2000），其余字段原样保留（H5）', () => {
    const source = {
      ...buildSource({ title: '访谈 07', url: 'https://example.com/07', excerpt: '原'.repeat(20000) }),
      summary: '摘要',
      keyPoints: [{ text: '要点', quote: '引用' }],
      addedAt: '2026-01-01T00:00:00.000Z',
    }
    const clone = cloneResearchSource(source)
    expect(clone.id).not.toBe(source.id)
    expect(clone.excerpt).toHaveLength(CLONED_SOURCE_EXCERPT_MAX)
    expect(clone.excerpt).toBe('原'.repeat(CLONED_SOURCE_EXCERPT_MAX))
    expect(clone.title).toBe(source.title)
    expect(clone.url).toBe(source.url)
    expect(clone.summary).toBe('摘要')
    expect(clone.keyPoints).toEqual(source.keyPoints)
    expect(clone.addedAt).not.toBe(source.addedAt)
    // 原素材的完整原文不受克隆影响
    expect(source.excerpt).toHaveLength(20000)
  })
})
