import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pluginManifestSchema } from '@/schemas/plugin'
import { validatePluginPackage } from '@/plugins/validate'
import { checkManifest, codes, ctx, makeManifest } from './helpers'

const EXAMPLE = readFileSync(resolve('public/plugins/samples/ux-research-pack.dcplugin'), 'utf8')

describe('pluginManifestSchema — dc-plugin/1 契约', () => {
  it('accepts the example package and fills defaults', () => {
    const parsed = pluginManifestSchema.parse(JSON.parse(EXAMPLE))
    expect(parsed.id).toBe('ux-research-pack')
    expect(parsed.apiVersion).toBe(1)
    expect(parsed.version).toBe('1.0.0')
    expect(parsed.minAppVersion).toBe('0.2.8')
    expect(parsed.contributes.prompts).toHaveLength(2)
    expect(parsed.contributes.commands).toHaveLength(2)
    expect(parsed.contributes.reportTemplates).toHaveLength(1)
  })

  it('applies manifest defaults when optional fields are omitted', () => {
    const parsed = pluginManifestSchema.parse({
      id: 'minimal-pack',
      name: 'Minimal',
      version: '1.0.0',
      apiVersion: 1,
    })
    expect(parsed.minAppVersion).toBe('0.2.8')
    expect(parsed.enabledByDefault).toBe(true)
    expect(parsed.description).toBe('')
    expect(parsed.author).toBe('')
    expect(parsed.license).toBe('')
    expect(parsed.capabilities).toEqual([])
    expect(parsed.contributes).toEqual({})
    expect(parsed.configSchema).toEqual({})
    expect(parsed.settings).toEqual({})
  })

  it('rejects missing required fields', () => {
    expect(pluginManifestSchema.safeParse({ name: 'x', version: '1.0.0', apiVersion: 1 }).success).toBe(false)
    expect(pluginManifestSchema.safeParse({ id: 'x-pack', version: '1.0.0', apiVersion: 1 }).success).toBe(false)
    expect(pluginManifestSchema.safeParse({ id: 'x-pack', name: 'x', apiVersion: 1 }).success).toBe(false)
    expect(pluginManifestSchema.safeParse({ id: 'x-pack', name: 'x', version: '1.0.0' }).success).toBe(false)
  })

  it('rejects unknown fields (strictObject)', () => {
    const result = pluginManifestSchema.safeParse({ ...makeManifest(), extraField: true })
    expect(result.success).toBe(false)
    const nested = makeManifest()
    ;(nested.contributes as Record<string, unknown>).bogus = []
    expect(pluginManifestSchema.safeParse(nested).success).toBe(false)
  })

  it('rejects over-long text and invalid ids', () => {
    expect(pluginManifestSchema.safeParse(makeManifest({ name: 'x'.repeat(61) })).success).toBe(false)
    expect(pluginManifestSchema.safeParse(makeManifest({ id: 'Bad_ID' })).success).toBe(false)
    expect(pluginManifestSchema.safeParse(makeManifest({ id: 'a' })).success).toBe(false)
    expect(pluginManifestSchema.safeParse(makeManifest({ description: 'x'.repeat(501) })).success).toBe(false)
  })

  it('rejects non-semver versions including prerelease', () => {
    expect(pluginManifestSchema.safeParse(makeManifest({ version: '1.0' })).success).toBe(false)
    expect(pluginManifestSchema.safeParse(makeManifest({ version: '1.0.0-beta.1' })).success).toBe(false)
    expect(pluginManifestSchema.safeParse(makeManifest({ minAppVersion: 'v0.2.8' })).success).toBe(false)
  })
})

describe('manifest-level problems', () => {
  it('validatePluginPackage returns ok for the example package', () => {
    const result = validatePluginPackage(EXAMPLE, ctx)
    expect(result.ok).toBe(true)
    expect(result.manifest?.id).toBe('ux-research-pack')
    expect(result.problems).toEqual([])
  })

  it('maps invalid / unknown / over-long manifest fields to manifest-invalid or limit-exceeded', () => {
    expect(codes(checkManifest({ extraField: true }))).toContain('manifest-invalid')
    expect(codes(checkManifest({ version: '1.0' }))).toContain('manifest-invalid')
    expect(codes(checkManifest({ name: 'x'.repeat(61) }))).toContain('limit-exceeded')
  })

  it('reserved prefixes and bundled id collisions are rejected', () => {
    expect(codes(checkManifest({ id: 'dc-sample' }))).toContain('id-reserved')
    expect(codes(checkManifest({ id: 'core-sample' }))).toContain('id-reserved')
    const duplicate = checkManifest({ id: 'taken-pack' }, { bundledIds: ['taken-pack'] })
    expect(duplicate.ok).toBe(false)
    expect(codes(duplicate)).toContain('duplicate-id')
  })

  it('rejects apiVersion newer than supported', () => {
    const result = checkManifest({ apiVersion: 2 })
    expect(result.ok).toBe(false)
    expect(codes(result)).toContain('api-unsupported')
  })

  it('tolerates a UTF-8 BOM with a warning and still returns ok', () => {
    const text = `\uFEFF${EXAMPLE}`
    const result = validatePluginPackage(text, ctx)
    expect(result.ok).toBe(true)
    const bom = result.problems.find((problem) => problem.code === 'bom-stripped')
    expect(bom?.severity).toBe('warning')
    expect(bom?.pluginId).toBe('ux-research-pack')
  })

  it('never throws on malformed input', () => {
    expect(validatePluginPackage('{not json', ctx)).toMatchObject({ ok: false })
    expect(codes(validatePluginPackage('{not json', ctx))).toContain('manifest-invalid')
    expect(validatePluginPackage(null as unknown as string, ctx).ok).toBe(false)
    expect(validatePluginPackage('[]', ctx).ok).toBe(false)
  })
})
