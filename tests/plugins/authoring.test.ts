import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PluginHookBus } from '@/plugins/hooks'
import { PluginRuntime, definePlugin, type PluginContext } from '@/plugins/runtime'
import { PLUGIN_CONFIG_ERROR_CODES, pluginManifestSchema } from '@/schemas/plugin'

/**
 * Documentation drift guard (health-maintenance C2). AUTHORING.md is the only
 * Interface doc for plugin authors, so every `ctx.<member>` it teaches must
 * exist on the real PluginContext built by PluginRuntime, and both READMEs must
 * list the gates CI actually runs.
 */

const authoring = readFileSync(resolve('examples/plugins/AUTHORING.md'), 'utf8')
const readmes = [
  ['README.md', readFileSync(resolve('README.md'), 'utf8')],
  ['README.en.md', readFileSync(resolve('README.en.md'), 'utf8')],
] as const

/** Boot a real runtime and capture the PluginContext it builds for one plugin. */
function captureContext(): PluginContext {
  const captured: { ctx?: PluginContext } = {}
  const probe = definePlugin({
    manifest: pluginManifestSchema.parse({
      $schema: 'dc-plugin/1',
      id: 'ctx-probe',
      name: 'Context probe',
      version: '1.0.0',
      apiVersion: 1,
    }),
    inject: ['config', 'events', 'storage'],
    apply(ctx) {
      captured.ctx = ctx
    },
  })
  const runtime = new PluginRuntime({
    sink: {
      registerPrompt: () => undefined,
      registerCommand: () => undefined,
      registerReportTemplate: () => undefined,
      registerWidget: () => undefined,
      unregisterPlugin: () => undefined,
    },
    hooks: new PluginHookBus(),
    getLocale: () => 'zh-Hans',
  })
  const result = runtime.sync([probe])
  expect(result.status['ctx-probe']).toBe('active')
  const ctx = captured.ctx
  if (!ctx) throw new Error('PluginRuntime did not build a PluginContext')
  return ctx
}

function documentedCtxMembers(): Set<string> {
  return new Set([...authoring.matchAll(/\bctx\.([A-Za-z_][A-Za-z0-9_]*)/g)].map((match) => match[1]))
}

describe('AUTHORING.md stays in sync with the real PluginContext', () => {
  it('actually documents ctx.<member> usages (regex anchor sanity)', () => {
    expect(documentedCtxMembers().size).toBeGreaterThanOrEqual(4)
  })

  it('every documented ctx.<member> exists on the PluginContext built at runtime', () => {
    const ctx = captureContext() as unknown as Record<string, unknown>
    for (const member of documentedCtxMembers()) {
      expect({ member, exists: member in ctx }).toEqual({ member, exists: true })
      expect({ member, defined: ctx[member] !== undefined }).toEqual({ member, defined: true })
    }
  })

  it('no longer teaches the removed emit() / runtime.onEvent API', () => {
    expect(authoring).not.toMatch(/runtime\.onEvent/)
    expect(authoring).not.toMatch(/\bemit\s*\(/)
    expect(authoring).not.toMatch(/\bonEvent\b/)
  })

  it('documents the config validation error surface that exists in the kernel', () => {
    expect(authoring).toContain('PluginConfigError')
    expect(authoring).toContain('PLUGIN_CONFIG_ERROR_CODES')
    for (const code of PLUGIN_CONFIG_ERROR_CODES) {
      expect({ code, documented: authoring.includes(code) }).toEqual({ code, documented: true })
    }
  })
})

describe('README gate docs match CI (ui:check)', () => {
  it('both READMEs list ui:check in the gate table and in the CI step list', () => {
    for (const [name, text] of readmes) {
      const hits = text.match(/ui:check/g) ?? []
      expect({ name, occurrences: hits.length >= 2 }).toEqual({ name, occurrences: true })
      const ciLine = text.split('\n').find((line) => line.includes('ci.yml')) ?? ''
      expect({ name, ciLineMentionsUiCheck: ciLine.includes('ui:check') }).toEqual({
        name,
        ciLineMentionsUiCheck: true,
      })
    }
  })
})
