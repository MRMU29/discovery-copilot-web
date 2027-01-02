// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useActiveProjects, useProjects } from '@/app/hooks/useProjects'
import { db, resetDb } from '@/db/db'
import { projectSchema } from '@/schemas/entities'
import {
  createProject,
  listActiveProjects,
  listAllProjects,
  listDeletedProjects,
  listProjectIndex,
  setProjectArchived,
  softDeleteProject,
} from '@/services/projects'

const NOW_ISO = '2026-12-30T12:00:00.000Z'

function projectRow(overrides: Record<string, unknown>) {
  return projectSchema.parse({
    id: 'p1',
    name: '项目一',
    status: 'active',
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  })
}

/** Count full-table reads of the `projects` store (same pattern as dashboard-readings). */
function spyProjectReads() {
  const counts = { projects: 0 }
  const original = db.projects.toArray.bind(db.projects)
  const spy = vi.spyOn(db.projects, 'toArray').mockImplementation((() => {
    counts.projects += 1
    return original()
  }) as never)
  return { counts, spy }
}

beforeEach(async () => {
  await resetDb()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('project index · 单次扫描原语', () => {
  it('useProjects() 对 projects 表只读 1 次，分出 all / active / archived / deleted', async () => {
    await db.projects.bulkPut([
      projectRow({ id: 'p-active' }),
      projectRow({ id: 'p-archived', status: 'archived' }),
      projectRow({ id: 'p-deleted', deletedAt: NOW_ISO }),
      projectRow({ id: 'p-archived-deleted', status: 'archived', deletedAt: NOW_ISO }),
    ])
    const { counts, spy } = spyProjectReads()
    try {
      const { result } = renderHook(() => useProjects())
      await waitFor(() => expect(result.current).toBeDefined())
      const index = result.current!
      expect(index.all.map((p) => p.id).sort()).toEqual([
        'p-active',
        'p-archived',
        'p-archived-deleted',
        'p-deleted',
      ])
      expect(index.active.map((p) => p.id)).toEqual(['p-active'])
      expect(index.archived.map((p) => p.id)).toEqual(['p-archived'])
      // Recycle bin wins over archived: deleted rows never leak into live buckets.
      expect(index.deleted.map((p) => p.id).sort()).toEqual(['p-archived-deleted', 'p-deleted'])
      expect(counts.projects).toBe(1)
    } finally {
      spy.mockRestore()
    }
  })

  it('useActiveProjects() 仍只读 1 次，返回未删除项目（归档包含在内）', async () => {
    await db.projects.bulkPut([
      projectRow({ id: 'p-active' }),
      projectRow({ id: 'p-archived', status: 'archived' }),
      projectRow({ id: 'p-deleted', deletedAt: NOW_ISO }),
    ])
    const { counts, spy } = spyProjectReads()
    try {
      const { result } = renderHook(() => useActiveProjects())
      await waitFor(() => expect(result.current).toBeDefined())
      expect(result.current!.map((p) => p.id).sort()).toEqual(['p-active', 'p-archived'])
      expect(counts.projects).toBe(1)
    } finally {
      spy.mockRestore()
    }
  })

  it('listActiveProjects / listDeletedProjects / listAllProjects 是 listProjectIndex 的薄派生', async () => {
    await db.projects.bulkPut([
      projectRow({ id: 'p-active' }),
      projectRow({ id: 'p-archived', status: 'archived' }),
      projectRow({ id: 'p-deleted', deletedAt: NOW_ISO }),
    ])
    const { counts, spy } = spyProjectReads()
    try {
      const index = await listProjectIndex()
      const active = await listActiveProjects()
      const deleted = await listDeletedProjects()
      const all = await listAllProjects()
      expect(index.active.map((p) => p.id)).toEqual(['p-active'])
      expect(index.archived.map((p) => p.id)).toEqual(['p-archived'])
      expect(index.deleted.map((p) => p.id)).toEqual(['p-deleted'])
      // listActiveProjects keeps its historical meaning: "not in the recycle bin".
      expect(active.map((p) => p.id).sort()).toEqual(['p-active', 'p-archived'])
      expect(deleted.map((p) => p.id)).toEqual(['p-deleted'])
      expect(all.map((p) => p.id).sort()).toEqual(['p-active', 'p-archived', 'p-deleted'])
      // One table scan per public call — derivations never re-read the store.
      expect(counts.projects).toBe(4)
    } finally {
      spy.mockRestore()
    }
  })
})

describe('project index · live 重算', () => {
  it('归档 / 软删除后各桶随之移动，all 保持完整', async () => {
    const p1 = await createProject({ name: '活项目' })
    const p2 = await createProject({ name: '将归档' })
    const p3 = await createProject({ name: '将删除' })
    const { result } = renderHook(() => useProjects())
    await waitFor(() => expect(result.current).toBeDefined())
    expect(result.current!.active).toHaveLength(3)
    expect(result.current!.archived).toEqual([])
    expect(result.current!.deleted).toEqual([])

    await act(async () => {
      await setProjectArchived(p2.id, true)
    })
    await waitFor(() => expect(result.current?.archived.map((p) => p.id)).toEqual([p2.id]))
    expect(result.current?.active.map((p) => p.id).sort()).toEqual([p1.id, p3.id].sort())

    await act(async () => {
      await softDeleteProject(p3.id)
    })
    await waitFor(() => expect(result.current?.deleted.map((p) => p.id)).toEqual([p3.id]))
    expect(result.current?.active.map((p) => p.id)).toEqual([p1.id])
    expect(result.current?.archived.map((p) => p.id)).toEqual([p2.id])
    expect(result.current?.all).toHaveLength(3)
  })
})
