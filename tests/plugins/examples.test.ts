import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { validatePluginPackage, type ValidatePluginContext } from '@/plugins/validate'
import { resolvePluginText } from '@/plugins/text'

const packageJson = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as { version: string }
const examplesDir = resolve('examples/plugins')
const files = readdirSync(examplesDir).filter((name) => name.endsWith('.dcplugin')).sort()

const ctx: ValidatePluginContext = {
  appVersion: packageJson.version,
  bundledIds: [],
  installed: [],
  source: 'examples',
}

describe('examples/plugins/*.dcplugin', () => {
  it('has at least one example package', () => {
    expect(files.length).toBeGreaterThan(0)
  })

  it('every example validates cleanly', () => {
    for (const file of files) {
      const text = readFileSync(resolve(examplesDir, file), 'utf8')
      const result = validatePluginPackage(text, ctx)
      const errors = result.problems.filter((problem) => problem.severity === 'error')
      const summary = result.manifest
        ? `✔ ${file} → ${result.manifest.id} v${result.manifest.version} ` +
          `(${(result.manifest.contributes.prompts ?? []).length} prompts, ` +
          `${(result.manifest.contributes.commands ?? []).length} commands, ` +
          `${(result.manifest.contributes.reportTemplates ?? []).length} reportTemplates)`
        : `✘ ${file}`
      console.log(summary)
      if (!result.ok) console.error(JSON.stringify(result.problems, null, 2))
      expect(errors).toEqual([])
      expect(result.ok).toBe(true)
      expect(result.manifest).toBeDefined()
    }
  })

  it('public sample copy is byte-identical to examples/', () => {
    for (const file of files) {
      const exampleText = readFileSync(resolve(examplesDir, file), 'utf8')
      const samplePath = resolve('public/plugins/samples', file)
      expect(readFileSync(samplePath, 'utf8')).toBe(exampleText)
    }
  })

  it('$key titles resolve in both zh-Hans and en', () => {
    for (const file of files) {
      const result = validatePluginPackage(readFileSync(resolve(examplesDir, file), 'utf8'), ctx)
      const manifest = result.manifest!
      const dict = manifest.contributes.i18n
      const rawTitles = [
        ...(manifest.contributes.prompts ?? []).map((prompt) => prompt.title),
        ...(manifest.contributes.commands ?? []).map((command) => command.title),
        ...(manifest.contributes.reportTemplates ?? []).map((template) => template.title),
      ].filter((title) => title.startsWith('$'))
      expect(rawTitles.length).toBeGreaterThan(0)
      for (const locale of ['zh-Hans', 'en'] as const) {
        for (const raw of rawTitles) {
          const resolved = resolvePluginText(manifest.id, raw, dict, locale)
          expect(resolved.startsWith('$')).toBe(false)
          expect(resolved.length).toBeGreaterThan(0)
        }
      }
    }
  })
})
