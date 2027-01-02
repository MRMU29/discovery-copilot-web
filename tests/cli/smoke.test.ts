import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import cliConfig from '../../vite.cli.config'
import { makeFile, project, sampleFile, sampleFileLater } from './fixtures'

/**
 * Smoke test for the real executable: bundles `cli/main.ts` with the repo's
 * own `vite.cli.config.ts` into a throwaway directory (no node_modules there,
 * so it also proves the bundle is self-contained) and runs it as a child
 * process. The generated fixtures are plain invented data.
 */

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  version: string
}

let workDir = ''
let bin = ''
let beforePath = ''
let afterPath = ''
let brokenPath = ''
let schemaBadPath = ''
let missingPath = ''

beforeAll(async () => {
  workDir = mkdtempSync(join(tmpdir(), 'dcopilot-cli-smoke-'))
  await build({
    ...cliConfig,
    configFile: false,
    logLevel: 'silent',
    build: { ...cliConfig.build, outDir: workDir, emptyOutDir: true },
  })
  bin = join(workDir, 'dcopilot.mjs')
  beforePath = join(workDir, 'before.dcopilot')
  afterPath = join(workDir, 'after.dcopilot')
  brokenPath = join(workDir, 'broken.dcopilot')
  schemaBadPath = join(workDir, 'schema-bad.dcopilot')
  missingPath = join(workDir, 'missing.dcopilot')
  writeFileSync(beforePath, JSON.stringify(sampleFile()), 'utf8')
  writeFileSync(afterPath, JSON.stringify(sampleFileLater()), 'utf8')
  writeFileSync(brokenPath, '{"format":"discovery-copilot"', 'utf8')
  writeFileSync(
    schemaBadPath,
    JSON.stringify(makeFile({ projects: [project('p1', { name: '' })] })),
    'utf8',
  )
}, 120_000)

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true })
})

function cli(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8', cwd: workDir })
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

describe('dcopilot bin (built with vite.cli.config.ts)', () => {
  it('is a single self-contained ESM file with a node shebang', () => {
    const bundle = readFileSync(bin, 'utf8')
    expect(bundle.startsWith('#!/usr/bin/env node\n')).toBe(true)
    expect(bundle).not.toMatch(/from ["']zod["']|require\(["']zod["']\)/)
  })

  it('prints version (from package.json) and help with exit 0', () => {
    const version = cli(['--version'])
    expect(version.status).toBe(0)
    expect(version.stdout).toBe(`dcopilot ${pkg.version}\n`)

    const help = cli(['--help'])
    expect(help.status).toBe(0)
    expect(help.stdout).toContain('Usage')
    expect(help.stdout).toContain('assumptionsWithEvidence')
    expect(help.stdout).toContain('Exit codes')

    const commandHelp = cli(['health', '--help'])
    expect(commandHelp.status).toBe(0)
    expect(commandHelp.stdout).toContain('--fail-under')
  })

  it('inspects a file as text and as JSON (exit 0)', () => {
    const text = cli(['inspect', beforePath])
    expect(text.status).toBe(0)
    expect(text.stderr).toBe('')
    expect(text.stdout).toContain('Projects (2)')
    expect(text.stdout).toContain('对账助手')

    const json = cli(['inspect', beforePath, '--json'])
    expect(json.status).toBe(0)
    const report = JSON.parse(json.stdout) as {
      projects: { id: string; name: string; counts: { ostNodes: number } }[]
      health: { assumptionsWithEvidence: number; assumptionsTotal: number }
    }
    expect(report.projects[0]).toMatchObject({ id: 'p1', name: '对账助手', counts: { ostNodes: 6 } })
    expect(report.health).toMatchObject({ assumptionsWithEvidence: 1, assumptionsTotal: 3 })
  })

  it('exits 1 when a --fail-under threshold is missed and 0 when it is met', () => {
    const failing = cli(['health', beforePath, '--fail-under', 'assumptionsWithEvidence=0.5'])
    expect(failing.status).toBe(1)
    expect(failing.stdout).toContain('FAIL  assumptionsWithEvidence >= 0.5')
    expect(failing.stderr).toBe('')

    const passing = cli(['health', beforePath, '--fail-under', 'assumptionsWithEvidence=0.3'])
    expect(passing.status).toBe(0)
    expect(passing.stdout).toContain('PASS  assumptionsWithEvidence >= 0.3')
  })

  it('health --project scopes the ratios and thresholds to one project', () => {
    const json = cli([
      'health',
      beforePath,
      '--project',
      'p1',
      '--fail-under',
      'assumptionsWithEvidence=0.3',
      '--json',
    ])
    expect(json.status).toBe(0)
    expect(json.stderr).toBe('')
    const report = JSON.parse(json.stdout) as {
      project: { id: string; name: string }
      ok: boolean
      metrics: { assumptionsWithEvidence: { value: number; numerator: number; denominator: number } }
      projects: { id: string }[]
      checks: { pass: boolean }[]
    }
    expect(report.project).toEqual({ id: 'p1', name: '对账助手' })
    expect(report.projects.map((p) => p.id)).toEqual(['p1'])
    expect(report.metrics.assumptionsWithEvidence).toEqual({ value: 1 / 3, numerator: 1, denominator: 3 })
    expect(report.checks[0]!.pass).toBe(true)

    const byName = cli(['health', beforePath, '--project', '对账助手'])
    expect(byName.status).toBe(0)
    expect(byName.stdout).toContain('Project: p1  对账助手')
    expect(byName.stdout).not.toContain('旧项目')

    const failing = cli(['health', beforePath, '--project', 'p1', '--fail-under', 'decisionsWithEvidence=0.5'])
    expect(failing.status).toBe(1)
    expect(failing.stdout).toContain('FAIL  decisionsWithEvidence >= 0.5')

    const unknown = cli(['health', beforePath, '--project', 'nope'])
    expect(unknown.status).toBe(2)
    expect(unknown.stdout).toBe('')
    expect(unknown.stderr).toContain("--project 'nope' matches no project")
  })

  it('diffs two files as text and as JSON (exit 0 either way)', () => {
    const text = cli(['diff', beforePath, afterPath])
    expect(text.status).toBe(0)
    expect(text.stdout).toContain('renamed: "对账助手" -> "对账助手 Pro"')
    expect(text.stdout).toContain('outcome: none -> refuted')

    const changed = cli(['diff', beforePath, afterPath, '--json'])
    expect(changed.status).toBe(0)
    const report = JSON.parse(changed.stdout) as {
      identical: boolean
      decisions: { superseded: { id: string }[]; added: { id: string }[] }
      experiments: { outcomeChanged: { id: string; to: string }[] }
    }
    expect(report.identical).toBe(false)
    expect(report.decisions.superseded.map((row) => row.id)).toEqual(['d1'])
    expect(report.decisions.added.map((row) => row.id)).toEqual(['d4'])
    expect(report.experiments.outcomeChanged[0]).toMatchObject({ id: 'e2', to: 'refuted' })

    const same = cli(['diff', beforePath, beforePath])
    expect(same.status).toBe(0)
    expect(same.stdout).toContain('No changes.')
  })

  it('exits 2 on usage errors', () => {
    const noArgs = cli([])
    expect(noArgs.status).toBe(2)
    expect(noArgs.stderr).toContain('Usage')

    const unknownCommand = cli(['apply', beforePath])
    expect(unknownCommand.status).toBe(2)
    expect(unknownCommand.stderr).toContain("unknown command 'apply'")

    const badThreshold = cli(['health', beforePath, '--fail-under', 'notAMetric=0.5'])
    expect(badThreshold.status).toBe(2)
    expect(badThreshold.stderr).toContain("unknown metric 'notAMetric'")
  })

  it('exits 3 for missing, corrupt and schema-invalid files', () => {
    const missing = cli(['inspect', missingPath])
    expect(missing.status).toBe(3)
    expect(missing.stderr).toContain('no such file or directory')

    const broken = cli(['inspect', brokenPath])
    expect(broken.status).toBe(3)
    expect(broken.stderr).toContain('not valid JSON')

    const schemaBad = cli(['inspect', schemaBadPath])
    expect(schemaBad.status).toBe(3)
    expect(schemaBad.stderr).toContain('projects.0.name')

    const diffMissing = cli(['diff', beforePath, missingPath])
    expect(diffMissing.status).toBe(3)
    expect(diffMissing.stdout).toBe('')
  })
})
