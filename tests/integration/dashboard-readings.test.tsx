// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BACKUP_REMINDER_DAYS,
  useDashboardReadings,
  type DashboardReadings,
} from '@/app/hooks/useDashboardReadings'
import { db, resetDb } from '@/db/db'
import { RETENTION_MS } from '@/lib/limits'
import {
  assumptionSchema,
  decisionSchema,
  experimentSchema,
  projectSchema,
  settingsRowSchema,
} from '@/schemas/entities'
import { createAssumption } from '@/services/assumptions'
import { runWidgetQuery } from '@/services/plugin-metrics'
import { setProjectArchived } from '@/services/projects'
import { updateSettings } from '@/services/settings'

const DAY_MS = 24 * 60 * 60 * 1000
const NOW_MS = Date.parse('2026-12-30T12:00:00.000Z')
const NOW_ISO = new Date(NOW_MS).toISOString()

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

function assumptionRow(overrides: Record<string, unknown>) {
  return assumptionSchema.parse({
    id: 'a1',
    projectId: 'p1',
    type: 'value',
    statement: '待验证假设',
    impact: 5,
    risk: 5,
    confidence: 0.3,
    priorityScore: 30,
    status: 'open',
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  })
}

function experimentRow(overrides: Record<string, unknown>) {
  return experimentSchema.parse({
    id: 'e1',
    projectId: 'p1',
    hypothesis: '假设',
    method: '访谈',
    status: 'running',
    outcome: null,
    evidenceType: 'quote',
    evidenceStrength: 'strong',
    updatedAt: NOW_ISO,
    createdAt: NOW_ISO,
    ...overrides,
  })
}

function decisionRow(overrides: Record<string, unknown>) {
  return decisionSchema.parse({
    id: 'd1',
    projectId: 'p1',
    statement: '决策',
    decidedAt: NOW_ISO,
    status: 'active',
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  })
}

async function seedSettings(lastBackupAt: string | null) {
  await db.settings.put(
    settingsRowSchema.parse({ key: 'app', lastBackupAt, updatedAt: NOW_ISO }),
  )
}

async function renderReadings(): Promise<{ current: DashboardReadings }> {
  const { result } = renderHook(() => useDashboardReadings())
  await waitFor(() => {
    expect(result.current).toBeDefined()
    expect(result.current?.pending).toBeDefined()
    expect(result.current?.pulse).toBeDefined()
  })
  return result as { current: DashboardReadings }
}

beforeEach(async () => {
  await resetDb()
  vi.spyOn(Date, 'now').mockReturnValue(NOW_MS)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('useDashboardReadings · 首页读数聚合接缝', () => {
  it('六张表每张只读一次（含 settings 与三个跨项目列表）', async () => {
    await db.projects.put(projectRow({ id: 'p1' }))
    await db.assumptions.put(assumptionRow({ id: 'a1', projectId: 'p1' }))
    await db.experiments.put(experimentRow({ id: 'e1', projectId: 'p1' }))
    await db.decisions.put(decisionRow({ id: 'd1', projectId: 'p1' }))
    await seedSettings(null)

    const counts = { projects: 0, assumptions: 0, experiments: 0, decisions: 0, settings: 0 }
    const originalProjects = db.projects.toArray.bind(db.projects)
    const originalAssumptions = db.assumptions.toArray.bind(db.assumptions)
    const originalExperiments = db.experiments.toArray.bind(db.experiments)
    const originalDecisions = db.decisions.toArray.bind(db.decisions)
    const originalSettings = db.settings.get.bind(db.settings)

    const spies = [
      vi.spyOn(db.projects, 'toArray').mockImplementation((() => {
        counts.projects += 1
        return originalProjects()
      }) as never),
      vi.spyOn(db.assumptions, 'toArray').mockImplementation((() => {
        counts.assumptions += 1
        return originalAssumptions()
      }) as never),
      vi.spyOn(db.experiments, 'toArray').mockImplementation((() => {
        counts.experiments += 1
        return originalExperiments()
      }) as never),
      vi.spyOn(db.decisions, 'toArray').mockImplementation((() => {
        counts.decisions += 1
        return originalDecisions()
      }) as never),
      vi.spyOn(db.settings, 'get').mockImplementation(((key: string) => {
        counts.settings += 1
        return originalSettings(key)
      }) as never),
    ]

    try {
      const readings = await renderReadings()
      expect(readings.current.active.map((p) => p.id)).toEqual(['p1'])
      expect(readings.current.pending?.top).toHaveLength(1)
      expect(counts).toEqual({
        projects: 1,
        assumptions: 1,
        experiments: 1,
        decisions: 1,
        settings: 1,
      })
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
  })

  it('写入后 live 重算：归档切换、待办新增与备份时间更新', async () => {
    await db.projects.bulkPut([
      projectRow({ id: 'p1', name: '活跃项目' }),
      projectRow({ id: 'p2', name: '归档项目', status: 'archived' }),
    ])
    await db.assumptions.put(assumptionRow({ id: 'a1', projectId: 'p1' }))
    await db.experiments.put(experimentRow({ id: 'e1', projectId: 'p1' }))
    await db.decisions.put(decisionRow({ id: 'd1', projectId: 'p1' }))
    await seedSettings(new Date(NOW_MS - 29 * DAY_MS).toISOString())

    const result = renderHook(() => useDashboardReadings())
    await waitFor(() => expect(result.result.current?.pending).toBeDefined())
    expect(result.result.current?.backupReminder).toBe(false)
    expect(result.result.current?.pending?.countsByProject.get('p1')).toBeGreaterThan(0)

    await act(async () => {
      await createAssumption('p1', {
        type: 'value',
        statement: '新增待办假设',
        impact: 5,
        risk: 5,
        confidence: 0.2,
      })
    })
    await waitFor(() => expect(result.result.current?.pulse?.openAssumptions).toBe(2))

    await act(async () => {
      await setProjectArchived('p1', true)
    })
    await waitFor(() => expect(result.result.current?.active).toHaveLength(0))
    expect(result.result.current?.archived.map((p) => p.id).sort()).toEqual(['p1', 'p2'])
    await waitFor(() => expect(result.result.current?.pulse?.activeProjects).toBe(0))
    await waitFor(() =>
      expect(result.result.current?.pending?.countsByProject.has('p1')).toBe(false),
    )

    await act(async () => {
      await updateSettings({ lastBackupAt: new Date(NOW_MS - 30 * DAY_MS).toISOString() })
    })
    await waitFor(() => expect(result.result.current?.backupAgeDays).toBe(30))
    expect(result.result.current?.backupReminder).toBe(true)
    expect(result.result.current?.pulse?.activeProjects).toBe(0)
    expect(result.result.current?.pending?.countsByProject.has('p1')).toBe(false)
  })

  it('渐进加载：核心读数先返回，待办/脉搏不阻塞整页；undefined 加载态保持', async () => {
    await db.projects.put(projectRow({ id: 'p1', name: '活跃项目' }))
    await seedSettings(NOW_ISO)

    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const originalAssumptions = db.assumptions.toArray.bind(db.assumptions)
    const assumptionSpy = vi.spyOn(db.assumptions, 'toArray').mockImplementation((async () => {
      await gate
      return originalAssumptions()
    }) as never)

    const { result } = renderHook(() => useDashboardReadings())
    expect(result.current).toBeUndefined()

    await waitFor(() => expect(result.current?.active.map((p) => p.id)).toEqual(['p1']))
    expect(result.current?.pending).toBeUndefined()
    expect(result.current?.pulse).toBeUndefined()

    await act(async () => {
      release()
    })
    await waitFor(() => expect(result.current?.pending).toBeDefined())
    await waitFor(() => expect(result.current?.pulse).toBeDefined())
    assumptionSpy.mockRestore()
  })

  it('备份提醒：null / 29 天 23 小时 / 30 天整 / 无项目边界', async () => {
    expect(BACKUP_REMINDER_DAYS).toBe(30)

    await seedSettings(null)
    const empty = await renderReadings()
    expect(empty.current.backupAgeDays).toBeNull()
    expect(empty.current.backupReminder).toBe(false)
    cleanup()

    await db.projects.put(projectRow({ id: 'p1' }))
    await seedSettings(null)
    const never = await renderReadings()
    expect(never.current.backupAgeDays).toBeNull()
    expect(never.current.backupReminder).toBe(true)
    cleanup()

    await seedSettings(new Date(NOW_MS - 30 * DAY_MS + 1).toISOString())
    const almost = await renderReadings()
    expect(almost.current.backupAgeDays).toBe(29)
    expect(almost.current.backupReminder).toBe(false)

    await act(async () => {
      await updateSettings({ lastBackupAt: new Date(NOW_MS - 30 * DAY_MS).toISOString() })
    })
    await waitFor(() => expect(almost.current.backupAgeDays).toBe(30))
    expect(almost.current.backupReminder).toBe(true)
  })

  it('archived 过滤：active/归档拆分、待办排除归档、脉搏与 dashboard.summary 同口径', async () => {
    await db.projects.bulkPut([
      projectRow({ id: 'p1', name: '活跃项目' }),
      projectRow({ id: 'p2', name: '归档项目', status: 'archived' }),
      projectRow({ id: 'p3', name: '回收站项目', deletedAt: NOW_ISO }),
    ])
    await db.assumptions.bulkPut([
      assumptionRow({ id: 'a1', projectId: 'p1', status: 'open' }),
      assumptionRow({ id: 'a2', projectId: 'p1', status: 'testing' }),
      assumptionRow({ id: 'a3', projectId: 'p2', status: 'open' }),
    ])
    await db.experiments.bulkPut([
      experimentRow({
        id: 'e1',
        projectId: 'p1',
        status: 'running',
        updatedAt: '2026-12-01T00:00:00.000Z',
      }),
      experimentRow({ id: 'e2', projectId: 'p1', status: 'running', updatedAt: NOW_ISO }),
      experimentRow({ id: 'e3', projectId: 'p1', status: 'completed' }),
      experimentRow({
        id: 'e4',
        projectId: 'p2',
        status: 'running',
        updatedAt: '2026-12-01T00:00:00.000Z',
      }),
    ])
    await db.decisions.bulkPut([
      decisionRow({ id: 'd1', projectId: 'p1' }),
      decisionRow({ id: 'd2', projectId: 'p2' }),
    ])
    await seedSettings(NOW_ISO)

    const readings = await renderReadings()
    expect(readings.current.active.map((p) => p.id)).toEqual(['p1'])
    expect(readings.current.archived.map((p) => p.id)).toEqual(['p2'])
    expect(readings.current.deleted.map((p) => p.id)).toEqual(['p3'])
    expect(readings.current.pending?.countsByProject.has('p2')).toBe(false)
    expect(readings.current.pending?.top.every((row) => row.project.id !== 'p2')).toBe(true)
    expect(readings.current.pending?.countsByProject.get('p1')).toBeGreaterThan(0)

    expect(readings.current.pulse).toEqual({
      projects: 2,
      activeProjects: 1,
      openAssumptions: 2,
      experimentsRunning: 3,
      staleExperiments: 2,
    })

    const widget = (await runWidgetQuery('dashboard.summary', {}, { kind: 'dashboard' })) as Record<
      string,
      number
    >
    expect(widget).toEqual({
      projects: readings.current.pulse?.projects,
      activeProjects: readings.current.pulse?.activeProjects,
      assumptions: 3,
      openAssumptions: readings.current.pulse?.openAssumptions,
      experimentsRunning: readings.current.pulse?.experimentsRunning,
      staleExperiments: readings.current.pulse?.staleExperiments,
    })
  })

  it('旧行缺可选字段：归一化口径下首页待办/脉搏与 dashboard.summary 一致', async () => {
    await db.projects.put(projectRow({ id: 'p1', name: '活跃项目' }))
    // 绕过 zod 直接写一条旧版 assumption 行：缺 confidence / status / priorityScore / sources。
    await db.assumptions.put({
      id: 'a-legacy',
      projectId: 'p1',
      type: 'value',
      statement: '旧行假设',
      impact: 5,
      risk: 4,
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    } as never)
    await seedSettings(NOW_ISO)

    const readings = await renderReadings()
    // 归一化补出 status=open：首页待办与脉搏都看到这条旧行（未归一化的 raw 读法会算成 0）。
    expect(readings.current.pulse?.openAssumptions).toBe(1)
    expect(readings.current.pending?.countsByProject.get('p1')).toBe(1)

    const widget = (await runWidgetQuery('dashboard.summary', {}, { kind: 'dashboard' })) as Record<
      string,
      number
    >
    expect(widget).toEqual({
      projects: readings.current.pulse?.projects,
      activeProjects: readings.current.pulse?.activeProjects,
      assumptions: 1,
      openAssumptions: readings.current.pulse?.openAssumptions,
      experimentsRunning: readings.current.pulse?.experimentsRunning,
      staleExperiments: readings.current.pulse?.staleExperiments,
    })
  })

  it('deleted daysLeft：按保留期向上取整，过期钳到 0，且不进入 active/archived/pulse', async () => {
    await db.projects.bulkPut([
      projectRow({ id: 'p1', name: '活跃项目' }),
      projectRow({
        id: 'p2',
        name: '剩 20 天',
        deletedAt: new Date(NOW_MS - 10 * DAY_MS).toISOString(),
      }),
      projectRow({
        id: 'p3',
        name: '剩半天',
        deletedAt: new Date(NOW_MS - RETENTION_MS + 12 * 60 * 60 * 1000).toISOString(),
      }),
      projectRow({
        id: 'p4',
        name: '已过期',
        deletedAt: new Date(NOW_MS - RETENTION_MS - DAY_MS).toISOString(),
      }),
    ])
    await seedSettings(NOW_ISO)

    const readings = await renderReadings()
    expect(readings.current.active.map((p) => p.id)).toEqual(['p1'])
    expect(readings.current.archived).toEqual([])
    const daysLeft = Object.fromEntries(
      readings.current.deleted.map((p) => [p.id, p.daysLeft]),
    )
    expect(daysLeft).toEqual({ p2: 20, p3: 1, p4: 0 })
    expect(readings.current.pulse?.projects).toBe(1)
  })
})
