import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, resetDb } from '@/db/db'
import { CAPS } from '@/lib/limits'
import { decisionSchema } from '@/schemas/entities'
import { createAssumption } from '@/services/assumptions'
import {
  createExperiment,
  deleteExperiment,
  getExperiment,
  listAllExperiments,
  listExperimentsByProject,
  updateExperiment,
} from '@/services/experiments'
import { createProject, deleteProjectCascade } from '@/services/projects'

/**
 * 实验服务：写入校验、引用完整性、容量上限、读取排序、删除时的引用清理。
 * 不测 UI —— 看板分组逻辑在 experiment-board.test.ts 单独覆盖。
 */

beforeEach(async () => {
  await resetDb()
})

async function seed(): Promise<{ projectId: string; assumptionId: string }> {
  const project = await createProject({ name: '实验项目' })
  const assumption = await createAssumption(project.id, {
    statement: '用户愿意为自动对账付费',
    type: 'value',
    impact: 4,
    risk: 3,
    confidence: null,
  })
  return { projectId: project.id, assumptionId: assumption.id }
}

describe('createExperiment', () => {
  it('写入后字段齐全，默认 status=planned，outcome/证据字段为 null', async () => {
    const { projectId, assumptionId } = await seed()

    const row = await createExperiment(projectId, {
      assumptionId,
      hypothesis: '付费意愿足够覆盖开发成本',
      method: '假门测试 + 定价页点击率',
    })

    expect(row.id).toBeTruthy()
    expect(row.projectId).toBe(projectId)
    expect(row.assumptionId).toBe(assumptionId)
    expect(row.status).toBe('planned')
    expect(row.outcome).toBeNull()
    expect(row.evidenceType).toBeNull()
    expect(row.evidenceStrength).toBeNull()
    expect(row.sources).toEqual([])
    expect(row.createdAt).toBe(row.updatedAt)
  })

  it('不挂假设时 assumptionId 为 null', async () => {
    const project = await createProject({ name: '无假设项目' })

    const row = await createExperiment(project.id, {
      hypothesis: '独立实验',
      method: '访谈',
    })

    expect(row.assumptionId).toBeNull()
  })

  it('项目不存在时抛 NOT_FOUND', async () => {
    await expect(
      createExperiment('missing-project', { hypothesis: 'x', method: 'y' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('项目已在回收站时抛 NOT_FOUND（不能给已删项目加实验）', async () => {
    const project = await createProject({ name: '待删项目' })
    await db.projects.update(project.id, { deletedAt: '2026-12-14T00:00:00.000Z' })

    await expect(
      createExperiment(project.id, { hypothesis: 'x', method: 'y' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('关联的假设不存在时抛 INTEGRITY', async () => {
    const project = await createProject({ name: '项目' })

    await expect(
      createExperiment(project.id, {
        assumptionId: 'missing-assumption',
        hypothesis: 'x',
        method: 'y',
      }),
    ).rejects.toMatchObject({ code: 'INTEGRITY' })
  })

  it('关联的假设属于别的项目时抛 INTEGRITY（跨项目引用必须拦住）', async () => {
    const a = await createProject({ name: '项目A' })
    const b = await createProject({ name: '项目B' })
    const foreign = await createAssumption(b.id, {
      statement: 'B 的假设',
      type: 'value',
      impact: 3,
      risk: 3,
      confidence: null,
    })

    await expect(
      createExperiment(a.id, {
        assumptionId: foreign.id,
        hypothesis: 'x',
        method: 'y',
      }),
    ).rejects.toMatchObject({ code: 'INTEGRITY' })
  })

  it('达到单项目实验上限时抛 CAPACITY_LIMIT', async () => {
    const { projectId } = await seed()

    // 直接批量灌到上限，避免跑 100 次事务。
    const rows = Array.from({ length: CAPS.experiments }, (_, i) => ({
      id: `e-${i}`,
      projectId,
      assumptionId: null,
      hypothesis: `h${i}`,
      method: 'm',
      status: 'planned' as const,
      createdAt: '2026-12-14T00:00:00.000Z',
      updatedAt: '2026-12-14T00:00:00.000Z',
    }))
    await db.experiments.bulkPut(rows as never)
    expect(await db.experiments.count()).toBe(CAPS.experiments)

    await expect(
      createExperiment(projectId, { hypothesis: '超限', method: 'm' }),
    ).rejects.toMatchObject({ code: 'CAPACITY_LIMIT' })
  })

  it('hypothesis 为空串时被 schema 拒绝（min(1)）', async () => {
    const { projectId } = await seed()

    await expect(
      createExperiment(projectId, { hypothesis: '', method: 'm' }),
    ).rejects.toThrow()
  })
})

describe('updateExperiment', () => {
  it('部分更新不影响未传字段，updatedAt 前进', async () => {
    const { projectId } = await seed()
    const row = await createExperiment(projectId, {
      hypothesis: '原始假设',
      method: '原始方法',
      successCriteria: '点击率 > 5%',
    })

    const patched = await updateExperiment(row.id, { status: 'running' })

    expect(patched.status).toBe('running')
    expect(patched.hypothesis).toBe('原始假设')
    expect(patched.method).toBe('原始方法')
    expect(patched.successCriteria).toBe('点击率 > 5%')
    expect(patched.createdAt).toBe(row.createdAt)
  })

  it('实验不存在时抛 NOT_FOUND', async () => {
    await expect(updateExperiment('missing', { status: 'running' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
  })

  it('改挂到别的项目的假设时抛 INTEGRITY', async () => {
    const { projectId } = await seed()
    const other = await createProject({ name: '另一个项目' })
    const foreign = await createAssumption(other.id, {
      statement: '外项目假设',
      type: 'value',
      impact: 3,
      risk: 3,
      confidence: null,
    })
    const row = await createExperiment(projectId, { hypothesis: 'h', method: 'm' })

    await expect(
      updateExperiment(row.id, { assumptionId: foreign.id }),
    ).rejects.toMatchObject({ code: 'INTEGRITY' })
  })

  it('改挂到同项目内的假设成功', async () => {
    const { projectId, assumptionId } = await seed()
    const second = await createAssumption(projectId, {
      statement: '第二个假设',
      type: 'value',
      impact: 3,
      risk: 2,
      confidence: null,
    })
    const row = await createExperiment(projectId, { assumptionId, hypothesis: 'h', method: 'm' })

    const patched = await updateExperiment(row.id, { assumptionId: second.id })
    expect(patched.assumptionId).toBe(second.id)
  })

  it('assumptionId 未变时不触发引用校验（避免无谓查询与误报）', async () => {
    const { projectId, assumptionId } = await seed()
    const row = await createExperiment(projectId, { assumptionId, hypothesis: 'h', method: 'm' })

    const patched = await updateExperiment(row.id, {
      assumptionId,
      status: 'completed',
      outcome: 'supported',
    })
    expect(patched.assumptionId).toBe(assumptionId)
    expect(patched.outcome).toBe('supported')
  })

  it('可写入证据标注与预演决策字段', async () => {
    const { projectId } = await seed()
    const row = await createExperiment(projectId, { hypothesis: 'h', method: 'm' })

    const patched = await updateExperiment(row.id, {
      evidenceType: 'quote',
      evidenceStrength: 'strong',
      ifSupported: '立刻开发',
      ifRefuted: '放弃这条线',
    })

    expect(patched.evidenceType).toBe('quote')
    expect(patched.evidenceStrength).toBe('strong')
    expect(patched.ifSupported).toBe('立刻开发')
    expect(patched.ifRefuted).toBe('放弃这条线')
  })
})

describe('getExperiment', () => {
  it('存在时返回规范化后的行', async () => {
    const { projectId } = await seed()
    const row = await createExperiment(projectId, { hypothesis: 'h', method: 'm' })

    const got = await getExperiment(row.id)
    expect(got.id).toBe(row.id)
    expect(got.hypothesis).toBe('h')
  })

  it('不存在时抛 NOT_FOUND', async () => {
    await expect(getExperiment('missing')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('行损坏（缺必填字段）时抛 CORRUPT_ROW，而不是静默返回脏数据', async () => {
    const { projectId } = await seed()
    const row = await createExperiment(projectId, { hypothesis: 'h', method: 'm' })
    // 绕过 service 直接写一条坏行，模拟历史脏数据 / 手工改库。
    await db.experiments.put({ id: row.id, projectId, hypothesis: '', method: 'm' } as never)

    await expect(getExperiment(row.id)).rejects.toMatchObject({ code: 'CORRUPT_ROW' })
  })
})

describe('listExperimentsByProject', () => {
  it('只返回本项目实验，按 createdAt 倒序', async () => {
    const { projectId } = await seed()
    const other = await createProject({ name: '别的项目' })

    await db.experiments.bulkPut([
      {
        id: 'e-old',
        projectId,
        assumptionId: null,
        hypothesis: '旧',
        method: 'm',
        status: 'planned',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 'e-new',
        projectId,
        assumptionId: null,
        hypothesis: '新',
        method: 'm',
        status: 'planned',
        createdAt: '2026-12-10T00:00:00.000Z',
        updatedAt: '2026-12-10T00:00:00.000Z',
      },
      {
        id: 'e-other',
        projectId: other.id,
        assumptionId: null,
        hypothesis: '别家的',
        method: 'm',
        status: 'planned',
        createdAt: '2026-12-05T00:00:00.000Z',
        updatedAt: '2026-12-05T00:00:00.000Z',
      },
    ] as never)

    const list = await listExperimentsByProject(projectId)

    expect(list.map((e) => e.id)).toEqual(['e-new', 'e-old'])
  })

  it('空项目返回空数组', async () => {
    const project = await createProject({ name: '空项目' })
    expect(await listExperimentsByProject(project.id)).toEqual([])
  })
})

describe('listAllExperiments', () => {
  it('跨项目返回全部实验（工作台待办用）', async () => {
    const a = await createProject({ name: 'A' })
    const b = await createProject({ name: 'B' })
    await createExperiment(a.id, { hypothesis: 'a1', method: 'm' })
    await createExperiment(b.id, { hypothesis: 'b1', method: 'm' })

    const all = await listAllExperiments()
    expect(all).toHaveLength(2)
    expect(all.map((e) => e.hypothesis).sort()).toEqual(['a1', 'b1'])
  })
})

describe('deleteExperiment', () => {
  it('删除后查不到', async () => {
    const { projectId } = await seed()
    const row = await createExperiment(projectId, { hypothesis: 'h', method: 'm' })

    await deleteExperiment(row.id)

    expect(await db.experiments.get(row.id)).toBeUndefined()
  })

  it('实验不存在时抛 NOT_FOUND', async () => {
    await expect(deleteExperiment('missing')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('解除 OST 节点对该实验的引用（节点保留，只断链）', async () => {
    const { projectId } = await seed()
    const experiment = await createExperiment(projectId, { hypothesis: 'h', method: 'm' })
    // 直接写库：本用例测的是 deleteExperiment 的断链，不是 OST 的层级规则
    // （experiment 节点必须先有 solution 父节点，那是 ost-rules.test.ts 的范围）。
    await db.ost_nodes.put({
      id: 'node-1',
      projectId,
      type: 'experiment',
      parentId: 'solution-1',
      title: '挂实验的节点',
      linkedExperimentId: experiment.id,
      createdAt: '2026-12-14T00:00:00.000Z',
    } as never)
    expect((await db.ost_nodes.get('node-1'))?.linkedExperimentId).toBe(experiment.id)

    await deleteExperiment(experiment.id)

    const after = await db.ost_nodes.get('node-1')
    expect(after).toBeTruthy()
    expect(after?.linkedExperimentId).toBeNull()
  })

  it('从决策的 linkedExperimentIds 中摘掉该 id，决策行本身保留', async () => {
    const { projectId } = await seed()
    const experiment = await createExperiment(projectId, { hypothesis: 'h', method: 'm' })
    await db.decisions.put(
      decisionSchema.parse({
        id: 'd1',
        projectId,
        statement: '先跑这个实验',
        decidedAt: '2026-12-14T00:00:00.000Z',
        linkedExperimentIds: [experiment.id, 'other-exp'],
        createdAt: '2026-12-14T00:00:00.000Z',
        updatedAt: '2026-12-14T00:00:00.000Z',
      }),
    )

    await deleteExperiment(experiment.id)

    const decision = await db.decisions.get('d1')
    expect(decision).toBeTruthy()
    expect(decision?.linkedExperimentIds).toEqual(['other-exp'])
  })

  it('决策未引用该实验时跳过，不改写决策行', async () => {
    const { projectId } = await seed()
    const experiment = await createExperiment(projectId, { hypothesis: 'h', method: 'm' })
    await db.decisions.put(
      decisionSchema.parse({
        id: 'd-unrelated',
        projectId,
        statement: '与本实验无关的决策',
        decidedAt: '2026-12-14T00:00:00.000Z',
        createdAt: '2026-12-14T00:00:00.000Z',
        updatedAt: '2026-12-14T00:00:00.000Z',
      }),
    )

    await deleteExperiment(experiment.id)

    // 未引用 → continue 跳过 → 整行原样保留（含 updatedAt 不被刷新）。
    const decision = await db.decisions.get('d-unrelated')
    expect(decision?.linkedExperimentIds).toEqual([])
    expect(decision?.updatedAt).toBe('2026-12-14T00:00:00.000Z')
  })

  it('别的项目的决策不受影响', async () => {
    const { projectId } = await seed()
    const other = await createProject({ name: '别的项目' })
    const experiment = await createExperiment(projectId, { hypothesis: 'h', method: 'm' })
    await db.decisions.put(
      decisionSchema.parse({
        id: 'd-other',
        projectId: other.id,
        statement: '别的项目的决策',
        decidedAt: '2026-12-14T00:00:00.000Z',
        linkedExperimentIds: [experiment.id],
        createdAt: '2026-12-14T00:00:00.000Z',
        updatedAt: '2026-12-14T00:00:00.000Z',
      }),
    )

    await deleteExperiment(experiment.id)

    // 实现按 projectId 过滤决策，所以跨项目引用的 id 不会被清 —— 记录当前行为。
    const decision = await db.decisions.get('d-other')
    expect(decision?.linkedExperimentIds).toEqual([experiment.id])
  })
})

describe('删除项目时的级联（deleteProjectCascade）', () => {
  it('级联删除项目下的实验，不留孤儿行', async () => {
    const { projectId } = await seed()
    await createExperiment(projectId, { hypothesis: 'h1', method: 'm' })
    await createExperiment(projectId, { hypothesis: 'h2', method: 'm' })

    await deleteProjectCascade(projectId)

    expect(await db.experiments.where('projectId').equals(projectId).count()).toBe(0)
  })
})
