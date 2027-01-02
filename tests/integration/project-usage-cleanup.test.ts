import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, resetDb } from '@/db/db'
import { recordAiRequest } from '@/services/ai-usage'
import { createAssumption, listAssumptionsByProject } from '@/services/assumptions'
import { createProject, deleteProjectCascade, deleteProjectChildren } from '@/services/projects'

/**
 * L14: ai_requests is local-only and never part of .dcopilot, so project
 * cleanup has to clear its rows explicitly — otherwise an overwritten project
 * leaves dangling usage rows that portfolio review keeps counting.
 */

function usage(projectId: string | null) {
  return recordAiRequest({
    providerId: 'prov',
    projectId,
    model: 'model',
    kind: 'text',
    promptId: 'chat',
    promptVersion: '1',
    inputTokens: 10,
    outputTokens: 5,
    estimatedUsd: 0.01,
    status: 'ok',
    errorCode: null,
    durationMs: 100,
    createdAt: '2026-12-20T00:00:00.000Z',
  })
}

beforeEach(async () => {
  await resetDb()
})

describe('项目清理同时清 ai_requests（L14）', () => {
  it('deleteProjectChildren 只删该项目的用量行，别的项目与全局调用不受影响', async () => {
    const p1 = await createProject({ name: '项目一' })
    const p2 = await createProject({ name: '项目二' })
    await createAssumption(p1.id, { type: 'value', statement: '项目一假设', impact: 2, risk: 2 })
    await usage(p1.id)
    await usage(p1.id)
    await usage(p2.id)
    await usage(null)

    await deleteProjectChildren(p1.id)

    expect(await db.ai_requests.where('projectId').equals(p1.id).count()).toBe(0)
    expect(await db.ai_requests.where('projectId').equals(p2.id).count()).toBe(1)
    expect(await db.ai_requests.filter((row) => row.projectId === null).count()).toBe(1)
    expect(await listAssumptionsByProject(p1.id)).toEqual([])
    // 子行清理不动项目本体
    expect(await db.projects.get(p1.id)).toBeTruthy()
  })

  it('deleteProjectCascade 一并清除该项目的用量行', async () => {
    const p1 = await createProject({ name: '项目一' })
    const p2 = await createProject({ name: '项目二' })
    await usage(p1.id)
    await usage(p2.id)

    await deleteProjectCascade(p1.id)

    expect(await db.projects.get(p1.id)).toBeUndefined()
    expect(await db.ai_requests.where('projectId').equals(p1.id).count()).toBe(0)
    expect(await db.ai_requests.where('projectId').equals(p2.id).count()).toBe(1)
  })

  it('调用方事务未声明 ai_requests 时不抛错，退回只清理项目子表', async () => {
    const p1 = await createProject({ name: '覆盖导入模拟' })
    await createAssumption(p1.id, { type: 'value', statement: '将被清掉', impact: 2, risk: 2 })
    await usage(p1.id)

    await expect(
      db.transaction(
        'rw',
        [db.assumptions, db.experiments, db.ost_nodes, db.reports, db.decisions, db.score_events],
        async () => {
          await deleteProjectChildren(p1.id)
        },
      ),
    ).resolves.toBeUndefined()
    expect(await listAssumptionsByProject(p1.id)).toEqual([])
    // 用量行留给调用方事务处理（导入路径把 ai_requests 纳入作用域后即正常清理）
    expect(await db.ai_requests.where('projectId').equals(p1.id).count()).toBe(1)
  })
})
