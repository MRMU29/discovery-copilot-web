import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, resetDb } from '@/db/db'
import { snapshotsRepo } from '@/db/repositories'
import { CAPS } from '@/lib/limits'
import type { DcopilotFile } from '@/services/backup'
import {
  applyImport,
  buildDcopilotFile,
  createSnapshot,
  parseDcopilotFile,
  pruneSnapshots,
  summarizeImport,
} from '@/services/backup'
import { createAssumption } from '@/services/assumptions'
import { createExperiment } from '@/services/experiments'
import { createOstNode } from '@/services/ost'
import { createProject, updateProject } from '@/services/projects'
import { createReport } from '@/services/reports'
import { getSettings, updateSettings } from '@/services/settings'
import { APP_VERSION } from '../plugins/helpers'

beforeEach(async () => {
  await resetDb()
})

afterEach(() => {
  vi.restoreAllMocks()
})

const t = '2026-10-04T00:00:00.000Z'

async function seedFullProject(name = '项目A') {
  const project = await createProject({ name, description: '描述A' })
  const a1 = await createAssumption(project.id, {
    statement: '中小企业主愿意为自动对账付费',
    type: 'value',
    impact: 4,
    risk: 4,
    confidence: null,
  })
  const e1 = await createExperiment(project.id, {
    assumptionId: a1.id,
    hypothesis: '若放置假门入口则 25% 以上点击',
    method: '假门测试',
    successCriteria: '点击率 ≥ 25%',
    status: 'planned',
  })
  await createOstNode(project.id, {
    type: 'outcome',
    parentId: null,
    title: '对账零负担',
    position: { x: 0, y: 0 },
    linkedAssumptionId: a1.id,
  })
  await createReport(project.id, {
    title: '发现报告',
    content: '## 背景\n正文',
    generatedAt: null,
    generatedSections: [],
  })
  return { project, a1, e1 }
}

const newProjectFile = (): DcopilotFile =>
  ({
    format: 'discovery-copilot',
    formatVersion: 1,
    appVersion: '0.1.0',
    exportedAt: t,
    projects: [
      {
        id: 'p-new',
        name: '全新项目',
        description: '',
        status: 'active',
        createdAt: t,
        updatedAt: t,
        deletedAt: null,
      },
    ],
    assumptions: [],
    experiments: [],
    ostNodes: [],
    reports: [],
    decisions: [],
    settings: null,
  }) as DcopilotFile

describe('buildDcopilotFile (导出 · AC-08)', () => {
  it('exports §7.2 shape with settings, excluding non-portable tables', async () => {
    const { project } = await seedFullProject()
    await updateSettings({ aiMode: 'byok' })
    await db.ai_requests.bulkPut([
      {
        id: 1,
        providerId: 'prov',
        projectId: project.id,
        model: 'm',
        kind: 'json',
        promptId: 'p',
        promptVersion: '1.0.0',
        inputTokens: 1,
        outputTokens: 1,
        estimatedUsd: null,
        status: 'ok',
        errorCode: null,
        durationMs: 5,
        createdAt: t,
      },
    ])

    const file = await buildDcopilotFile('all')
    expect(file.format).toBe('discovery-copilot')
    expect(file.formatVersion).toBe(2)
    expect(file.appVersion).toBe(APP_VERSION)
    expect(file.projects).toHaveLength(1)
    expect(file.assumptions).toHaveLength(1)
    expect(file.experiments).toHaveLength(1)
    expect(file.ostNodes).toHaveLength(1)
    expect(file.reports).toHaveLength(1)
    expect(file.settings?.aiMode).toBe('byok')

    const keys = Object.keys(file)
    expect(keys).not.toContain('score_events')
    expect(keys).not.toContain('ai_requests')
    expect(keys).not.toContain('ai_providers')
    // §6.3/命令 7 约定：onboarding 行与 Key 均不出现在导出里
    expect(JSON.stringify(file)).not.toContain('onboarding')
  })

  it('scopes a single-project export to that project only', async () => {
    const a = await seedFullProject('项目A')
    await createProject({ name: '项目B' })

    const file = await buildDcopilotFile(a.project.id)
    expect(file.projects).toHaveLength(1)
    expect(file.projects[0]!.name).toBe('项目A')
    for (const row of [...file.assumptions, ...file.experiments, ...file.ostNodes, ...file.reports]) {
      expect(row.projectId).toBe(a.project.id)
    }
  })
})

describe('applyImport (§7.3-7.5)', () => {
  it('restores a wiped device via round-trip (合法)', async () => {
    await seedFullProject()
    await updateSettings({ aiMode: 'byok' })
    const fileText = JSON.stringify(await buildDcopilotFile('all'))

    await resetDb()
    const parsed = parseDcopilotFile(fileText)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    const result = await applyImport(parsed.file, { conflictStrategy: 'copy', restoreSettings: true })

    expect(result).toMatchObject({ created: 1, overwritten: 0, skipped: 0, settingsRestored: true })
    expect(await db.projects.count()).toBe(1)
    expect(await db.assumptions.count()).toBe(1)
    expect(await db.experiments.count()).toBe(1)
    expect(await db.ost_nodes.count()).toBe(1)
    expect(await db.reports.count()).toBe(1)
    expect((await getSettings()).aiMode).toBe('byok')
    // FK 完整性：实验/OST 的引用在导入后可解析
    const experiment = (await db.experiments.toArray())[0]!
    expect(await db.assumptions.get(experiment.assumptionId!)).toBeTruthy()
    const node = (await db.ost_nodes.toArray())[0]!
    expect(await db.assumptions.get(node.linkedAssumptionId!)).toBeTruthy()
  })

  it('skips identical re-imports as duplicates (重复)', async () => {
    await seedFullProject()
    const parsed = parseDcopilotFile(JSON.stringify(await buildDcopilotFile('all')))
    if (!parsed.ok) throw new Error('parse failed')

    const result = await applyImport(parsed.file, { conflictStrategy: 'copy', restoreSettings: false })
    expect(result.created).toBe(0)
    expect(result.skipped).toBe(1)
    expect(result.duplicates).toBe(1)
    expect(await db.projects.count()).toBe(1)
  })

  it('handles the three conflict strategies (冲突)', async () => {
    const { project, a1 } = await seedFullProject()
    const parsed = parseDcopilotFile(JSON.stringify(await buildDcopilotFile('all')))
    if (!parsed.ok) throw new Error('parse failed')
    const file = parsed.file

    // 本地演化 → 与文件冲突
    await updateProject(project.id, { name: '本地改名' })
    const summary = await summarizeImport(file)
    expect(summary.counts.conflict).toBe(1)

    // 覆盖：本地整体替换为文件内容，且自动生成快照
    const overwrite = await applyImport(file, { conflictStrategy: 'overwrite', restoreSettings: false })
    expect(overwrite.overwritten).toBe(1)
    expect(overwrite.snapshotId).not.toBeNull()
    expect((await db.projects.get(project.id))?.name).toBe('项目A')
    expect(await db.snapshots.count()).toBe(1)
    // 覆盖后子行与文件一致（删除重建）
    expect(await db.assumptions.where('projectId').equals(project.id).count()).toBe(1)

    // 改名制造冲突 → 副本：新项目 id、子行全部重发 id 且 FK 重映射、原项目不动
    await updateProject(project.id, { name: '再次改名' })
    const copy = await applyImport(file, { conflictStrategy: 'copy', restoreSettings: false })
    expect(copy.created).toBe(1)
    expect(await db.projects.count()).toBe(2)
    const copyProject = (await db.projects.toArray()).find((p) => p.id !== project.id)!
    expect(copyProject.name).toBe('项目A')
    const copyAssumptions = await db.assumptions.where('projectId').equals(copyProject.id).toArray()
    expect(copyAssumptions).toHaveLength(1)
    expect(copyAssumptions[0]!.id).not.toBe(a1.id)
    const copyExperiments = await db.experiments.where('projectId').equals(copyProject.id).toArray()
    expect(copyExperiments[0]!.assumptionId).toBe(copyAssumptions[0]!.id)
    // 原项目未动
    expect((await db.projects.get(project.id))?.name).toBe('再次改名')
    expect(await db.assumptions.get(a1.id)).toBeTruthy()

    // 跳过：本地保持
    const skip = await applyImport(file, { conflictStrategy: 'skip', restoreSettings: false })
    expect(skip.skipped).toBe(1)
    expect((await db.projects.get(project.id))?.name).toBe('再次改名')
  })

  it('flags same-name different-id projects without blocking (§7.4 ③)', async () => {
    const { project } = await seedFullProject()
    const parsed = parseDcopilotFile(JSON.stringify(await buildDcopilotFile('all')))
    if (!parsed.ok) throw new Error('parse failed')
    const renamed: DcopilotFile = {
      ...parsed.file,
      projects: [{ ...parsed.file.projects[0]!, id: 'p-renamed' }],
      assumptions: [],
      experiments: [],
      ostNodes: [],
      reports: [],
    }
    const summary = await summarizeImport(renamed)
    expect(summary.counts.new).toBe(1)
    expect(summary.items[0]!.sameName).toBe(true)
    expect(summary.items[0]!.project.name).toBe((await db.projects.get(project.id))!.name)
  })

  it('rejects when the import would exceed CAPS.projects', async () => {
    const seeds = Array.from({ length: CAPS.projects }, (_, i) => ({
      id: `seed-${i}`,
      name: `项目 ${i}`,
      description: '',
      status: 'active' as const,
      createdAt: t,
      updatedAt: t,
      deletedAt: null,
    }))
    await db.projects.bulkPut(seeds)
    await expect(
      applyImport(newProjectFile(), { conflictStrategy: 'copy', restoreSettings: false }),
    ).rejects.toMatchObject({ code: 'CAPACITY_LIMIT' })
  })

  it('rolls back the whole transaction on a mid-apply failure (回滚)', async () => {
    await seedFullProject()
    const fileText = JSON.stringify(await buildDcopilotFile('all'))
    await resetDb()

    const parsed = parseDcopilotFile(fileText)
    if (!parsed.ok) throw new Error('parse failed')
    vi.spyOn(db.reports, 'bulkPut').mockRejectedValueOnce(new Error('boom'))
    await expect(
      applyImport(parsed.file, { conflictStrategy: 'copy', restoreSettings: false }),
    ).rejects.toThrowError('boom')
    // 无半导入状态：全部回滚
    expect(await db.projects.count()).toBe(0)
    expect(await db.assumptions.count()).toBe(0)
    expect(await db.reports.count()).toBe(0)
  })

  it('restores settings only when asked', async () => {
    await seedFullProject()
    await updateSettings({ aiMode: 'byok' })
    const parsed = parseDcopilotFile(JSON.stringify(await buildDcopilotFile('all')))
    if (!parsed.ok) throw new Error('parse failed')
    await resetDb()

    const result = await applyImport(parsed.file, { conflictStrategy: 'copy', restoreSettings: false })
    expect(result.settingsRestored).toBe(false)
    expect((await getSettings()).aiMode).toBe('relay')
  })
})

describe('snapshots (§7.6)', () => {
  it('keeps at most 3, newest first', async () => {
    for (let i = 0; i < 5; i++) {
      await createSnapshot()
    }
    const rows = await snapshotsRepo.list()
    expect(rows).toHaveLength(3)
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i - 1]!.createdAt >= rows[i]!.createdAt).toBe(true)
    }
  })

  it('deletes a single snapshot on demand', async () => {
    await createSnapshot()
    await createSnapshot()
    const all = await snapshotsRepo.list()
    expect(all).toHaveLength(2)
    // 同毫秒创建的两份快照排序不稳定——只断言删除的是被删者、剩余的是另一份
    const doomed = all[0]!.id
    await snapshotsRepo.delete(doomed)
    const after = await snapshotsRepo.list()
    expect(after).toHaveLength(1)
    expect(after[0]!.id).not.toBe(doomed)
    await expect(snapshotsRepo.delete('missing-id')).resolves.toBeUndefined()
  })

  it('can restore from a snapshot payload through the same pipeline', async () => {
    await seedFullProject()
    const { snapshot } = await createSnapshot()
    const parsed = parseDcopilotFile(snapshot.payload)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    const result = await applyImport(parsed.file, { conflictStrategy: 'skip', restoreSettings: false })
    expect(result.duplicates).toBe(1)
  })

  it('自动快照（覆盖式导入前）触发裁剪时在结果里报出 snapshotsPruned', async () => {
    const { project } = await seedFullProject()
    const parsed = parseDcopilotFile(JSON.stringify(await buildDcopilotFile('all')))
    if (!parsed.ok) throw new Error('parse failed')

    // 先占满保留名额（3 份）
    for (let i = 0; i < 3; i++) await createSnapshot()
    expect(await db.snapshots.count()).toBe(3)

    // 本地演化制造冲突 → 覆盖式导入会先落一份自动快照，把最旧的挤出预算
    await updateProject(project.id, { name: '本地改名' })
    const result = await applyImport(parsed.file, { conflictStrategy: 'overwrite', restoreSettings: false })

    expect(result.snapshotId).not.toBeNull()
    expect(result.snapshotsPruned).toBe(1)
    expect(await db.snapshots.count()).toBe(3)
    expect(result.overwritten).toBe(1)
  })

  it('自动快照没触发裁剪时 snapshotsPruned 为 0；不产生快照的导入同样为 0', async () => {
    const { project } = await seedFullProject()
    const parsed = parseDcopilotFile(JSON.stringify(await buildDcopilotFile('all')))
    if (!parsed.ok) throw new Error('parse failed')

    await updateProject(project.id, { name: '本地改名' })
    const overwrite = await applyImport(parsed.file, { conflictStrategy: 'overwrite', restoreSettings: false })
    expect(overwrite.snapshotId).not.toBeNull()
    expect(overwrite.snapshotsPruned).toBe(0)

    await updateProject(project.id, { name: '再改一次' })
    const copy = await applyImport(parsed.file, { conflictStrategy: 'copy', restoreSettings: false })
    expect(copy.snapshotId).toBeNull()
    expect(copy.snapshotsPruned).toBe(0)
    // 只有覆盖式导入才落快照
    expect(await db.snapshots.count()).toBe(1)
  })
})

describe('parseDcopilotFile — formatVersion 非负下界', () => {
  it('rejects a negative formatVersion (防止绕过从 0 开始的单步迁移链)', () => {
    const negative = { ...newProjectFile(), formatVersion: -1 }
    const result = parseDcopilotFile(JSON.stringify(negative))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.issues.join()).toContain('formatVersion')
  })
})

describe('snapshot retention respects a byte budget as well as a count', () => {
  it('keeps the newest snapshot even when it alone exceeds the budget', async () => {
    await seedFullProject()
    const first = await createSnapshot()
    expect(first.pruned).toEqual([])
  })
})

describe('buildDcopilotFile — 导出 → 导入闭环 (M4)', () => {
  it('every export scope passes the shared validator unchanged', async () => {
    const a = await seedFullProject('项目A')
    await createProject({ name: '项目B' })
    for (const scope of ['all', a.project.id]) {
      const file = await buildDcopilotFile(scope)
      const parsed = parseDcopilotFile(JSON.stringify(file))
      expect(parsed.ok, `scope=${scope}`).toBe(true)
    }
  })
})

const usageRow = (id: number, projectId: string | null) => ({
  id,
  providerId: 'prov',
  projectId,
  model: 'm',
  kind: 'json' as const,
  promptId: 'p',
  promptVersion: '1.0.0',
  inputTokens: 1,
  outputTokens: 1,
  estimatedUsd: null,
  status: 'ok' as const,
  errorCode: null,
  durationMs: 5,
  createdAt: t,
})

describe('applyImport — snapshot timing and in-transaction re-analysis (L12 / L13)', () => {
  it('L12: an overwrite import that fails inside the transaction removes the snapshot it took', async () => {
    const { project } = await seedFullProject()
    const baseline = await createSnapshot()
    const parsed = parseDcopilotFile(JSON.stringify(await buildDcopilotFile('all')))
    if (!parsed.ok) throw new Error('parse failed')
    await updateProject(project.id, { name: '本地改名' })

    vi.spyOn(db.assumptions, 'bulkPut').mockRejectedValueOnce(new Error('boom'))
    await expect(
      applyImport(parsed.file, { conflictStrategy: 'overwrite', restoreSettings: false }),
    ).rejects.toThrow('boom')

    // Writes rolled back, and the auto snapshot was removed too — no extra row
    // eating into the retention budget, and the pre-existing snapshot survived.
    expect((await db.projects.get(project.id))?.name).toBe('本地改名')
    expect((await snapshotsRepo.list()).map((row) => row.id)).toEqual([baseline.snapshot.id])
  })

  it('L13: two tabs importing the same project id concurrently do not silently lose one import', async () => {
    const base = newProjectFile()
    const tabA: DcopilotFile = {
      ...base,
      projects: [{ ...base.projects[0]!, id: 'p-same', name: 'Tab A' }],
    }
    const tabB: DcopilotFile = {
      ...base,
      projects: [{ ...base.projects[0]!, id: 'p-same', name: 'Tab B' }],
    }
    // Both previews see an empty device as "new"; the second transaction must
    // re-analyse against the first tab's committed row instead of overwriting it.
    const [ra, rb] = await Promise.all([
      applyImport(tabA, { conflictStrategy: 'copy', restoreSettings: false }),
      applyImport(tabB, { conflictStrategy: 'copy', restoreSettings: false }),
    ])
    const projects = await db.projects.toArray()
    expect(projects.map((p) => p.name).sort()).toEqual(['Tab A', 'Tab B'])
    expect(projects).toHaveLength(2)
    expect(projects.map((p) => p.id)).toContain('p-same')
    expect(ra.created).toBe(1)
    expect(rb.created).toBe(1)
  })

  it('L13/L12: concurrent overwrite imports apply once; the loser skips and drops its snapshot', async () => {
    const { project } = await seedFullProject()
    const parsed = parseDcopilotFile(JSON.stringify(await buildDcopilotFile('all')))
    if (!parsed.ok) throw new Error('parse failed')
    await updateProject(project.id, { name: '本地改名' })

    const [first, second] = await Promise.all([
      applyImport(parsed.file, { conflictStrategy: 'overwrite', restoreSettings: false }),
      applyImport(parsed.file, { conflictStrategy: 'overwrite', restoreSettings: false }),
    ])
    expect([first.overwritten, second.overwritten].sort()).toEqual([0, 1])
    expect([first.skipped, second.skipped].sort()).toEqual([0, 1])
    expect((await db.projects.get(project.id))?.name).toBe('项目A')
    expect(await db.projects.count()).toBe(1)

    const snapshotIds = [first.snapshotId, second.snapshotId].filter((id): id is string => id !== null)
    expect(snapshotIds).toHaveLength(1)
    expect((await snapshotsRepo.list()).map((row) => row.id)).toEqual(snapshotIds)
  })
})

describe('applyImport — ai_requests (device-local ledger, L14)', () => {
  it('overwrite clears the overwritten project\'s usage rows and leaves other projects alone', async () => {
    const { project } = await seedFullProject()
    const other = await createProject({ name: '别的项目' })
    await db.ai_requests.bulkPut([usageRow(1, project.id), usageRow(2, project.id), usageRow(3, other.id)])
    const parsed = parseDcopilotFile(JSON.stringify(await buildDcopilotFile('all')))
    if (!parsed.ok) throw new Error('parse failed')
    await updateProject(project.id, { name: '本地改名' })

    const result = await applyImport(parsed.file, { conflictStrategy: 'overwrite', restoreSettings: false })
    expect(result.overwritten).toBe(1)
    expect(await db.ai_requests.where('projectId').equals(project.id).count()).toBe(0)
    expect(await db.ai_requests.where('projectId').equals(other.id).count()).toBe(1)
  })

  it('copy does not remap usage rows onto the copy (no double-counted spend)', async () => {
    const { project } = await seedFullProject()
    await db.ai_requests.bulkPut([usageRow(1, project.id)])
    const parsed = parseDcopilotFile(JSON.stringify(await buildDcopilotFile('all')))
    if (!parsed.ok) throw new Error('parse failed')
    await updateProject(project.id, { name: '本地改名' })

    const result = await applyImport(parsed.file, { conflictStrategy: 'copy', restoreSettings: false })
    expect(result.created).toBe(1)
    const copy = (await db.projects.toArray()).find((p) => p.id !== project.id)!
    expect(await db.ai_requests.where('projectId').equals(project.id).count()).toBe(1)
    expect(await db.ai_requests.where('projectId').equals(copy.id).count()).toBe(0)
  })
})

describe('pruneSnapshots — prefix semantics (L1)', () => {
  const mb = 1024 * 1024
  const snap = (id: string, createdAt: string, bytes: number) => ({
    id,
    createdAt,
    payload: 'x'.repeat(bytes),
    projectCount: 0,
    appVersion: APP_VERSION,
  })

  it('[10MB, 15MB, 5MB] with a 24MB budget keeps only the newest (stops at the first misfit)', async () => {
    await db.snapshots.bulkPut([
      snap('newest-10', '2026-10-03T00:00:00.000Z', 10 * mb),
      snap('middle-15', '2026-10-02T00:00:00.000Z', 15 * mb),
      snap('oldest-5', '2026-10-01T00:00:00.000Z', 5 * mb),
    ])
    const pruned = await pruneSnapshots(3, 24 * mb)
    expect(pruned.sort()).toEqual(['middle-15', 'oldest-5'])
    expect((await snapshotsRepo.allNewestFirst()).map((row) => row.id)).toEqual(['newest-10'])
  })

  it('keeps the newest prefix while count and byte budgets both allow, then drops everything older', async () => {
    await db.snapshots.bulkPut([
      snap('n3', '2026-10-04T00:00:00.000Z', 10 * mb),
      snap('n2', '2026-10-03T00:00:00.000Z', 10 * mb),
      snap('n1', '2026-10-02T00:00:00.000Z', 10 * mb),
      snap('n0', '2026-10-01T00:00:00.000Z', 1 * mb),
    ])
    const pruned = await pruneSnapshots(3, 24 * mb)
    expect(pruned).toEqual(['n1', 'n0'])
    expect((await snapshotsRepo.allNewestFirst()).map((row) => row.id)).toEqual(['n3', 'n2'])
  })
})
