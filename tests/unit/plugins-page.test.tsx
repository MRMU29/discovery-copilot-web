// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import type { PluginManifest, PluginRegistrySnapshot, PluginRuntimeInfo } from '@/schemas/plugin'
import Plugins from '@/pages/settings/Plugins'

const mocks = vi.hoisted(() => ({
  snapshot: { initialized: true, plugins: [], problems: [] } as PluginRegistrySnapshot,
  previewPluginPackage: vi.fn(),
  installPluginPackage: vi.fn(),
  upgradePluginPackage: vi.fn(),
  setPluginEnabled: vi.fn(async (..._args: unknown[]) => {
    void _args
  }),
  uninstallPlugin: vi.fn(async (..._args: unknown[]) => {
    void _args
    return true
  }),
}))

vi.mock('@/services/plugins', () => ({
  getPluginRegistry: () => ({
    subscribe: () => () => {},
    getSnapshot: () => mocks.snapshot,
  }),
  ensurePluginsReady: async () => {},
  previewPluginPackage: (...args: unknown[]) => mocks.previewPluginPackage(...args),
  installPluginPackage: (...args: unknown[]) => mocks.installPluginPackage(...args),
  upgradePluginPackage: (...args: unknown[]) => mocks.upgradePluginPackage(...args),
  setPluginEnabled: (...args: unknown[]) => mocks.setPluginEnabled(...args),
  uninstallPlugin: (...args: unknown[]) => mocks.uninstallPlugin(...args),
}))

vi.mock('@/components/ui/confirm', () => ({
  confirmAction: vi.fn(async () => true),
}))

function manifest(overrides: Partial<PluginManifest> = {}): PluginManifest {
  return {
    $schema: 'dc-plugin/1',
    id: 'ux-research-pack',
    name: 'UX 研究扩展包',
    version: '1.0.0',
    apiVersion: 1,
    minAppVersion: '0.2.8',
    enabledByDefault: true,
    description: '示例插件包',
    author: 'tester',
    license: 'MIT',
    capabilities: ['ai.prompt', 'ui.palette', 'report.template', 'i18n'],
    contributes: {
      i18n: { 'zh-Hans': { title: '最便宜先验证' } },
    },
    configSchema: {},
    settings: {},
    ...overrides,
  }
}

function runtimeInfo(overrides: Partial<PluginRuntimeInfo> = {}): PluginRuntimeInfo {
  const m = overrides.manifest ?? manifest()
  return {
    id: m.id,
    version: m.version,
    name: m.name,
    description: m.description,
    author: m.author,
    license: m.license,
    tier: 'declarative',
    enabled: true,
    compatible: true,
    status: 'active',
    manifest: m,
    integrity: 'sha256:abcdef0123456789',
    installedAt: '2026-12-22T00:00:00.000Z',
    updatedAt: '2026-12-22T00:00:00.000Z',
    contributionCounts: { prompts: 2, commands: 2, reportTemplates: 1, panelWidgets: 0, i18nKeys: 5 },
    contributions: {
      prompts: m.contributes.prompts ?? [],
      commands: m.contributes.commands ?? [],
      reportTemplates: m.contributes.reportTemplates ?? [],
      panelWidgets: m.contributes.panelWidgets ?? [],
    },
    activeContributions: {
      prompts: m.contributes.prompts ?? [],
      commands: m.contributes.commands ?? [],
      reportTemplates: m.contributes.reportTemplates ?? [],
      panelWidgets: m.contributes.panelWidgets ?? [],
    },
    ...overrides,
  }
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  mocks.snapshot = { initialized: true, plugins: [], problems: [] }
})

describe('Plugins 设置页', () => {
  it('renders installed plugin cards, toggles enable/disable and uninstalls after confirm', async () => {
    mocks.snapshot = { initialized: true, plugins: [runtimeInfo()], problems: [] }
    const user = userEvent.setup()
    render(<Plugins />)

    expect(screen.getByText('UX 研究扩展包')).toBeInTheDocument()
    expect(screen.getByText('v1.0.0')).toBeInTheDocument()
    expect(screen.getByText('已启用')).toBeInTheDocument()
    expect(screen.getByText(/贡献：2 提示词/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '停用' }))
    await waitFor(() => expect(mocks.setPluginEnabled).toHaveBeenCalledWith('ux-research-pack', false))

    await user.click(screen.getByRole('button', { name: '卸载' }))
    await waitFor(() => expect(mocks.uninstallPlugin).toHaveBeenCalledWith('ux-research-pack'))
    expect(await screen.findByText('已卸载 UX 研究扩展包')).toBeInTheDocument()
  })

  it('shows incompatible status from minAppVersion', () => {
    mocks.snapshot = {
      initialized: true,
      plugins: [
        runtimeInfo({
          manifest: manifest({ minAppVersion: '9.0.0' }),
          compatible: false,
          status: 'incompatible',
        }),
      ],
      problems: [],
    }
    render(<Plugins />)
    expect(screen.getByText('不兼容（需要应用 ≥ 9.0.0）')).toBeInTheDocument()
  })

  async function openPasteImport(user: ReturnType<typeof userEvent.setup>, text: string) {
    await user.click(screen.getAllByRole('button', { name: '导入插件' })[0]!)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: '粘贴 JSON' }))
    fireEvent.change(screen.getByPlaceholderText(/粘贴 \.dcplugin/), { target: { value: text } })
  }

  it('validates pasted JSON, previews the manifest and installs through the service', async () => {
    const user = userEvent.setup()
    const preview = { ok: true, manifest: manifest(), problems: [] }
    mocks.previewPluginPackage.mockResolvedValue(preview)
    mocks.installPluginPackage.mockResolvedValue(preview)
    render(<Plugins />)

    await openPasteImport(user, '{"id":"ux-research-pack"}')
    await user.click(screen.getByRole('button', { name: '校验' }))

    expect(await screen.findByText(/待安装：UX 研究扩展包 v1\.0\.0/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '确认安装' }))

    await waitFor(() => expect(mocks.installPluginPackage).toHaveBeenCalledTimes(1))
    expect(await screen.findByText('已安装 UX 研究扩展包 v1.0.0')).toBeInTheDocument()
  })

  it('shows readable problem code + message when validation fails and hides the install button', async () => {
    const user = userEvent.setup()
    mocks.previewPluginPackage.mockResolvedValue({
      ok: false,
      problems: [
        { pluginId: '', code: 'manifest-invalid', message: 'JSON 解析失败：Unexpected token', severity: 'error' },
      ],
    })
    render(<Plugins />)
    await openPasteImport(user, '{bad')
    await user.click(screen.getByRole('button', { name: '校验' }))

    expect(await screen.findByText('manifest-invalid')).toBeInTheDocument()
    expect(screen.getAllByText('JSON 解析失败：Unexpected token').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: '确认安装' })).toBeNull()
  })

  it('switches to upgrade mode when the same plugin id is already installed', async () => {
    const user = userEvent.setup()
    mocks.snapshot = { initialized: true, plugins: [runtimeInfo()], problems: [] }
    const upgraded = manifest({ version: '1.1.0' })
    mocks.previewPluginPackage.mockResolvedValue({ ok: true, manifest: upgraded, problems: [] })
    mocks.upgradePluginPackage.mockResolvedValue({ ok: true, manifest: upgraded, problems: [] })
    render(<Plugins />)

    await openPasteImport(user, '{"id":"ux-research-pack","version":"1.1.0"}')
    await user.click(screen.getByRole('button', { name: '校验' }))

    expect(await screen.findByText(/待升级：UX 研究扩展包 → v1\.1\.0/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '确认升级' }))
    await waitFor(() => expect(mocks.upgradePluginPackage).toHaveBeenCalledTimes(1))
    expect(mocks.installPluginPackage).not.toHaveBeenCalled()
    expect(await screen.findByText('已升级 UX 研究扩展包 到 v1.1.0')).toBeInTheDocument()
  })
})

describe('Plugins 设置页 — 运行时问题展示', () => {
  it('shows apply-failed problems from the registry snapshot', () => {
    mocks.snapshot = {
      initialized: true,
      plugins: [],
      problems: [
        {
          pluginId: 'broken-bundled',
          code: 'apply-failed',
          message: 'boom from apply',
          severity: 'error',
        },
      ],
    }
    render(<Plugins />)
    expect(screen.getByText('插件运行问题（1）')).toBeInTheDocument()
    expect(screen.getByText('apply-failed')).toBeInTheDocument()
    expect(screen.getByText('boom from apply')).toBeInTheDocument()
  })
})
