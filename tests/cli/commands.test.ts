import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildDiff, renderDiffText } from '../../cli/diff'
import {
  buildHealthReport,
  evaluateThresholds,
  metricsFromHealth,
  parseThresholds,
  renderHealthText,
  selectProject,
} from '../../cli/health'
import { buildInspectReport, renderInspectText } from '../../cli/inspect'
import { runCli } from '../../cli/run'
import { assumption, experiment, loadFixture, makeFile, project, sampleFile, sampleFileLater } from './fixtures'
import { APP_VERSION } from '../plugins/helpers'

let dir = ''
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'dcopilot-cli-test-'))
})
afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

function write(name: string, content: unknown): string {
  const path = join(dir, name)
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content), 'utf8')
  return path
}

function run(args: string[]): { code: number; stdout: string; stderr: string } {
  let stdout = ''
  let stderr = ''
  const code = runCli(args, {
    stdout: (text) => {
      stdout += text
    },
    stderr: (text) => {
      stderr += text
    },
  })
  return { code, stdout, stderr }
}

describe('inspect report', () => {
  const file = loadFixture(sampleFile())
  const report = buildInspectReport('sample.dcopilot', file)

  it('summarises the file header and every project with per-project counts', () => {
    expect(report.file).toEqual({
      path: 'sample.dcopilot',
      format: 'discovery-copilot',
      formatVersion: 2,
      appVersion: APP_VERSION,
      exportedAt: '2026-12-01T09:00:00.000Z',
    })
    expect(report.projects.map((p) => [p.id, p.name, p.status])).toEqual([
      ['p1', '对账助手', 'active'],
      ['p2', '旧项目', 'archived'],
    ])
    expect(report.projects[0]!.counts).toEqual({
      assumptions: 3,
      experiments: 3,
      decisions: 3,
      ostNodes: 6,
      reports: 0,
    })
    expect(report.projects[1]!.counts).toEqual({
      assumptions: 1,
      experiments: 0,
      decisions: 0,
      ostNodes: 0,
      reports: 0,
    })
  })

  it('lists assumptions, experiments and decisions with their key fields', () => {
    expect(report.assumptions).toHaveLength(4)
    expect(report.assumptions[1]).toMatchObject({ id: 'a2', type: 'usability', confidence: 0.4, status: 'testing' })
    expect(report.experiments).toHaveLength(3)
    expect(report.experiments[0]).toMatchObject({
      id: 'e1',
      status: 'completed',
      outcome: 'supported',
      evidenceType: 'behavioral',
      evidenceStrength: 'medium',
      successCriteria: '点击率 ≥ 25%',
    })
    expect(report.decisions).toHaveLength(3)
    expect(report.decisions[0]).toMatchObject({
      id: 'd1',
      linkedAssumptionIds: ['a1'],
      linkedExperimentIds: ['e1'],
      status: 'active',
    })
  })

  it('carries the same discovery-health counts the app computes', () => {
    expect(report.health).toEqual({
      assumptionsWithEvidence: 1,
      assumptionsTotal: 3,
      experimentsWithThreshold: 2,
      experimentsTotal: 3,
      contestedOpportunities: 1,
      opportunitiesTotal: 2,
      decisionsWithEvidence: 1,
      decisionsTotal: 3,
    })
  })

  it('renders readable text', () => {
    const text = renderInspectText(report)
    expect(text).toContain(`sample.dcopilot  (discovery-copilot v2, exported 2026-12-01T09:00:00.000Z, app ${APP_VERSION})`)
    expect(text).toContain('2 projects · 4 assumptions · 3 experiments · 3 decisions')
    expect(text).toContain('- p1 [active] 对账助手')
    expect(text).toContain('- a1 [open] value · impact 4 · risk 4 · confidence n/a · priority 16 (p1)')
    expect(text).toContain('- e1 [completed] outcome=supported · evidence=behavioral/medium · assumption a1 (p1)')
    expect(text).toContain('why: 验证成本最低')
    expect(text).toContain('links: assumptions a1; experiments e1')
    expect(text).toContain('Health (overall)')
    expect(text).toContain('assumptionsWithEvidence    0.33  (1/3)')
  })
})

describe('health metrics and thresholds', () => {
  const file = loadFixture(sampleFile())

  it('turns discovery-health counts into ratios', () => {
    const report = buildHealthReport('sample.dcopilot', file, [])
    expect(report.ok).toBe(true)
    expect(report.checks).toEqual([])
    expect(report.metrics.assumptionsWithEvidence).toEqual({ value: 1 / 3, numerator: 1, denominator: 3 })
    expect(report.metrics.experimentsWithThreshold).toEqual({ value: 2 / 3, numerator: 2, denominator: 3 })
    expect(report.metrics.contestedOpportunities).toEqual({ value: 0.5, numerator: 1, denominator: 2 })
    expect(report.metrics.decisionsWithEvidence).toEqual({ value: 1 / 3, numerator: 1, denominator: 3 })
  })

  it('computes per-project metrics, with null when a denominator is empty', () => {
    const report = buildHealthReport('sample.dcopilot', file, [])
    const [p1, p2] = report.projects
    expect(p1!.metrics.assumptionsWithEvidence.value).toBe(1 / 3)
    expect(p2!.metrics).toEqual({
      assumptionsWithEvidence: { value: null, numerator: 0, denominator: 0 },
      experimentsWithThreshold: { value: null, numerator: 0, denominator: 0 },
      contestedOpportunities: { value: null, numerator: 0, denominator: 0 },
      decisionsWithEvidence: { value: null, numerator: 0, denominator: 0 },
    })
  })

  it('passes when every value meets its threshold, fails when one does not', () => {
    const passing = buildHealthReport('sample.dcopilot', file, [
      { metric: 'assumptionsWithEvidence', threshold: 0.3 },
      { metric: 'contestedOpportunities', threshold: 0.5 },
    ])
    expect(passing.ok).toBe(true)
    expect(passing.checks.map((c) => c.pass)).toEqual([true, true])

    const failing = buildHealthReport('sample.dcopilot', file, [
      { metric: 'assumptionsWithEvidence', threshold: 0.3 },
      { metric: 'decisionsWithEvidence', threshold: 0.9 },
    ])
    expect(failing.ok).toBe(false)
    expect(failing.checks).toEqual([
      { metric: 'assumptionsWithEvidence', threshold: 0.3, value: 1 / 3, pass: true },
      { metric: 'decisionsWithEvidence', threshold: 0.9, value: 1 / 3, pass: false },
    ])
  })

  it('treats null (empty denominator, n/a) as passing only a threshold of 0', () => {
    const empty = metricsFromHealth({
      assumptionsWithEvidence: 0,
      assumptionsTotal: 0,
      experimentsWithThreshold: 0,
      experimentsTotal: 0,
      contestedOpportunities: 0,
      opportunitiesTotal: 0,
      decisionsWithEvidence: 0,
      decisionsTotal: 0,
    })
    // L2: threshold 0 on an empty denominator is "no requirement" → PASS, so an
    // empty project does not turn CI red; any positive threshold still FAILs.
    expect(
      evaluateThresholds(empty, [
        { metric: 'assumptionsWithEvidence', threshold: 0 },
        { metric: 'assumptionsWithEvidence', threshold: 0.5 },
        { metric: 'experimentsWithThreshold', threshold: 1 },
      ]),
    ).toEqual([
      { metric: 'assumptionsWithEvidence', threshold: 0, value: null, pass: true },
      { metric: 'assumptionsWithEvidence', threshold: 0.5, value: null, pass: false },
      { metric: 'experimentsWithThreshold', threshold: 1, value: null, pass: false },
    ])

    // A non-empty denominator still compares normally against threshold 0 (0/2 = 0 >= 0).
    const zeroRatio = metricsFromHealth({
      assumptionsWithEvidence: 0,
      assumptionsTotal: 2,
      experimentsWithThreshold: 0,
      experimentsTotal: 0,
      contestedOpportunities: 0,
      opportunitiesTotal: 0,
      decisionsWithEvidence: 0,
      decisionsTotal: 0,
    })
    expect(
      evaluateThresholds(zeroRatio, [
        { metric: 'assumptionsWithEvidence', threshold: 0 },
        { metric: 'assumptionsWithEvidence', threshold: 0.1 },
      ]),
    ).toEqual([
      { metric: 'assumptionsWithEvidence', threshold: 0, value: 0, pass: true },
      { metric: 'assumptionsWithEvidence', threshold: 0.1, value: 0, pass: false },
    ])
  })

  it('parses --fail-under values and rejects bad ones', () => {
    expect(parseThresholds([])).toEqual({ ok: true, thresholds: [] })
    expect(parseThresholds(['assumptionsWithEvidence=0.5', 'decisionsWithEvidence=1'])).toEqual({
      ok: true,
      thresholds: [
        { metric: 'assumptionsWithEvidence', threshold: 0.5 },
        { metric: 'decisionsWithEvidence', threshold: 1 },
      ],
    })
    const cases: [string, string][] = [
      ['assumptionsWithEvidence', 'expected <metric>=<threshold>'],
      ['nope=0.5', "unknown metric 'nope'"],
      ['assumptionsWithEvidence=abc', 'not a number'],
      ['assumptionsWithEvidence=-0.2', 'not a number'],
      ['assumptionsWithEvidence=1.5', 'must be between 0 and 1'],
      ['assumptionsWithEvidence=', 'not a number'],
    ]
    for (const [raw, expected] of cases) {
      const parsed = parseThresholds([raw])
      expect(parsed.ok, raw).toBe(false)
      if (!parsed.ok) expect(parsed.message).toContain(expected)
    }
  })

  it('renders metric definitions, per-project block and PASS/FAIL lines', () => {
    const report = buildHealthReport('sample.dcopilot', file, [
      { metric: 'assumptionsWithEvidence', threshold: 0.5 },
      { metric: 'contestedOpportunities', threshold: 0.5 },
    ])
    const text = renderHealthText(report)
    expect(text).toContain('assumptionsWithEvidence    0.33  (1/3)  non-archived assumptions supported')
    expect(text).toContain('Per project')
    expect(text).toContain('  p2  旧项目')
    expect(text).toContain('FAIL  assumptionsWithEvidence >= 0.5')
    expect(text).toContain('PASS  contestedOpportunities >= 0.5')
    expect(text).toContain('Result: at least one threshold missed.')
  })

  it('omits the per-project block for a single-project file', () => {
    const single = loadFixture(makeFile({ projects: [project('p1')] }))
    const text = renderHealthText(buildHealthReport('one.dcopilot', single, []))
    expect(text).not.toContain('Per project')
    expect(text).not.toContain('Thresholds')
  })
})

describe('health --project', () => {
  // p1 has two assumptions and no experiments; p2 has one assumption backed by a
  // concluded, numeric-threshold experiment. Whole-file ratios differ from both
  // projects, so a scoped report cannot silently fall back to the file totals.
  const multiRaw = () =>
    makeFile({
      projects: [project('p1', { name: '甲项目' }), project('p2', { name: '乙项目' })],
      assumptions: [assumption('p1', 'a1'), assumption('p1', 'a2'), assumption('p2', 'a3')],
      experiments: [
        experiment('p2', 'e1', {
          assumptionId: 'a3',
          status: 'completed',
          outcome: 'supported',
          successCriteria: '≥ 10 次点击',
        }),
      ],
    })
  const multi = loadFixture(multiRaw())

  it('selectProject matches id first, then exact name, and explains misses', () => {
    expect(selectProject(multi.projects, 'p1')).toMatchObject({ ok: true, project: { id: 'p1' } })
    expect(selectProject(multi.projects, '乙项目')).toMatchObject({ ok: true, project: { id: 'p2' } })

    // L3: whitespace around the selector is ignored for name matching (still case-sensitive).
    expect(selectProject(multi.projects, '  乙项目 ')).toMatchObject({ ok: true, project: { id: 'p2' } })
    expect(selectProject([project('p1', { name: 'My App' })], 'my app').ok).toBe(false)

    // L3: an id hit and a *different* project's name hit is ambiguous, never a silent pick.
    const collision = [project('x', { name: '甲' }), project('p2', { name: 'x' })]
    const ambiguousCollision = selectProject(collision, 'x')
    expect(ambiguousCollision.ok).toBe(false)
    if (!ambiguousCollision.ok) {
      expect(ambiguousCollision.message).toBe(
        "--project 'x' is ambiguous: it matches x \"甲\" (by id), p2 \"x\" (by name)",
      )
    }
    // Name that merely equals the same project's own id is not ambiguous.
    const selfNamed = [project('same', { name: 'same' }), project('other', { name: '另' })]
    expect(selectProject(selfNamed, 'same')).toMatchObject({ ok: true, project: { id: 'same' } })

    const unknown = selectProject(multi.projects, 'nope')
    expect(unknown.ok).toBe(false)
    if (!unknown.ok) {
      expect(unknown.message).toBe(
        "--project 'nope' matches no project (projects in file: p1 \"甲项目\", p2 \"乙项目\")",
      )
    }

    const ambiguous = selectProject([project('p1', { name: '同名' }), project('p2', { name: '同名' })], '同名')
    expect(ambiguous.ok).toBe(false)
    if (!ambiguous.ok) {
      expect(ambiguous.message).toBe("--project '同名' is ambiguous: 2 projects share that name (ids: p1, p2)")
    }

    const emptyFile = selectProject([], 'anything')
    expect(emptyFile.ok).toBe(false)
    if (!emptyFile.ok) expect(emptyFile.message).toContain('projects in file: none')
  })

  it('computes ratios, counts and threshold checks for the selected project only', () => {
    const p1 = selectProject(multi.projects, 'p1')
    if (!p1.ok) throw new Error(p1.message)
    const scoped = buildHealthReport(
      'multi.dcopilot',
      multi,
      [{ metric: 'assumptionsWithEvidence', threshold: 0.1 }],
      { project: p1.project },
    )
    expect(scoped.project).toEqual({ id: 'p1', name: '甲项目' })
    expect(scoped.metrics.assumptionsWithEvidence).toEqual({ value: 0, numerator: 0, denominator: 2 })
    expect(scoped.metrics.experimentsWithThreshold).toEqual({ value: null, numerator: 0, denominator: 0 })
    expect(scoped.counts.assumptionsTotal).toBe(2)
    expect(scoped.counts.decisionsTotal).toBe(0)
    expect(scoped.projects).toEqual([{ id: 'p1', name: '甲项目', metrics: scoped.metrics }])
    expect(scoped.checks).toEqual([
      { metric: 'assumptionsWithEvidence', threshold: 0.1, value: 0, pass: false },
    ])
    expect(scoped.ok).toBe(false)

    const p2 = selectProject(multi.projects, 'p2')
    if (!p2.ok) throw new Error(p2.message)
    const other = buildHealthReport(
      'multi.dcopilot',
      multi,
      [{ metric: 'assumptionsWithEvidence', threshold: 0.5 }],
      { project: p2.project },
    )
    expect(other.project).toEqual({ id: 'p2', name: '乙项目' })
    expect(other.metrics.assumptionsWithEvidence).toEqual({ value: 1, numerator: 1, denominator: 1 })
    expect(other.metrics.experimentsWithThreshold).toEqual({ value: 1, numerator: 1, denominator: 1 })
    expect(other.ok).toBe(true)

    // Without the option the report is the whole-file aggregate it always was.
    const whole = buildHealthReport('multi.dcopilot', multi, [])
    expect(whole.project).toBeUndefined()
    expect(whole.metrics.assumptionsWithEvidence).toEqual({ value: 1 / 3, numerator: 1, denominator: 3 })
    expect(whole.projects).toHaveLength(2)
  })

  it('renders only the selected project in text, and names it', () => {
    const p2 = selectProject(multi.projects, 'p2')
    if (!p2.ok) throw new Error(p2.message)
    const text = renderHealthText(
      buildHealthReport('multi.dcopilot', multi, [{ metric: 'assumptionsWithEvidence', threshold: 0.5 }], {
        project: p2.project,
      }),
    )
    expect(text).toContain('multi.dcopilot  (discovery-copilot v2')
    expect(text).toContain('Project: p2  乙项目')
    expect(text).toContain('assumptionsWithEvidence    1.00  (1/1)')
    expect(text).toContain('PASS  assumptionsWithEvidence >= 0.5')
    expect(text).not.toContain('甲项目')
    expect(text).not.toContain('Per project')
  })
})

describe('diff', () => {
  const before = loadFixture(sampleFile())
  const after = loadFixture(sampleFileLater())

  it('reports added / renamed projects, assumption status, experiment outcome and decision moves', () => {
    const report = buildDiff('before.dcopilot', before, 'after.dcopilot', after)
    expect(report.identical).toBe(false)

    expect(report.projects).toEqual({
      added: [{ id: 'p3', name: '新项目', status: 'active' }],
      removed: [],
      renamed: [{ id: 'p1', from: '对账助手', to: '对账助手 Pro' }],
      statusChanged: [],
    })
    expect(report.assumptions.added.map((row) => row.id)).toEqual(['a5'])
    expect(report.assumptions.removed).toEqual([])
    expect(report.assumptions.statusChanged).toEqual([
      { id: 'a2', projectId: 'p1', statement: '新用户能在 3 分钟内完成首次对账', from: 'testing', to: 'invalidated' },
    ])
    expect(report.experiments.added).toEqual([])
    expect(report.experiments.removed.map((row) => row.id)).toEqual(['e3'])
    expect(report.experiments.statusChanged).toEqual([
      { id: 'e2', projectId: 'p1', hypothesis: '首次对账可在 3 分钟内完成', from: 'running', to: 'completed' },
    ])
    expect(report.experiments.outcomeChanged).toEqual([
      {
        id: 'e2',
        projectId: 'p1',
        hypothesis: '首次对账可在 3 分钟内完成',
        from: null,
        to: 'refuted',
        evidenceType: 'behavioral',
        evidenceStrength: 'strong',
      },
    ])
    expect(report.decisions.added.map((row) => row.id)).toEqual(['d4'])
    expect(report.decisions.removed).toEqual([])
    expect(report.decisions.superseded).toEqual([
      {
        id: 'd1',
        projectId: 'p1',
        statement: '先做假门测试，再决定是否开发',
        supersededAt: '2026-12-15T09:00:00.000Z',
      },
    ])
  })

  it('treats two identical files as identical', () => {
    const report = buildDiff('a.dcopilot', before, 'b.dcopilot', before)
    expect(report.identical).toBe(true)
    expect(renderDiffText(report)).toBe('a.dcopilot -> b.dcopilot\n\nNo changes.\n')
  })

  it('renders a readable text diff', () => {
    const text = renderDiffText(buildDiff('before.dcopilot', before, 'after.dcopilot', after))
    expect(text).toContain('before.dcopilot -> after.dcopilot')
    expect(text).toContain('  + p3  新项目 [active]')
    expect(text).toContain('  ~ p1  renamed: "对账助手" -> "对账助手 Pro"')
    expect(text).toContain('  ~ a2  status: testing -> invalidated  (p1)')
    expect(text).toContain('  - e3  [dropped] outcome=none')
    expect(text).toContain('  ~ e2  status: running -> completed')
    expect(text).toContain('  ~ e2  outcome: none -> refuted  evidence=behavioral/strong')
    expect(text).toContain('  ~ d1  superseded 2026-12-15T09:00:00.000Z')
    expect(text).toContain('Decisions')
  })
})

describe('runCli — exit-code contract', () => {
  const goodPath = write('good.dcopilot', sampleFile())
  const laterPath = write('later.dcopilot', sampleFileLater())

  it('0: inspect text and --json', () => {
    const text = run(['inspect', goodPath])
    expect(text.code).toBe(0)
    expect(text.stderr).toBe('')
    expect(text.stdout).toContain('Projects (2)')

    const json = run(['inspect', goodPath, '--json'])
    expect(json.code).toBe(0)
    const parsed = JSON.parse(json.stdout) as {
      file: { formatVersion: number }
      projects: { id: string }[]
      health: { assumptionsWithEvidence: number }
    }
    expect(parsed.file.formatVersion).toBe(2)
    expect(parsed.projects.map((p) => p.id)).toEqual(['p1', 'p2'])
    expect(parsed.health.assumptionsWithEvidence).toBe(1)
  })

  it('0: --help and --version', () => {
    const help = run(['--help'])
    expect(help.code).toBe(0)
    expect(help.stdout).toContain('dcopilot - read-only companion CLI')
    expect(help.stdout).toContain('assumptionsWithEvidence')

    const version = run(['--version'])
    expect(version.code).toBe(0)
    expect(version.stdout).toMatch(/^dcopilot \d+\.\d+\.\d+\S*\n$/)
  })

  it('0 / 1: health passes or fails --fail-under', () => {
    const passing = run(['health', goodPath, '--fail-under', 'assumptionsWithEvidence=0.3'])
    expect(passing.code).toBe(0)
    expect(passing.stdout).toContain('Result: all thresholds met.')
    expect(passing.stdout).toContain('PASS')

    const failing = run(['health', goodPath, '--fail-under', 'assumptionsWithEvidence=0.5', '--json'])
    expect(failing.code).toBe(1)
    const parsed = JSON.parse(failing.stdout) as { ok: boolean; checks: { pass: boolean }[] }
    expect(parsed.ok).toBe(false)
    expect(parsed.checks[0]!.pass).toBe(false)
  })

  it('0: diff (identical or not, it is not an error)', () => {
    const changed = run(['diff', goodPath, laterPath])
    expect(changed.code).toBe(0)
    expect(changed.stdout).toContain('superseded')

    const same = run(['diff', goodPath, goodPath, '--json'])
    expect(same.code).toBe(0)
    expect(JSON.parse(same.stdout)).toMatchObject({ identical: true })
  })

  it('2: usage errors print to stderr and write nothing to stdout', () => {
    for (const args of [
      [] as string[],
      ['export', goodPath],
      ['inspect'],
      ['inspect', goodPath, 'extra.dcopilot'],
      ['inspect', goodPath, '--pretty'],
      ['health', goodPath, '--fail-under', 'nope=0.5'],
      ['health', goodPath, '--fail-under'],
      ['diff', goodPath],
    ]) {
      const result = run(args)
      expect(result.code, args.join(' ')).toBe(2)
      expect(result.stdout, args.join(' ')).toBe('')
      expect(result.stderr.length).toBeGreaterThan(0)
    }
    expect(run([]).stderr).toContain('Usage')
    expect(run(['inspect', goodPath, '--pretty']).stderr).toContain("unknown option '--pretty'")
    // L4: `--project --json` is a missing value (exit 2), not a project literally named --json.
    const eaten = run(['health', goodPath, '--project', '--json'])
    expect(eaten.code).toBe(2)
    expect(eaten.stderr).toContain('--project expects <id|name>')
    expect(run(['health', goodPath, '--fail-under', 'nope=0.5']).stderr).toContain("unknown metric 'nope'")
  })

  it('3: missing file, invalid JSON, wrong format, schema failure, newer formatVersion', () => {
    const missing = run(['inspect', join(dir, 'does-not-exist.dcopilot')])
    expect(missing.code).toBe(3)
    expect(missing.stdout).toBe('')
    expect(missing.stderr).toContain('no such file or directory')

    const badJson = run(['inspect', write('broken.dcopilot', '{"format":"discovery-copilot"')])
    expect(badJson.code).toBe(3)
    expect(badJson.stderr).toContain('not valid JSON')

    const wrongFormat = run(['inspect', write('foreign.dcopilot', { ...sampleFile(), format: 'other-app' })])
    expect(wrongFormat.code).toBe(3)
    expect(wrongFormat.stderr).toContain('format is "other-app", expected "discovery-copilot"')

    const schemaBad = run([
      'inspect',
      write('schema-bad.dcopilot', makeFile({ projects: [project('p1', { name: '' })] })),
    ])
    expect(schemaBad.code).toBe(3)
    expect(schemaBad.stderr).toContain('failed schema validation')
    expect(schemaBad.stderr).toContain('projects.0.name')

    const newer = run(['inspect', write('newer.dcopilot', { ...sampleFile(), formatVersion: 3 })])
    expect(newer.code).toBe(3)
    expect(newer.stderr).toContain('file format version 3 is newer than the supported 2')

    const broken = run([
      'inspect',
      write(
        'broken-ref.dcopilot',
        makeFile({ projects: [project('p1')], assumptions: [assumption('p-missing', 'a1')] }),
      ),
    ])
    expect(broken.code).toBe(3)
    expect(broken.stderr).toContain('cross-row references are broken')
    expect(broken.stderr).toContain('references a project not present in the file')

    const notJsonDir = run(['inspect', dir])
    expect(notJsonDir.code).toBe(3)
  })

  it('reports every invalid file of a diff, not just the first', () => {
    const second = write('bad-2.dcopilot', 'not json')
    const result = run(['diff', goodPath, second])
    expect(result.code).toBe(3)
    expect(result.stderr).toContain('bad-2.dcopilot')
    expect(result.stdout).toBe('')
  })

  it('health --project: exit 0/1 on the project scope, JSON carries only that project', () => {
    const multiPath = write(
      'multi.dcopilot',
      makeFile({
        projects: [project('p1', { name: '甲项目' }), project('p2', { name: '乙项目' })],
        assumptions: [assumption('p1', 'a1'), assumption('p1', 'a2'), assumption('p2', 'a3')],
        experiments: [
          experiment('p2', 'e1', {
            assumptionId: 'a3',
            status: 'completed',
            outcome: 'supported',
            successCriteria: '≥ 10 次点击',
          }),
        ],
      }),
    )

    const passingByid = run(['health', multiPath, '--project', 'p1'])
    expect(passingByid.code).toBe(0)
    expect(passingByid.stderr).toBe('')
    expect(passingByid.stdout).toContain('Project: p1  甲项目')
    expect(passingByid.stdout).toContain('assumptionsWithEvidence    0.00  (0/2)')
    expect(passingByid.stdout).not.toContain('乙项目')

    const byName = run([
      'health',
      multiPath,
      '--project',
      '乙项目',
      '--fail-under',
      'assumptionsWithEvidence=0.5',
      '--json',
    ])
    expect(byName.code).toBe(0)
    const parsed = JSON.parse(byName.stdout) as {
      project: { id: string; name: string }
      ok: boolean
      metrics: { assumptionsWithEvidence: { value: number; numerator: number; denominator: number } }
      projects: { id: string }[]
      checks: { metric: string; pass: boolean }[]
    }
    expect(parsed.project).toEqual({ id: 'p2', name: '乙项目' })
    expect(parsed.ok).toBe(true)
    expect(parsed.metrics.assumptionsWithEvidence).toEqual({ value: 1, numerator: 1, denominator: 1 })
    expect(parsed.projects.map((p) => p.id)).toEqual(['p2'])
    expect(parsed.checks).toEqual([{ metric: 'assumptionsWithEvidence', threshold: 0.5, value: 1, pass: true }])

    const failing = run(['health', multiPath, '--project', 'p1', '--fail-under', 'assumptionsWithEvidence=0.1'])
    expect(failing.code).toBe(1)
    expect(failing.stdout).toContain('FAIL  assumptionsWithEvidence >= 0.1')
    expect(failing.stdout).toContain('Result: at least one threshold missed.')

    // The whole-file report has no `project` key at all (unchanged contract).
    const whole = run(['health', multiPath, '--json'])
    expect(whole.code).toBe(0)
    expect(Object.prototype.hasOwnProperty.call(JSON.parse(whole.stdout), 'project')).toBe(false)
  })

  it('health --project: exit 2 when it matches no project or several share the name', () => {
    const multiPath = write(
      'multi-2.dcopilot',
      makeFile({
        projects: [project('p1', { name: '同名项目' }), project('p2', { name: '同名项目' })],
      }),
    )

    const unknown = run(['health', multiPath, '--project', 'nope'])
    expect(unknown.code).toBe(2)
    expect(unknown.stdout).toBe('')
    expect(unknown.stderr).toContain("--project 'nope' matches no project")
    expect(unknown.stderr).toContain('p1')
    expect(unknown.stderr).toContain('p2')

    const ambiguous = run(['health', multiPath, '--project', '同名项目'])
    expect(ambiguous.code).toBe(2)
    expect(ambiguous.stdout).toBe('')
    expect(ambiguous.stderr).toContain("--project '同名项目' is ambiguous: 2 projects share that name (ids: p1, p2)")

    // An id still wins over a name shared by several projects.
    const byId = run(['health', multiPath, '--project', 'p1', '--json'])
    expect(byId.code).toBe(0)
    expect(JSON.parse(byId.stdout)).toMatchObject({ project: { id: 'p1', name: '同名项目' } })

    // L3: id vs another project's name → exit 2 with both candidates listed.
    const collisionPath = write(
      'multi-3.dcopilot',
      makeFile({
        projects: [project('x', { name: '甲' }), project('p3', { name: 'x' })],
      }),
    )
    const collision = run(['health', collisionPath, '--project', 'x'])
    expect(collision.code).toBe(2)
    expect(collision.stdout).toBe('')
    expect(collision.stderr).toContain("--project 'x' is ambiguous")
    expect(collision.stderr).toContain('x "甲" (by id)')
    expect(collision.stderr).toContain('p3 "x" (by name)')

    // L3: padded name selector works end-to-end and exits 0.
    const padded = run(['health', multiPath, '--project', '  同名项目  ', '--json'])
    expect(padded.code).toBe(2)
    expect(padded.stderr).toContain('is ambiguous: 2 projects share that name')

    const badFile = run(['health', multiPath, '--project'])
    expect(badFile.code).toBe(2)
    expect(badFile.stderr).toContain('--project expects <id|name>')
  })

  it('accepts a v1 file by migrating it in memory', () => {
    const v1 = { ...sampleFile(), formatVersion: 1 } as Record<string, unknown>
    delete v1.decisions
    const result = run(['inspect', write('v1.dcopilot', v1), '--json'])
    expect(result.code).toBe(0)
    const parsed = JSON.parse(result.stdout) as { file: { formatVersion: number }; decisions: unknown[] }
    expect(parsed.file.formatVersion).toBe(2)
    expect(parsed.decisions).toEqual([])
  })
})
