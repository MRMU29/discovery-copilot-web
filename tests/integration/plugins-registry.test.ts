import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { promptTemplateOptions } from '@/components/plugins/prompt-template-options'
import { db, resetDb } from '@/db/db'
import { pluginDataRepo, pluginInstallsRepo, pluginPrefsRepo } from '@/db/repositories'
import {
  PluginConfigError,
  pluginDataRowSchema,
  pluginInstallRowSchema,
  pluginPrefRowSchema,
  type PromptTask,
} from '@/schemas/plugin'
import {
  ensurePluginsReady,
  getPluginRegistry,
  installPluginPackage,
  setPluginConfig,
  setPluginEnabled,
  uninstallPlugin,
  upgradePluginPackage,
} from '@/services/plugins'
import { buildDiagnosticReport } from '@/services/diagnostics'

const EXAMPLE = readFileSync(resolve('public/plugins/samples/ux-research-pack.dcplugin'), 'utf8')

function promptOptionsFor(pluginId: string, task: PromptTask) {
  return promptTemplateOptions(getPluginRegistry().getSnapshot(), task, 'zh-Hans').filter(
    (option) => option.pluginId === pluginId,
  )
}

function activeCommandContributions() {
  return getPluginRegistry().getSnapshot().plugins
    .filter((plugin) => plugin.status === 'active')
    .flatMap((plugin) => plugin.contributions.commands)
}

function exampleManifest(): Record<string, unknown> {
  return JSON.parse(EXAMPLE) as Record<string, unknown>
}

function variant(overrides: Record<string, unknown>): string {
  return JSON.stringify({ ...exampleManifest(), ...overrides })
}

beforeEach(async () => {
  await resetDb()
  await ensurePluginsReady()
})

describe('插件注册表 + Dexie v6（services/plugins）', () => {
  it('imports the example package: row persisted, snapshot active, contributions resolved', async () => {
    const result = await installPluginPackage(EXAMPLE, { sourceFileName: 'ux-research-pack.dcplugin' })
    expect(result.ok).toBe(true)
    expect(result.problems).toEqual([])

    const row = await pluginInstallsRepo.get('ux-research-pack')
    expect(row).toBeDefined()
    expect(row?.manifest.id).toBe('ux-research-pack')
    expect(row?.integrity).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(row?.sourceFileName).toBe('ux-research-pack.dcplugin')
    // 持久化行本身符合契约 schema
    expect(pluginInstallRowSchema.safeParse(row).success).toBe(true)

    const snapshot = getPluginRegistry().getSnapshot()
    const plugin = snapshot.plugins.find((item) => item.id === 'ux-research-pack')
    expect(plugin).toMatchObject({
      tier: 'declarative',
      status: 'active',
      enabled: true,
      compatible: true,
    })
    expect(plugin?.contributionCounts).toEqual({
      prompts: 2,
      commands: 2,
      reportTemplates: 1,
      panelWidgets: 0,
      i18nKeys: 5,
    })
    expect(plugin?.contributions.prompts.find((prompt) => prompt.id === 'cheapest-first')?.title).toBe(
      '$prompt.cheapest.title',
    )
    expect(plugin?.contributions.commands.map((command) => command.id).sort()).toEqual([
      'copy-project-brief',
      'open-report',
    ])

    const prompts = promptOptionsFor('ux-research-pack', 'design-experiments')
    expect(prompts.map((prompt) => prompt.template.tplId)).toEqual(['cheapest-first'])
    expect(prompts[0]?.title).toBe('最便宜先验证')
    expect(prompts[0]?.pluginId).toBe('ux-research-pack')
    expect(activeCommandContributions().map((command) => command.id).sort()).toEqual([
      'copy-project-brief',
      'open-report',
    ])
  })

  it('hydration from storage rebuilds the same state (persisted across reloads)', async () => {
    await installPluginPackage(EXAMPLE)
    await ensurePluginsReady()
    const plugin = getPluginRegistry().getSnapshot().plugins.find((item) => item.id === 'ux-research-pack')
    expect(plugin?.status).toBe('active')
    expect(plugin?.installedAt).toBeTruthy()
    expect(promptOptionsFor('ux-research-pack', 'generate-report')).toHaveLength(1)
  })

  it('rejects same or lower version on upgrade and keeps the existing row intact', async () => {
    await installPluginPackage(EXAMPLE)
    const sameVersion = await upgradePluginPackage(variant({}))
    expect(sameVersion.ok).toBe(false)
    expect(sameVersion.problems.map((problem) => problem.code)).toContain('version-not-newer')
    const lower = await upgradePluginPackage(variant({ version: '0.9.0' }))
    expect(lower.ok).toBe(false)
    expect((await pluginInstallsRepo.get('ux-research-pack'))?.version).toBe('1.0.0')
  })

  it('upgrades to a newer version, keeps installedAt and plugin_data, updates manifest', async () => {
    const first = await installPluginPackage(EXAMPLE, { sourceFileName: 'v1.dcplugin' })
    expect(first.ok).toBe(true)
    const installedAt = (await pluginInstallsRepo.get('ux-research-pack'))?.installedAt
    await pluginDataRepo.put({
      pluginId: 'ux-research-pack',
      key: 'lastRun',
      value: { at: '2026-12-22T00:00:00.000Z' },
      updatedAt: '2026-12-22T00:00:00.000Z',
    })

    const upgraded = await upgradePluginPackage(
      variant({
        version: '1.1.0',
        description: '升级后的描述',
        contributes: {
          prompts: [
            {
              task: 'identify-assumptions',
              id: 'new-prompt',
              version: '1.0.0',
              title: '新模板',
              description: '',
              instruction: '你是产品发现教练，请使用 {{language}} 输出，语气 {{tone}}，详略 {{detail}}。',
            },
          ],
        },
        capabilities: ['ai.prompt'],
      }),
      { sourceFileName: 'v1.1.dcplugin' },
    )
    expect(upgraded.ok).toBe(true)
    expect(upgraded.problems).toEqual([])
    const row = await pluginInstallsRepo.get('ux-research-pack')
    expect(row?.version).toBe('1.1.0')
    expect(row?.installedAt).toBe(installedAt)
    expect(row?.manifest.description).toBe('升级后的描述')
    expect(await pluginDataRepo.get('ux-research-pack', 'lastRun')).toBeTruthy()
    const prompts = promptOptionsFor('ux-research-pack', 'identify-assumptions')
    expect(prompts.map((prompt) => prompt.template.tplId)).toEqual(['new-prompt'])
    expect(promptOptionsFor('ux-research-pack', 'design-experiments')).toEqual([])
  })

  it('corrupted / oversize / unsupported-config packages never write to storage', async () => {
    const before = await pluginInstallsRepo.count()
    const corrupted = await installPluginPackage('{not json')
    expect(corrupted.ok).toBe(false)
    expect(corrupted.problems.map((problem) => problem.code)).toContain('manifest-invalid')

    const oversize = await installPluginPackage(
      variant({ description: 'x'.repeat(260 * 1024) }),
    )
    expect(oversize.ok).toBe(false)
    expect(oversize.problems.map((problem) => problem.code)).toContain('limit-exceeded')

    const withConfig = await installPluginPackage(
      variant({
        id: 'config-pack',
        name: 'Config pack',
        configSchema: { footer: { type: 'string', label: '页脚', default: 'hello' } },
      }),
    )
    expect(withConfig.ok).toBe(false)
    expect(withConfig.problems.map((problem) => problem.code)).toContain('unsupported-config')

    expect(await pluginInstallsRepo.count()).toBe(before)
    expect(await db.plugin_installs.count()).toBe(0)
    expect(getPluginRegistry().getSnapshot().plugins.filter((item) => item.tier === 'declarative')).toEqual([])
  })

  it('installs an incompatible package but keeps it inactive until the app catches up', async () => {
    const result = await installPluginPackage(
      variant({ id: 'future-pack', name: '未来插件', minAppVersion: '9.0.0' }),
    )
    expect(result.ok).toBe(true)
    expect(result.problems.find((problem) => problem.code === 'incompatible')?.severity).toBe('warning')
    const plugin = getPluginRegistry().getSnapshot().plugins.find((item) => item.id === 'future-pack')
    expect(plugin?.status).toBe('incompatible')
    expect(plugin?.enabled).toBe(true)
    expect(promptOptionsFor('future-pack', 'design-experiments')).toEqual([])
    expect(activeCommandContributions()).toEqual([])

    await setPluginEnabled('future-pack', false)
    expect(getPluginRegistry().getSnapshot().plugins.find((item) => item.id === 'future-pack')?.status).toBe('incompatible')
    await setPluginEnabled('future-pack', true)
    expect(promptOptionsFor('future-pack', 'design-experiments')).toEqual([])
  })

  it('enable/disable persists to plugin_prefs and hides / restores contributions immediately', async () => {
    await installPluginPackage(EXAMPLE)
    await setPluginEnabled('ux-research-pack', false)

    const pref = await pluginPrefsRepo.get('ux-research-pack')
    expect(pref).toMatchObject({ pluginId: 'ux-research-pack', enabled: false })
    expect(pluginPrefRowSchema.safeParse(pref).success).toBe(true)
    expect(getPluginRegistry().getSnapshot().plugins.find((item) => item.id === 'ux-research-pack')?.status).toBe('disabled')
    expect(promptOptionsFor('ux-research-pack', 'design-experiments')).toEqual([])
    expect(activeCommandContributions()).toEqual([])

    // 重新水合后仍是停用
    await ensurePluginsReady()
    expect(getPluginRegistry().getSnapshot().plugins.find((item) => item.id === 'ux-research-pack')?.status).toBe('disabled')

    await setPluginEnabled('ux-research-pack', true)
    expect(promptOptionsFor('ux-research-pack', 'design-experiments')).toHaveLength(1)
  })

  it('rejects unknown config keys / invalid values for declarative packages', async () => {
    await installPluginPackage(EXAMPLE)
    const caught = await setPluginConfig('ux-research-pack', { footer: 'x' }).catch((error: unknown) => error)
    expect(caught).toBeInstanceOf(PluginConfigError)
    expect(String(caught instanceof Error ? caught.message : caught)).toMatch(/未声明配置项/)
    expect(caught).toMatchObject({
      code: 'unknownKey',
      key: 'footer',
      params: { key: 'footer' },
    })
    expect(await pluginPrefsRepo.get('ux-research-pack')).toBeUndefined()
  })

  it('uninstall removes installs / prefs / data rows and drops contributions', async () => {
    await installPluginPackage(EXAMPLE)
    await setPluginEnabled('ux-research-pack', false)
    await pluginDataRepo.put({
      pluginId: 'ux-research-pack',
      key: 'draft',
      value: true,
      updatedAt: '2026-12-22T00:00:00.000Z',
    })
    expect(await db.plugin_data.count()).toBe(1)
    expect(pluginDataRowSchema.safeParse(await pluginDataRepo.get('ux-research-pack', 'draft')).success).toBe(true)

    expect(await uninstallPlugin('ux-research-pack')).toBe(true)
    expect(await pluginInstallsRepo.count()).toBe(0)
    expect(await pluginPrefsRepo.all()).toHaveLength(0)
    expect(await db.plugin_data.count()).toBe(0)
    expect(getPluginRegistry().getSnapshot().plugins.filter((item) => item.tier === 'declarative')).toEqual([])
    expect(promptOptionsFor('ux-research-pack', 'design-experiments')).toEqual([])
    expect(await uninstallPlugin('ux-research-pack')).toBe(false)
  })

  it('diagnostics includes the plugin summary (id/version/status/integrity/contributions)', async () => {
    await installPluginPackage(EXAMPLE)
    const report = await buildDiagnosticReport()
    expect(report.plugins).toHaveLength(6)
    const ux = report.plugins.find((item) => item.id === 'ux-research-pack')
    expect(ux).toMatchObject({
      id: 'ux-research-pack',
      version: '1.0.0',
      status: 'active',
      contributions: { prompts: 2, commands: 2, reportTemplates: 1, panelWidgets: 0, i18nKeys: 5 },
    })
    expect(ux?.integrity).toMatch(/^sha256:/)
    expect(report.plugins.filter((item) => item.integrity === 'builtin').map((item) => item.id)).toEqual([
      'export-watermark',
      'evidence-coverage-widget',
      'writing-style-rules',
      'report-template-pack',
      'evidence-first-prompts',
    ])
  })

  it('incompatible manifest types are rejected by the schema before touching the registry', async () => {
    const manifest = exampleManifest()
    ;(manifest.contributes as { prompts: { task: string }[] }).prompts[0]!.task = 'unknown-task'
    const result = await installPluginPackage(JSON.stringify(manifest))
    expect(result.ok).toBe(false)
    expect(result.problems.map((problem) => problem.code)).toContain('manifest-invalid')
    expect(await pluginInstallsRepo.count()).toBe(0)
  })

  it('schema parses stored rows with defaults applied', () => {
    const parsed = pluginInstallRowSchema.safeParse({
      id: 'manual',
      version: '1.0.0',
      integrity: 'sha256:abc',
      installedAt: '2026-12-22T00:00:00.000Z',
      updatedAt: '2026-12-22T00:00:00.000Z',
      manifest: { id: 'manual', name: 'Manual', version: '1.0.0', apiVersion: 1 },
    })
    expect(parsed.success).toBe(true)
    if (parsed.success) {
      expect(parsed.data.manifest.minAppVersion).toBe('0.2.8')
      expect(parsed.data.manifest.contributes).toEqual({})
      expect(parsed.data.manifest.configSchema).toEqual({})
    }
    // 缺必填字段（name）必须拒绝
    expect(
      pluginInstallRowSchema.safeParse({
        id: 'manual',
        version: '1.0.0',
        integrity: 'sha256:abc',
        installedAt: '2026-12-22T00:00:00.000Z',
        updatedAt: '2026-12-22T00:00:00.000Z',
        manifest: { id: 'manual', version: '1.0.0', apiVersion: 1 },
      }).success,
    ).toBe(false)
  })
})
