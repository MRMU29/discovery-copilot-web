import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, resetDb } from '@/db/db'
import { repairHealthIssue, scanDataHealth } from '@/services/health'
import type { OstNode } from '@/schemas/entities'
import { createAssumption } from '@/services/assumptions'
import { createExperiment } from '@/services/experiments'
import { createOstNode, deleteOstNode, moveOstNode } from '@/services/ost'
import { createProject } from '@/services/projects'

/**
 * H1 regression: moveOstNode used to declare only `ost_nodes` in its
 * transaction scope while assertLinkedRefs read `assumptions` / `experiments`
 * (Dexie NotFoundError). Editing any linked node from OstNodeForm failed.
 * L5 regression: deleteOstNode / health repairs normalize through readRow.
 */

beforeEach(async () => {
  await resetDb()
})

async function seedLinked() {
  const project = await createProject({ name: 'OST 链接' })
  const assumption = await createAssumption(project.id, {
    type: 'value',
    statement: '用户愿意为按周配送付费',
    impact: 4,
    risk: 3,
    confidence: null,
  })
  const experiment = await createExperiment(project.id, {
    assumptionId: assumption.id,
    hypothesis: '若提供周配则续订率过半',
    method: '假门测试',
  })
  const outcome = await createOstNode(project.id, { type: 'outcome', parentId: null, title: '吃得省心' })
  const opportunity = await createOstNode(project.id, {
    type: 'opportunity',
    parentId: outcome.id,
    title: '没时间做鲜食',
    linkedAssumptionId: assumption.id,
    linkedExperimentId: experiment.id,
  })
  return { project, assumption, experiment, outcome, opportunity }
}

describe('moveOstNode · transaction scope covers linked-ref checks (H1)', () => {
  it('edits a node that is linked to an assumption and an experiment', async () => {
    const { outcome, opportunity, assumption, experiment } = await seedLinked()

    const moved = await moveOstNode(opportunity.id, {
      title: '没时间做鲜食（修改）',
      linkedAssumptionId: assumption.id,
      linkedExperimentId: experiment.id,
      parentId: outcome.id,
    })

    expect(moved.title).toBe('没时间做鲜食（修改）')
    expect(moved.linkedAssumptionId).toBe(assumption.id)
    expect(moved.linkedExperimentId).toBe(experiment.id)
    const stored = await db.ost_nodes.get(opportunity.id)
    expect(stored?.title).toBe('没时间做鲜食（修改）')
    expect(stored?.linkedAssumptionId).toBe(assumption.id)
    expect(stored?.linkedExperimentId).toBe(experiment.id)
  })

  it('allows clearing the links back to null', async () => {
    const { opportunity } = await seedLinked()
    const cleared = await moveOstNode(opportunity.id, {
      linkedAssumptionId: null,
      linkedExperimentId: null,
    })
    expect(cleared.linkedAssumptionId).toBeNull()
    expect(cleared.linkedExperimentId).toBeNull()
  })

  it('still rejects an assumption / experiment from another project with INTEGRITY', async () => {
    const { project, opportunity } = await seedLinked()
    const other = await createProject({ name: '另一个项目' })
    const foreignAssumption = await createAssumption(other.id, {
      type: 'value',
      statement: '别项目的假设',
      impact: 2,
      risk: 2,
    })
    const foreignExperiment = await createExperiment(other.id, {
      hypothesis: '别项目的实验',
      method: '访谈',
    })
    expect(project.id).not.toBe(other.id)

    await expect(
      moveOstNode(opportunity.id, {
        linkedAssumptionId: foreignAssumption.id,
        linkedExperimentId: null,
      }),
    ).rejects.toMatchObject({ code: 'INTEGRITY' })
    await expect(
      moveOstNode(opportunity.id, {
        linkedAssumptionId: null,
        linkedExperimentId: foreignExperiment.id,
      }),
    ).rejects.toMatchObject({ code: 'INTEGRITY' })

    // The failed moves left the original links untouched.
    const stored = await db.ost_nodes.get(opportunity.id)
    expect(stored?.linkedExperimentId).not.toBe(foreignExperiment.id)
  })
})

describe('deleteOstNode / health repair normalize through readRow (L5)', () => {
  it('reports a corrupt OST row as CORRUPT_ROW instead of a raw zod error', async () => {
    const project = await createProject({ name: '坏行' })
    const corrupt = {
      id: 'corrupt-node',
      projectId: project.id,
      type: 'opportunity',
      parentId: null,
      title: '',
      createdAt: '2026-01-01T00:00:00.000Z',
    } as unknown as OstNode
    await db.ost_nodes.put(corrupt)

    await expect(deleteOstNode('corrupt-node')).rejects.toMatchObject({ code: 'CORRUPT_ROW' })
    // Nothing was deleted by the failed attempt.
    expect(await db.ost_nodes.get('corrupt-node')).toBeTruthy()
  })

  it('cycle repair normalizes a legacy OST row and does not fabricate updatedAt', async () => {
    const project = await createProject({ name: '旧行成环' })
    const legacyNode = (id: string, parentId: string | null) =>
      ({
        id,
        projectId: project.id,
        type: 'opportunity',
        parentId,
        title: id,
        linkedAssumptionId: null,
        linkedExperimentId: null,
        createdAt: '2025-06-01T00:00:00.000Z',
        // 旧行缺 sources / position / importance / satisfaction
      }) as unknown as OstNode
    await db.ost_nodes.bulkPut([legacyNode('n1', 'n2'), legacyNode('n2', 'n1')])

    const report = await scanDataHealth()
    const cycle = report.issues.find((issue) => issue.kind === 'cycle')
    expect(cycle).toBeTruthy()

    await repairHealthIssue(cycle!)
    const repaired = (await db.ost_nodes.get(cycle!.entityId)) as Record<string, unknown>
    expect(repaired.parentId).toBeNull()
    expect(repaired.sources).toEqual([])
    expect(repaired.position).toEqual({ x: 0, y: 0 })
    // ostNodeSchema has no updatedAt field — the repair must not inject one.
    expect('updatedAt' in repaired).toBe(false)

    const after = await scanDataHealth()
    expect(after.issues.filter((issue) => issue.kind === 'cycle')).toEqual([])
  })
})
