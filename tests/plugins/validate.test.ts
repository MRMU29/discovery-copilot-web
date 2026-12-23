import { describe, expect, it } from 'vitest'
import { PLUGIN_LIMITS, PLUGIN_MAX_BYTES } from '@/schemas/plugin'
import { checkManifest, codes, ctx, makeManifest } from './helpers'
import { validatePluginPackage } from '@/plugins/validate'

function withPrompts(instruction: string, extra: Record<string, unknown> = {}) {
  return checkManifest({
    contributes: {
      prompts: [
        {
          task: 'identify-assumptions',
          id: 'p1',
          version: '1.0.0',
          title: '模板',
          instruction,
        },
      ],
    },
    ...extra,
  })
}

describe('prompts 语义 lint', () => {
  it('allows the three whitelisted placeholders', () => {
    const result = withPrompts('使用 {{language}} 输出，语气 {{tone}}，详略 {{detail}}，不少于二十个字符的提示词正文。')
    expect(result.ok).toBe(true)
  })

  it('rejects unknown placeholders with placeholder-not-allowed', () => {
    const result = withPrompts('请使用 {{language}} 输出，但不要引用 {{foo}}，这里凑够二十个字符。')
    expect(result.ok).toBe(false)
    const problem = result.problems.find((item) => item.code === 'placeholder-not-allowed')
    expect(problem?.path).toBe('contributes.prompts[0].instruction')
  })

  it('rejects instructions shorter than the minimum length', () => {
    expect(withPrompts('太短了').ok).toBe(false)
  })
})

describe('commands 语义 lint', () => {
  const command = (action: Record<string, unknown>) => ({
    contributes: {
      commands: [{ id: 'cmd-a', title: '命令', description: '', when: 'always', action }],
    },
    capabilities: ['ui.palette'],
  })

  it('accepts whitelisted navigate targets', () => {
    expect(checkManifest(command({ kind: 'navigate', to: '/settings/appearance' })).ok).toBe(true)
    expect(checkManifest(command({ kind: 'navigate', to: '/project/{{projectId}}/report' })).ok).toBe(true)
  })

  it('rejects javascript:, http:, traversal and unknown sections', () => {
    for (const to of ['javascript:alert(1)', 'https://example.com', '../settings', '/project/{{projectId}}/nope']) {
      const result = checkManifest(command({ kind: 'navigate', to }))
      expect(result.ok).toBe(false)
      expect(codes(result)).toContain('invalid-command-target')
    }
  })

  it('validates copy variables against the whitelist', () => {
    const ok = checkManifest(
      command({ kind: 'copy', text: '{{project.name}} / {{project.id}} / {{project.description}} / {{today}}' }),
    )
    expect(ok.ok).toBe(true)
    const bad = checkManifest(command({ kind: 'copy', text: '{{project.name}} {{secret}}' }))
    expect(bad.ok).toBe(false)
    expect(codes(bad)).toContain('placeholder-not-allowed')
  })

  it('rejects unknown builtin action names', () => {
    const result = checkManifest(command({ kind: 'builtin', name: 'drop-database' }))
    expect(result.ok).toBe(false)
  })
})

describe('panelWidgets 语义 lint', () => {
  const widget = (overrides: Record<string, unknown> = {}) => ({
    id: 'w1',
    title: '覆盖小组件',
    description: '',
    slot: 'project.overview',
    order: 100,
    data: [{ key: 'coverage', query: 'evidence.coverage', params: { limit: 5 } }],
    view: {
      type: 'stack',
      children: [
        { type: 'metric', label: '标注率', value: '{{coverage.ratio}}' },
        {
          type: 'table',
          rows: '{{coverage.byType}}',
          columns: [
            { label: '类型', field: 'type' },
            { label: '数量', field: 'count' },
          ],
        },
      ],
    },
    ...overrides,
  })
  const withWidget = (overrides: Record<string, unknown> = {}) =>
    checkManifest({
      contributes: { panelWidgets: [widget(overrides)] },
      capabilities: ['ui.widget'],
    })

  it('accepts a valid declarative widget', () => {
    const result = withWidget()
    expect(result.problems).toEqual([])
    expect(result.ok).toBe(true)
  })

  it('rejects unknown queries with unknown-query', () => {
    const result = withWidget({ data: [{ key: 'x', query: 'drop.table.projects', params: {} }] })
    expect(result.ok).toBe(false)
    expect(codes(result)).toContain('unknown-query')
  })

  it('rejects unknown data aliases / fields with unknown-field', () => {
    const badAlias = withWidget({ view: { type: 'text', text: '{{nope.value}}' } })
    expect(badAlias.ok).toBe(false)
    expect(codes(badAlias)).toContain('unknown-field')

    const badField = withWidget({
      view: {
        type: 'table',
        rows: '{{coverage.byType}}',
        columns: [{ label: '不存在', field: 'ghost' }],
      },
    })
    expect(badField.ok).toBe(false)
    expect(codes(badField)).toContain('unknown-field')
  })

  it('rejects non-scalar interpolation and row references outside list templates', () => {
    const objectValue = withWidget({ view: { type: 'metric', label: 'x', value: '{{coverage}}' } })
    expect(objectValue.ok).toBe(false)
    expect(codes(objectValue)).toContain('unknown-field')

    const strayRow = withWidget({ view: { type: 'text', text: '{{row.count}}' } })
    expect(strayRow.ok).toBe(false)
    expect(codes(strayRow)).toContain('unknown-field')
  })

  it('supports list row templates and validates row fields', () => {
    const ok = withWidget({
      data: [{ key: 'top', query: 'assumptions.topPriority', params: { limit: 3 } }],
      view: {
        type: 'list',
        items: '{{top}}',
        itemText: '{{row.statement}}（{{row.status}}）',
        empty: '暂无',
      },
    })
    expect(ok.ok).toBe(true)
    const bad = withWidget({
      data: [{ key: 'top', query: 'assumptions.topPriority', params: {} }],
      view: { type: 'list', items: '{{top}}', itemText: '{{row.missing}}' },
    })
    expect(bad.ok).toBe(false)
    expect(codes(bad)).toContain('unknown-field')
  })

  it('rejects views deeper than the depth limit', () => {
    const deep = {
      type: 'stack',
      children: [
        {
          type: 'stack',
          children: [
            {
              type: 'stack',
              children: [{ type: 'stack', children: [{ type: 'text', text: '太深' }] }],
            },
          ],
        },
      ],
    }
    const result = withWidget({ view: deep })
    expect(result.ok).toBe(false)
    expect(codes(result)).toContain('limit-exceeded')
  })

  it('rejects views with more than the node limit', () => {
    const children = Array.from({ length: PLUGIN_LIMITS.widgetNodesMax }, (_, index) => ({
      type: 'text' as const,
      text: `节点 ${index}`,
    }))
    const result = withWidget({ view: { type: 'stack', children } })
    expect(result.ok).toBe(false)
    expect(codes(result)).toContain('limit-exceeded')
  })

  it('rejects row nodes with more than three children', () => {
    const result = withWidget({
      view: {
        type: 'row',
        children: [
          { type: 'text', text: 'a' },
          { type: 'text', text: 'b' },
          { type: 'text', text: 'c' },
          { type: 'text', text: 'd' },
        ],
      },
    })
    expect(result.ok).toBe(false)
  })
})

describe('configSchema / capabilities / i18n', () => {
  it('rejects configSchema in a declarative package with unsupported-config', () => {
    const result = checkManifest({
      configSchema: {
        footer: { type: 'string', label: '页脚文字', default: 'ds' },
      },
    })
    expect(result.ok).toBe(false)
    expect(codes(result)).toContain('unsupported-config')
  })

  it('allows configSchema for bundled (Tier A) manifests', () => {
    const result = checkManifest(
      { configSchema: { footer: { type: 'string', label: '页脚文字', default: 'ds' } } },
      { tier: 'bundled' },
    )
    expect(result.ok).toBe(true)
  })

  it('requires capabilities to cover non-empty contributions', () => {
    const result = checkManifest({ capabilities: [] })
    expect(result.ok).toBe(false)
    expect(codes(result)).toContain('capability-missing')
  })

  it('rejects unknown capabilities', () => {
    const result = checkManifest({ capabilities: ['ai.prompt', 'root.shell'] })
    expect(result.ok).toBe(false)
    expect(codes(result)).toContain('capability-unknown')
  })

  it('warns when i18n has no zh-Hans/en base but still installs', () => {
    const result = checkManifest({
      contributes: {
        i18n: { ja: { title: 'タイトル' } },
      },
      capabilities: ['i18n'],
    })
    expect(result.ok).toBe(true)
    const warning = result.problems.find((problem) => problem.path === 'contributes.i18n')
    expect(warning?.severity).toBe('warning')
  })

  it('rejects i18n with more than 200 keys per locale', () => {
    const entries: Record<string, string> = {}
    for (let i = 0; i < 201; i += 1) entries[`k${i}`] = `v${i}`
    const result = checkManifest({
      contributes: { i18n: { 'zh-Hans': entries } },
      capabilities: ['i18n'],
    })
    expect(result.ok).toBe(false)
    expect(codes(result)).toContain('limit-exceeded')
  })
})

describe('version compatibility & package limits', () => {
  it('accepts minAppVersion equal to or lower than the app version', () => {
    expect(checkManifest({ minAppVersion: '0.2.8' }).ok).toBe(true)
    expect(checkManifest({ minAppVersion: '0.2.0' }).ok).toBe(true)
  })

  it('marks higher minAppVersion as incompatible warning but still installable', () => {
    const result = checkManifest({ minAppVersion: '0.9.0' })
    expect(result.ok).toBe(true)
    const problem = result.problems.find((item) => item.code === 'incompatible')
    expect(problem?.severity).toBe('warning')
    expect(problem?.message).toContain('0.9.0')
  })

  it('rejects same or lower version for an already installed id', () => {
    const same = checkManifest({ id: 'installed-pack', version: '1.0.0' }, { installed: [{ id: 'installed-pack', version: '1.0.0' }] })
    expect(same.ok).toBe(false)
    expect(codes(same)).toContain('version-not-newer')
    const lower = checkManifest({ id: 'installed-pack', version: '0.9.0' }, { installed: [{ id: 'installed-pack', version: '1.0.0' }] })
    expect(codes(lower)).toContain('version-not-newer')
    const newer = checkManifest({ id: 'installed-pack', version: '1.1.0' }, { installed: [{ id: 'installed-pack', version: '1.0.0' }] })
    expect(newer.ok).toBe(true)
  })

  it('rejects packages over the byte limit', () => {
    const big = JSON.stringify(makeManifest({ description: 'x'.repeat(PLUGIN_MAX_BYTES) }))
    const result = validatePluginPackage(big, ctx)
    expect(result.ok).toBe(false)
    expect(codes(result)).toContain('limit-exceeded')
  })

  it('rejects duplicate ids inside one contribution list', () => {
    const result = checkManifest({
      contributes: {
        prompts: [
          { task: 'identify-assumptions', id: 'dup', version: '1.0.0', title: 'a', instruction: '12345678901234567890' },
          { task: 'generate-report', id: 'dup', version: '1.0.0', title: 'b', instruction: '12345678901234567890' },
        ],
      },
      capabilities: ['ai.prompt'],
    })
    expect(result.ok).toBe(false)
    expect(codes(result)).toContain('duplicate-id')
  })
})
