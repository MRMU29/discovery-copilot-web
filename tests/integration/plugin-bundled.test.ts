import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { resetDb } from '@/db/db'
import {
  getPluginConfig,
  getPluginSnapshot,
  reloadPlugins,
  resolvePluginWidgets,
  runPluginHook,
  setPluginConfig,
  setPluginEnabled,
} from '@/services/plugins'

beforeEach(async () => {
  await resetDb()
})

describe('内置 Tier A 试点（P5）', () => {
  it('插件快照列出 2 个内置试点（builtin、不可导出/卸载）且贡献计数正确', async () => {
    await reloadPlugins()
    const plugins = getPluginSnapshot().plugins
    expect(plugins.map((p) => p.id)).toEqual(['export-watermark', 'evidence-coverage-widget'])
    for (const plugin of plugins) {
      expect(plugin.tier).toBe('builtin')
      expect(plugin.status).toBe('active')
      expect(plugin.integrity).toBe('builtin')
    }
    expect(plugins[1]?.contributionCounts.panelWidgets).toBe(1)
  })

  it('report:before-export：HTML/Markdown 追加页脚，JSON 不受影响；可配置；停用后无残留监听', async () => {
    const base = { content: '# 标题\n正文', title: '报告' }
    const md = await runPluginHook('report:before-export', { ...base, format: 'md' })
    expect(md.content).toBe('# 标题\n正文\n\n---\n\n由 Discovery Copilot 导出 · 本地优先\n')
    const html = await runPluginHook('report:before-export', { ...base, format: 'html' })
    expect(html.content).toContain('由 Discovery Copilot 导出 · 本地优先')
    const json = await runPluginHook('report:before-export', { ...base, format: 'json' })
    expect(json.content).toBe(base.content)

    await setPluginConfig('export-watermark', { footerText: '内部资料 · 请勿外传' })
    expect(await getPluginConfig('export-watermark')).toEqual({ footerText: '内部资料 · 请勿外传' })
    const custom = await runPluginHook('report:before-export', { ...base, format: 'md' })
    expect(custom.content).toContain('内部资料 · 请勿外传')
    expect(custom.content).not.toContain('本地优先')

    await setPluginConfig('export-watermark', { footerText: '' })
    const empty = await runPluginHook('report:before-export', { ...base, format: 'md' })
    expect(empty.content).toBe(base.content)

    await setPluginConfig('export-watermark', { footerText: 'X' })
    await setPluginEnabled('export-watermark', false)
    const disabled = await runPluginHook('report:before-export', { ...base, format: 'md' })
    expect(disabled.content).toBe(base.content)
    expect(disabled).toEqual({ ...base, format: 'md' })

    await reloadPlugins()
    expect(getPluginSnapshot().plugins.find((p) => p.id === 'export-watermark')?.status).toBe('disabled')

    await setPluginEnabled('export-watermark', true)
    const enabled = await runPluginHook('report:before-export', { ...base, format: 'md' })
    expect(enabled.content.endsWith('X\n')).toBe(true)
  })

  it('每次 hydrae 重复启停不累积监听：一次调用只追加一次页脚', async () => {
    await reloadPlugins()
    await reloadPlugins()
    const out = await runPluginHook('report:before-export', { content: 'A', title: 'T', format: 'md' })
    expect(out.content.match(/本地优先/g)).toHaveLength(1)
  })

  it('evidence-coverage-widget：project.overview 槽位出现，停用后消失', async () => {
    const widgets = await resolvePluginWidgets('project.overview')
    expect(widgets.map((w) => w.ref)).toEqual(['plugin:evidence-coverage-widget:evidence-coverage'])
    expect(widgets[0]?.title).toBe('证据覆盖率')
    await setPluginEnabled('evidence-coverage-widget', false)
    expect(await resolvePluginWidgets('project.overview')).toEqual([])
  })
})