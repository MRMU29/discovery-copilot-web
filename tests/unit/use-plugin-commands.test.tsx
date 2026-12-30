// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const contributions = {
    prompts: [],
    reportTemplates: [],
    panelWidgets: [],
    commands: [
      {
        id: 'open-report',
        title: '$cmd.open',
        description: '打开当前项目报告页',
        when: 'project',
        action: { kind: 'navigate', to: '/project/{{projectId}}/report' },
      },
      {
        id: 'copy-brief',
        title: '$cmd.copy',
        description: '复制项目上下文',
        when: 'always',
        action: { kind: 'copy', text: 'brief' },
      },
    ],
  }
  const snapshot = {
    initialized: true,
    problems: [],
    plugins: [
      {
        id: 'ux-research-pack',
        version: '1.0.0',
        name: 'UX 研究扩展包',
        description: '',
        author: '',
        license: '',
        tier: 'declarative',
        enabled: true,
        compatible: true,
        status: 'active',
        integrity: 'sha256:x',
        manifest: {
          id: 'ux-research-pack',
          name: 'UX 研究扩展包',
          version: '1.0.0',
          apiVersion: 1,
          minAppVersion: '0.2.8',
          enabledByDefault: true,
          description: '',
          author: '',
          license: '',
          capabilities: ['ui.palette', 'i18n'],
          contributes: {
            i18n: {
              'zh-Hans': { 'cmd.open': '打开报告', 'cmd.copy': '复制简报' },
            },
          },
          configSchema: {},
          settings: {},
        },
        contributionCounts: {
          prompts: 0,
          commands: 2,
          reportTemplates: 0,
          panelWidgets: 0,
          i18nKeys: 2,
        },
        contributions,
        activeContributions: contributions,
      },
    ],
  }
  const registry = {
    subscribe: () => () => {},
    getSnapshot: () => snapshot,
  }
  return { snapshot, registry }
})

vi.mock('@/services/plugins', () => ({
  getPluginRegistry: () => mocks.registry,
  ensurePluginsReady: async () => {},
}))

const { usePluginCommands } = await import('@/app/hooks/usePlugins')

afterEach(cleanup)

describe('usePluginCommands · 快照贡献解析', () => {
  it('读取快照 contributions.commands，统一命令 id 为 plugin:<id>:<cmd> 并解析文案', async () => {
    const navigate = vi.fn()
    const { result } = renderHook(() =>
      usePluginCommands({
        projectId: 'p1',
        today: '2026-12-30',
        navigate,
        runBuiltin: vi.fn(),
        copy: vi.fn(),
      }),
    )

    expect(result.current.map((command) => command.id)).toEqual([
      'plugin:ux-research-pack:open-report',
      'plugin:ux-research-pack:copy-brief',
    ])
    expect(result.current[0]).toMatchObject({
      label: '打开报告',
      hint: '打开当前项目报告页',
      disabled: false,
    })
    expect(result.current[1]).toMatchObject({
      label: '复制简报',
      hint: '复制项目上下文',
      disabled: false,
    })

    await result.current[0]?.run()
    expect(navigate).toHaveBeenCalledWith('/project/p1/report')
  })

  it('when=project 且无项目上下文时禁用命令', () => {
    const { result } = renderHook(() =>
      usePluginCommands({
        projectId: null,
        today: '2026-12-30',
        navigate: vi.fn(),
        runBuiltin: vi.fn(),
        copy: vi.fn(),
      }),
    )
    expect(result.current[0]).toMatchObject({
      id: 'plugin:ux-research-pack:open-report',
      disabled: true,
    })
    expect(result.current[1]).toMatchObject({
      id: 'plugin:ux-research-pack:copy-brief',
      disabled: false,
    })
  })
})
