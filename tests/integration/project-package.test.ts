// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import 'fake-indexeddb/auto'
import { db, resetDb } from '@/db/db'
import { buildProjectPackageDocument } from '@/lib/project-export'
import type { Assumption } from '@/schemas/entities'
import { buildProjectPackage } from '@/services/project-package'
import { createAssumption, listAssumptionsByProject } from '@/services/assumptions'
import { createExperiment } from '@/services/experiments'
import { createProject, softDeleteProject } from '@/services/projects'
import { createReport } from '@/services/reports'
import { createOstNode } from '@/services/ost'
import { addResearchSource, assumptionOwner, ostNodeOwner } from '@/services/research'

beforeEach(async () => {
  await resetDb()
})

describe('buildProjectPackage', () => {
  it('aggregates every project table into one self-contained file', async () => {
    const project = await createProject({ name: '宠物鲜食' })
    await createAssumption(project.id, {
      type: 'value',
      statement: '用户愿意为订阅付费',
      impact: 4,
      risk: 5,
    })
    await createExperiment(project.id, {
      hypothesis: '若提供试吃则转化提升',
      method: '假门测试',
      status: 'completed',
      outcome: 'supported',
      metric: '转化率',
      actualValue: '12%',
    })
    await createReport(project.id, { title: '发现报告', content: '## 背景\n订阅制宠物鲜食' })

    const result = await buildProjectPackage(project.id)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.fileName).toBe('宠物鲜食-package.html')
    expect(result.bytes).toBeGreaterThan(0)
    expect(result.bytes).toBeLessThan(2 * 1024 * 1024)
    expect(result.html).toContain('宠物鲜食')
    expect(result.html).toContain('用户愿意为订阅付费')
    expect(result.html).toContain('订阅制宠物鲜食')
    expect(result.html).toContain('假门测试')
  })

  it('cites assumption and opportunity sources in the package', async () => {
    const project = await createProject({ name: '证据溯源' })
    const assumption = await createAssumption(project.id, {
      type: 'value',
      statement: '用户愿意为每周订阅付费',
      impact: 4,
      risk: 5,
    })
    await addResearchSource(assumptionOwner(assumption), {
      title: '访谈 01：付费意愿',
      excerpt: '一个月多花两三百能省下周末，我觉得值。',
    })
    const outcome = await createOstNode(project.id, { type: 'outcome', parentId: null, title: '验证需求' })
    const opportunity = await createOstNode(project.id, {
      type: 'opportunity',
      parentId: outcome.id,
      title: '没时间自制鲜食',
    })
    await addResearchSource(ostNodeOwner(opportunity), {
      title: '访谈 02：时间成本',
      excerpt: '下班到家都八点了，一周就放弃了。',
    })

    const result = await buildProjectPackage(project.id)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.html).toContain('<th>出处</th>')
    expect(result.html).toContain('访谈 01：付费意愿')
    expect(result.html).toContain('访谈 02：时间成本')
    expect(result.html).toContain('<div class="pkg-ost-sources">')
  })

  it('renders normalized legacy rows with defaults instead of undefined (H2)', async () => {
    const project = await createProject({ name: '旧行归一化' })
    await db.assumptions.put({
      id: 'legacy-a',
      projectId: project.id,
      type: 'value',
      statement: '缺 sources 与 priorityScore 的旧假设',
      impact: 3,
      risk: 2,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    } as unknown as Assumption)

    // 领域对象由归一化读路径给出，渲染层拿到的已经是补齐后的行。
    const assumptions = await listAssumptionsByProject(project.id)
    expect(assumptions[0].sources).toEqual([])
    expect(assumptions[0].priorityScore).toBe(0)
    const html = buildProjectPackageDocument({ project, assumptions, experiments: [], ostNodes: [], reports: [] })
    expect(html).toContain('缺 sources 与 priorityScore 的旧假设')
    expect(html).toContain('<td>0</td>')
    expect(html).not.toContain('>undefined<')
  })

  it('refuses a missing project', async () => {
    await expect(buildProjectPackage('nope')).resolves.toEqual({
      ok: false,
      reason: 'not-found',
      bytes: 0,
    })
  })

  it('refuses a project in the recycle bin', async () => {
    const project = await createProject({ name: '已删除' })
    await softDeleteProject(project.id)
    const result = await buildProjectPackage(project.id)
    expect(result).toMatchObject({ ok: false, reason: 'not-found' })
  })
})
