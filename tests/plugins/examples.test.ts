import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { validatePluginPackage, type ValidatePluginContext } from '@/plugins/validate'
import { resolvePluginText } from '@/plugins/text'

const packageJson = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as { version: string }
// S8：示例包只在 `public/plugins/samples/` 保留唯一一份（UI 空态下载与测试都读它），
// `examples/plugins/` 不再放字节级重复副本。
const samplesDir = resolve('public/plugins/samples')
const files = readdirSync(samplesDir).filter((name) => name.endsWith('.dcplugin')).sort()

const ctx: ValidatePluginContext = {
  appVersion: packageJson.version,
  bundledIds: [],
  installed: [],
  source: 'examples',
}

describe('public/plugins/samples/*.dcplugin', () => {
  it('has at least one sample package', () => {
    expect(files.length).toBeGreaterThan(0)
  })

  it('every sample validates cleanly', () => {
    for (const file of files) {
      const text = readFileSync(resolve(samplesDir, file), 'utf8')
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

  it('examples/plugins keeps no duplicate .dcplugin copies (single source: public/plugins/samples)', () => {
    const examplesDir = resolve('examples/plugins')
    const duplicates = readdirSync(examplesDir).filter((name) => name.endsWith('.dcplugin'))
    expect(duplicates).toEqual([])
  })

  it('$key titles resolve in both zh-Hans and en', () => {
    for (const file of files) {
      const result = validatePluginPackage(readFileSync(resolve(samplesDir, file), 'utf8'), ctx)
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
