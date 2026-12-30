// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PromptTemplatePicker } from '@/components/plugins/PromptTemplatePicker'
import { evidenceFirstPromptsPlugin } from '@/plugins/bundled/evidence-first-prompts'
import type { PluginRegistrySnapshot } from '@/schemas/plugin'

const snapshot = {
  initialized: true,
  problems: [],
  plugins: [
    {
      id: evidenceFirstPromptsPlugin.manifest.id,
      version: evidenceFirstPromptsPlugin.manifest.version,
      name: evidenceFirstPromptsPlugin.manifest.name,
      description: evidenceFirstPromptsPlugin.manifest.description,
      author: evidenceFirstPromptsPlugin.manifest.author,
      license: evidenceFirstPromptsPlugin.manifest.license,
      tier: 'builtin',
      enabled: true,
      compatible: true,
      status: 'active',
      integrity: 'builtin',
      manifest: evidenceFirstPromptsPlugin.manifest,
      contributionCounts: { prompts: 5, commands: 0, reportTemplates: 0, panelWidgets: 0, i18nKeys: 10 },
      contributions: {
        prompts: evidenceFirstPromptsPlugin.manifest.contributes?.prompts ?? [],
        commands: [],
        reportTemplates: [],
        panelWidgets: [],
      },
      activeContributions: {
        prompts: evidenceFirstPromptsPlugin.manifest.contributes?.prompts ?? [],
        commands: [],
        reportTemplates: [],
        panelWidgets: [],
      },
    },
  ],
} as unknown as PluginRegistrySnapshot

vi.mock('@/app/hooks/usePlugins', () => ({
  usePlugins: () => snapshot,
}))

afterEach(cleanup)

describe('PromptTemplatePicker · evidence-first-prompts', () => {
  it('identify-assumptions 列出两个内置模板与内置占位项，选中回传完整模板', () => {
    const onChange = vi.fn()
    render(
      <PromptTemplatePicker
        task="identify-assumptions"
        idPrefix="t"
        value={null}
        onChange={onChange}
      />,
    )
    const select = screen.getByRole('combobox')
    const options = screen.getAllByRole('option').map((option) => option.textContent ?? '')
    expect(options[0]).toBe('内置模板')
    expect(options).toContain('反方审查 · 证据优先提示词包')
    expect(options).toContain('行为信号导向 · 证据优先提示词包')

    fireEvent.change(select, { target: { value: 'plugin:evidence-first-prompts:red-team' } })
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange.mock.calls[0]?.[0]).toMatchObject({
      pluginId: 'evidence-first-prompts',
      tplId: 'red-team',
      version: '1.0.0',
      task: 'identify-assumptions',
      title: '反方审查',
    })
  })
})
