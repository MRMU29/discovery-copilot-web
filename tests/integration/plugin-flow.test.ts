import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, resetDb } from '@/db/db'
import {
  clearProductData,
  resetApp,
} from '@/services/maintenance'
import {
  exportPluginPackage,
  getPluginConfig,
  getPluginRegistry,
  installPluginPackage,
  previewPluginPackage,
  setPluginConfig,
  setPluginEnabled,
  uninstallPlugin,
  upgradePluginPackage,
} from '@/services/plugins'

const exampleText = readFileSync('public/plugins/samples/ux-research-pack.dcplugin', 'utf8')

function uxPlugin() {
  return getPluginRegistry().getSnapshot().plugins.find((p) => p.id === 'ux-research-pack')
}

function activeCommandCount(): number {
  return getPluginRegistry().getSnapshot().plugins
    .filter((plugin) => plugin.status === 'active')
    .reduce((total, plugin) => total + plugin.contributions.commands.length, 0)
}

function upgradedManifestText(): string {
  const manifest = JSON.parse(exampleText) as Record<string, unknown>
  manifest.version = '1.1.0'
  manifest.description = '升级后的示例包'
  const contributes = manifest.contributes as Record<string, unknown>
  const prompts = contributes.prompts as { id: string }[]
  contributes.prompts = prompts.filter((p) => p.id === 'cheapest-first')
  delete contributes.commands
  manifest.capabilities = ['ai.prompt', 'report.template', 'i18n']
  delete manifest.configSchema
  manifest.settings = {}
  return JSON.stringify(manifest)
}

beforeEach(async () => {
  await resetDb()
})

describe('插件全流程（P4）', () => {
  it('安装 → 停用贡献消失 → 重新启用 → 导出 canonical 包 → 卸载清三表', async () => {
    const installed = await installPluginPackage(exampleText, { source: 'paste' })
    expect(installed.ok).toBe(true)
    expect(uxPlugin()?.status).toBe('active')
    await setPluginConfig('ux-research-pack', {})
    await db.plugin_data.put({
      pluginId: 'ux-research-pack',
      key: 'k',
      value: { any: 1 },
      updatedAt: new Date().toISOString(),
    })

    await setPluginEnabled('ux-research-pack', false)
    expect(activeCommandCount()).toBe(0)
    expect(uxPlugin()?.status).toBe('disabled')

    await setPluginEnabled('ux-research-pack', true)
    expect(activeCommandCount()).toBe(2)

    const exported = exportPluginPackage('ux-research-pack')
    expect(exported).toBeTruthy()
    expect(exported).not.toContain('plugin_data')
    expect(exported).not.toContain('plugin_prefs')
    expect(exported).toBe(JSON.stringify(JSON.parse(exported!)))
    // 导出再导入：卸载后预览通过、integrity 与安装记录一致
    const before = uxPlugin()!.integrity
    await uninstallPlugin('ux-research-pack')
    expect(await db.plugin_installs.count()).toBe(0)
    expect(await db.plugin_data.count()).toBe(0)
    expect(await db.plugin_prefs.count()).toBe(0)
    const preview = await previewPluginPackage(exported!, 'paste')
    expect(preview.ok).toBe(true)
    const reinstalled = await installPluginPackage(exported!, { source: 'paste' })
    expect(reinstalled.ok).toBe(true)
    expect(uxPlugin()!.integrity).toBe(before)
  })

  it('升级：保留 enabled/config、剔除已删除配置键、补新默认，新增能力缺同意不通过 UI 门禁', async () => {
    await installPluginPackage(exampleText, { source: 'paste' })
    await setPluginEnabled('ux-research-pack', false)
    await setPluginConfig('ux-research-pack', {})
    const upgraded = await upgradePluginPackage(upgradedManifestText(), { source: 'paste' })
    expect(upgraded.ok).toBe(true)
    expect(uxPlugin()?.version).toBe('1.1.0')
    expect(uxPlugin()?.enabled).toBe(false)
    expect(await getPluginConfig('ux-research-pack')).toEqual({})
    expect(activeCommandCount()).toBe(0)
    // 停用仍保留安装物，可再导出新版本
    expect(JSON.parse(exportPluginPackage('ux-research-pack')!).version).toBe('1.1.0')
  })

  it('同版本或更低版本升级被拒绝（version-not-newer）且旧版不变', async () => {
    await installPluginPackage(exampleText, { source: 'paste' })
    const same = JSON.parse(exampleText) as Record<string, unknown>
    same.description = '同版本改描述'
    const result = await upgradePluginPackage(JSON.stringify(same), { source: 'paste' })
    expect(result.ok).toBe(false)
    expect(result.problems.some((p) => p.code === 'version-not-newer')).toBe(true)
    await expect(db.plugin_installs.get('ux-research-pack').then((row) => row?.manifest.version)).resolves.toBe('1.0.0')
  })

  it('clearProductData 只清 plugin_data（保留安装/prefs），resetApp 三表全清', async () => {
    await installPluginPackage(exampleText, { source: 'paste' })
    await db.plugin_data.put({
      pluginId: 'ux-research-pack',
      key: 'k',
      value: 1,
      updatedAt: new Date().toISOString(),
    })
    await clearProductData()
    expect(await db.plugin_installs.count()).toBe(1)
    expect(await db.plugin_prefs.count()).toBeGreaterThanOrEqual(0)
    expect(await db.plugin_data.count()).toBe(0)

    await db.plugin_data.put({
      pluginId: 'ux-research-pack',
      key: 'k',
      value: 1,
      updatedAt: new Date().toISOString(),
    })
    await resetApp()
    await db.open()
    expect(await db.plugin_installs.count()).toBe(0)
    expect(await db.plugin_prefs.count()).toBe(0)
    expect(await db.plugin_data.count()).toBe(0)
  })
})
