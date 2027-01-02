import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, resetDb } from '@/db/db'
import { clearSessionKeys, hasSessionKey, setSessionKey } from '@/ai/session'
import { clearProductData, resetApp } from '@/services/maintenance'
import {
  aiRequestSchema,
  assumptionSchema,
  decisionSchema,
  experimentSchema,
  ostNodeSchema,
  projectSchema,
  providerConfigSchema,
  reportSchema,
  scoreEventSchema,
  settingsRowSchema,
  snapshotSchema,
} from '@/schemas/entities'

/**
 * resetApp = 回到首次打开状态。与 clearProductData 的区别在于它还清设置、
 * Provider、用量账本与引导标记，并删掉整个 IndexedDB 库。
 *
 * 断言方式注意：resetApp 末尾会 db.close() 并 deleteDatabase，之后任何表查询都会抛
 * DatabaseClosedError。所以每个用例在 resetApp 之后必须先 db.open()，再断言表内容 ——
 * 否则测的只是「连接被关了」，而不是「数据真的没了」。这是这类测试最容易假绿的地方。
 *
 * 种子数据一律走 schema.parse：既补默认值，也保证写进库的行本身是合法的。
 */

const t = '2026-12-14T00:00:00.000Z'

beforeEach(async () => {
  await resetDb()
  clearSessionKeys()
})

/** 每张表都塞一行。前置非空断言防「本来就是空」的假绿。 */
async function seedEverything(): Promise<void> {
  await db.projects.put(
    projectSchema.parse({
      id: 'p1',
      name: '待重置项目',
      description: '描述',
      createdAt: t,
      updatedAt: t,
    }),
  )
  await db.assumptions.put(
    assumptionSchema.parse({
      id: 'a1',
      projectId: 'p1',
      statement: '用户愿意付费',
      type: 'value',
      impact: 4,
      risk: 3,
      createdAt: t,
      updatedAt: t,
    }),
  )
  await db.experiments.put(
    experimentSchema.parse({
      id: 'e1',
      projectId: 'p1',
      assumptionId: 'a1',
      hypothesis: '会付费',
      method: '假门',
      createdAt: t,
      updatedAt: t,
    }),
  )
  await db.ost_nodes.put(
    ostNodeSchema.parse({
      id: 'o1',
      projectId: 'p1',
      type: 'outcome',
      title: '成果',
      createdAt: t,
    }),
  )
  await db.reports.put(
    reportSchema.parse({
      id: 'r1',
      projectId: 'p1',
      title: '报告',
      createdAt: t,
      updatedAt: t,
    }),
  )
  await db.decisions.put(
    decisionSchema.parse({
      id: 'd1',
      projectId: 'p1',
      statement: '先做假门',
      decidedAt: t,
      createdAt: t,
      updatedAt: t,
    }),
  )
  await db.score_events.add(
    scoreEventSchema.parse({
      assumptionId: 'a1',
      projectId: 'p1',
      changedBy: 'user',
      changedAt: t,
      before: null,
      after: { impact: 4, risk: 3, confidence: null, priorityScore: 0 },
    }),
  )
  await db.snapshots.put(
    snapshotSchema.parse({
      id: 's1',
      createdAt: t,
      payload: '{"format":"discovery-copilot","projects":[]}',
      projectCount: 1,
      appVersion: '0.2.7',
    }),
  )
  await db.settings.put(
    settingsRowSchema.parse({
      key: 'app',
      theme: 'dark',
      language: 'zh-Hans',
      aiMode: 'byok',
      updatedAt: t,
    }),
  )
  await db.ai_providers.put(
    providerConfigSchema.parse({
      id: 'prov-1',
      label: 'DeepSeek',
      kind: 'openai-compatible',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      createdAt: t,
    }),
  )
  await db.ai_requests.add(
    aiRequestSchema.parse({
      providerId: 'prov-1',
      projectId: null,
      model: 'deepseek-chat',
      kind: 'json',
      promptId: 'p',
      promptVersion: '1.0.0',
      inputTokens: 1,
      outputTokens: 1,
      status: 'ok',
      durationMs: 5,
      createdAt: t,
    }),
  )
}

describe('resetApp（回到首次打开状态，不可恢复）', () => {
  it('清空全部产品表、设置、Provider、账本与快照，并关闭数据库连接', async () => {
    await seedEverything()

    // 前置：每张表都确有数据，避免「本来就是空」造成的假绿。
    expect(await db.projects.count()).toBe(1)
    expect(await db.assumptions.count()).toBe(1)
    expect(await db.experiments.count()).toBe(1)
    expect(await db.ost_nodes.count()).toBe(1)
    expect(await db.reports.count()).toBe(1)
    expect(await db.decisions.count()).toBe(1)
    expect(await db.score_events.count()).toBe(1)
    expect(await db.snapshots.count()).toBe(1)
    expect(await db.settings.count()).toBe(1)
    expect(await db.ai_providers.count()).toBe(1)
    expect(await db.ai_requests.count()).toBe(1)

    await resetApp()

    // resetApp 末尾 db.close()：连接必须已关闭，这是「归还存储配额」路径的前提。
    expect(db.isOpen()).toBe(false)

    // 重新打开才能读到「删库后重建」的空库 —— 直接查会抛 DatabaseClosedError。
    await db.open()

    // 产品数据 + 快照 + 设置 + Provider + 账本，一个都不能剩。
    expect(await db.projects.count()).toBe(0)
    expect(await db.assumptions.count()).toBe(0)
    expect(await db.experiments.count()).toBe(0)
    expect(await db.ost_nodes.count()).toBe(0)
    expect(await db.reports.count()).toBe(0)
    expect(await db.decisions.count()).toBe(0)
    expect(await db.score_events.count()).toBe(0)
    expect(await db.snapshots.count()).toBe(0)
    expect(await db.settings.count()).toBe(0)
    expect(await db.ai_providers.count()).toBe(0)
    expect(await db.ai_requests.count()).toBe(0)
  })

  it('清空会话内的 API Key（内存态，不落盘）', async () => {
    setSessionKey('prov-1', 'fake-probe-secret-value')
    expect(hasSessionKey('prov-1')).toBe(true)

    await resetApp()
    await db.open()

    // Key 是模块内存 Map，必须被清空；否则重置后旧 Key 仍可用于发请求。
    expect(hasSessionKey('prov-1')).toBe(false)
  })

  it('清空 localStorage / sessionStorage 中的残留（报告草稿等）', async () => {
    // node 环境没有这两个 API，resetApp 内部 try/catch 会静默跳过。
    // 这里只在存在时才验证，避免测试依赖 jsdom。
    const hasLocal = typeof localStorage !== 'undefined'
    const hasSession = typeof sessionStorage !== 'undefined'
    if (hasLocal) localStorage.setItem('report-draft', 'draft')
    if (hasSession) sessionStorage.setItem('report-draft', 'draft')

    await resetApp()
    await db.open()

    if (hasLocal) expect(localStorage.getItem('report-draft')).toBeNull()
    if (hasSession) expect(sessionStorage.getItem('report-draft')).toBeNull()
    // 环境不支持时本用例仍应通过 —— 它验证的是「不抛异常」。
    expect(true).toBe(true)
  })

  it('可重复执行：空库上再跑一次不抛错', async () => {
    await resetApp()
    await db.open()

    // 二次重置不应因「库本来就不存在」而失败（deleteDatabase 的 onblocked/onerror 都 resolve）。
    await expect(resetApp()).resolves.toBeUndefined()
    await db.open()
    expect(await db.projects.count()).toBe(0)
  })

  it('清表清单覆盖每一张产品表（删库会掩盖漏清，故单独用 clearProductData 验证）', async () => {
    // resetApp 有两层清理：表级 clear() 循环 + deleteDatabase。
    // 后者会让「clear 循环里漏了一张表」也看起来没问题，所以必须在
    // 只做 clear、不删库的 clearProductData 上验证这张清单的完整性。
    await seedEverything()

    const productTables = [
      db.projects,
      db.assumptions,
      db.experiments,
      db.ost_nodes,
      db.reports,
      db.decisions,
      db.score_events,
      db.snapshots,
    ]
    for (const table of productTables) {
      expect(await table.count()).toBeGreaterThan(0)
    }

    await clearProductData()

    // 数据库仍开着（clearProductData 不删库），所以这里读到的是真实的清表结果。
    for (const table of productTables) {
      expect(await table.count()).toBe(0)
    }
    // 应用设置 / Provider / 账本必须保留 —— 这是两级清理的分界线。
    expect(await db.settings.count()).toBe(1)
    expect(await db.ai_providers.count()).toBe(1)
    expect(await db.ai_requests.count()).toBe(1)
  })

  it('清空 Cache Storage（浏览器环境才有，node 下用桩验证）', async () => {
    // Node 没有 Cache API，但生产浏览器一定有。这里注入一个最小桩，
    // 验证 resetApp 会遍历并删除所有缓存桶 —— 否则旧 SW/资源缓存会残留。
    const deleted: string[] = []
    const fakeCaches = {
      keys: async () => ['app-shell', 'assets-v1'],
      delete: async (name: string) => {
        deleted.push(name)
        return true
      },
    }
    const original = (globalThis as { caches?: unknown }).caches
    Object.defineProperty(globalThis, 'caches', {
      value: fakeCaches,
      configurable: true,
      writable: true,
    })

    try {
      await resetApp()
      await db.open()
      expect(deleted.sort()).toEqual(['app-shell', 'assets-v1'])
    } finally {
      if (original === undefined) {
        delete (globalThis as { caches?: unknown }).caches
      } else {
        Object.defineProperty(globalThis, 'caches', {
          value: original,
          configurable: true,
          writable: true,
        })
      }
    }
  })

  it('deleteDatabase 同步抛错时仍然 resolve（重置不能因为删库失败而卡死）', async () => {
    // 某些浏览器 / 隐私模式下 indexedDB.deleteDatabase 会同步抛错。
    // deleteDatabaseWithTimeout 的 catch 必须吞掉并 resolve，否则 resetApp 永久挂起。
    const originalDelete = indexedDB.deleteDatabase.bind(indexedDB)
    Object.defineProperty(indexedDB, 'deleteDatabase', {
      value: () => {
        throw new Error('deleteDatabase blocked by policy')
      },
      configurable: true,
      writable: true,
    })

    try {
      await expect(resetApp()).resolves.toBeUndefined()
    } finally {
      Object.defineProperty(indexedDB, 'deleteDatabase', {
        value: originalDelete,
        configurable: true,
        writable: true,
      })
    }

    // 删库失败不影响清表结果：数据仍必须被 clear 循环清空。
    await db.open()
    expect(await db.projects.count()).toBe(0)
  })

  it('重置后数据库结构完整可用，能正常写入新数据', async () => {
    await seedEverything()
    await resetApp()
    await db.open()

    // 结构必须还在（version 定义未被破坏），否则重置后应用等于砖。
    await db.projects.put({
      id: 'p-new',
      name: '重置后的新项目',
      description: '',
      status: 'active',
      createdAt: t,
      updatedAt: t,
      deletedAt: null,
    })
    expect(await db.projects.count()).toBe(1)
    expect((await db.projects.get('p-new'))?.name).toBe('重置后的新项目')
  })
})
