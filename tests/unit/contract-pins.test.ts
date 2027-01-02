import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BUNDLED_PLUGINS } from '@/plugins/bundled'
import { parseSemver, satisfiesMinApp } from '@/plugins/semver'
import { pluginManifestSchema } from '@/schemas/plugin'
import { DCOPILT_FORMAT, DCOPILT_FORMAT_VERSION } from '@/services/backup/schema'

/**
 * Irreversible contract pins (health-maintenance C1). Each value below sits on
 * a path where a silent regression leaves the suite green today:
 * - a four-part package version makes `satisfiesMinApp` (strict x.y.z) reject
 *   every bundled plugin, silently disabling all of them;
 * - a different IndexedDB name makes existing local data look vanished;
 * - a weakened `script-src` erodes the CSP security boundary;
 * - a different `.dcopilot` format name/version breaks every existing backup.
 * If one of these values is changed on purpose, update this test in the same commit.
 */

const readText = (path: string): string => readFileSync(resolve(path), 'utf8')
const pkg = JSON.parse(readText('package.json')) as { version: string }

function directives(policy: string): Map<string, string[]> {
  const map = new Map<string, string[]>()
  for (const part of policy.split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean)
    if (tokens.length === 0) continue
    map.set(tokens[0].toLowerCase(), tokens.slice(1))
  }
  return map
}

/**
 * Pull the CSP policy string out of a source file: a quoted string literal
 * (`vite.config.ts` meta injection) or a single `_headers` line.
 */
function extractCspPolicy(source: string, label: string): string {
  const anchor = source.indexOf('default-src')
  if (anchor < 0) throw new Error(`${label}: no CSP policy (default-src) found`)
  const at = source.lastIndexOf('\n', anchor) + 1
  const before = source.slice(at, anchor)
  const open = /(["'`])\s*$/.exec(before)
  if (open) {
    const quote = open[1]
    const closeAt = source.indexOf(quote, anchor)
    if (closeAt < 0) throw new Error(`${label}: unterminated CSP string literal`)
    return source.slice(at + before.lastIndexOf(quote) + 1, closeAt)
  }
  const lineEnd = source.indexOf('\n', anchor)
  return source.slice(anchor, lineEnd < 0 ? source.length : lineEnd).trim()
}

function expectScriptSrcSelfOnly(policy: string, label: string): void {
  const map = directives(policy)
  // Guard against a truncated/garbled extraction passing the assertions below.
  expect({ label, hasDefault: map.has('default-src'), size: map.size > 3 }).toEqual({
    label,
    hasDefault: true,
    size: true,
  })
  const scriptSrc = map.get('script-src')
  expect(scriptSrc, `${label}: script-src directive missing`).toBeDefined()
  expect(scriptSrc).toContain("'self'")
  for (const token of scriptSrc ?? []) {
    // Any quoting form of the unsafe tokens counts: `'unsafe-inline'` or bare.
    expect({ label, token, unsafe: /unsafe-inline|unsafe-eval|^\*$|^https?:/i.test(token) }).toEqual({
      label,
      token,
      unsafe: false,
    })
  }
}

describe('contract pin · package.json version is strict three-part x.y.z', () => {
  it('version matches /^\\d+\\.\\d+\\.\\d+$/ and parses as semver', () => {
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/)
    expect(parseSemver(pkg.version)).not.toBeNull()
  })

  it('every bundled plugin manifest is compatible with the current app version', () => {
    expect(BUNDLED_PLUGINS.length).toBeGreaterThan(0)
    for (const bundled of BUNDLED_PLUGINS) {
      const manifest = pluginManifestSchema.parse(bundled.manifest)
      expect({
        id: manifest.id,
        minAppVersion: manifest.minAppVersion,
        compatible: satisfiesMinApp(manifest.minAppVersion, pkg.version),
      }).toEqual({ id: manifest.id, minAppVersion: manifest.minAppVersion, compatible: true })
    }
  })
})

describe('contract pin · IndexedDB database name is immutable', () => {
  it("src/db/db.ts opens super('discovery-copilot')", () => {
    const source = readText('src/db/db.ts')
    expect(source).toMatch(/super\(\s*['"]discovery-copilot['"]\s*\)/)
  })
})

describe('contract pin · main-app CSP keeps script-src self only', () => {
  it('vite.config.ts meta CSP', () => {
    const source = readText('vite.config.ts')
    expect(source).toContain('Content-Security-Policy')
    expectScriptSrcSelfOnly(extractCspPolicy(source, 'vite.config.ts'), 'vite.config.ts')
  })

  it('public/_headers Content-Security-Policy header', () => {
    const source = readText('public/_headers')
    expect(source).toMatch(/^\s*Content-Security-Policy:/m)
    expectScriptSrcSelfOnly(extractCspPolicy(source, 'public/_headers'), 'public/_headers')
  })
})

describe('contract pin · .dcopilot format identity', () => {
  it('format name and version are fixed', () => {
    expect(DCOPILT_FORMAT).toBe('discovery-copilot')
    expect(DCOPILT_FORMAT_VERSION).toBe(2)
  })
})
