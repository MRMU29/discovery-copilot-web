import { describe, expect, it } from 'vitest'
import { localizeIssue, parseDcopilotFile } from '@/services/backup/import/parse'
import { ROOT_FIELD_PLACEHOLDER, validateDcopilotText } from '@/services/backup/import/validate'
import { assumption, experiment, makeFile, ostNode, project, sampleFile } from './fixtures'

/**
 * Contract of the shared `.dcopilot` validator: the browser's
 * `parseDcopilotFile` translates `key` + `params`, the CLI prints `message`.
 * Both must stay populated for every issue, and the checks themselves must be
 * the single implementation both readers use.
 */

describe('validateDcopilotText — structured issues', () => {
  it('accepts a valid file and returns the normalized payload', () => {
    const result = validateDcopilotText(JSON.stringify(sampleFile()))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.file.projects).toHaveLength(2)
    // zod defaults are applied, so rows are complete even when the file omitted optional fields
    expect(result.file.experiments[2]!.outcome).toBeNull()
  })

  it('reports schema failures as header + field path, keeping the i18n key for the browser', () => {
    const bad = makeFile({ projects: [project('p1', { name: '' })] })
    const result = validateDcopilotText(JSON.stringify(bad))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues[0]).toMatchObject({ key: 'backup.schemaRejected' })
    expect(result.issues[1]).toMatchObject({
      key: 'common.fieldIssue',
      params: { field: 'projects.0.name' },
    })
    expect(result.issues[1]!.message).toContain('projects.0.name')
    for (const issue of result.issues) expect(issue.message.length).toBeGreaterThan(0)
  })

  it('names the table and id of a duplicate row', () => {
    const dup = makeFile({
      projects: [project('p1')],
      assumptions: [assumption('p1', 'a1'), assumption('p1', 'a1')],
    })
    const result = validateDcopilotText(JSON.stringify(dup))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0]).toMatchObject({
      key: 'backup.duplicateId',
      params: { table: 'assumptions', id: 'a1' },
    })
    expect(result.issues[0]!.message).toContain('assumptions')
  })

  it('refuses a newer formatVersion loudly instead of downgrading', () => {
    const newer = { ...sampleFile(), formatVersion: 3 }
    const result = validateDcopilotText(JSON.stringify(newer))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues[0]).toMatchObject({
      key: 'backup.versionTooNew',
      params: { declared: 3, supported: 2 },
    })
    expect(result.issues[0]!.message).toContain('version 3')
    expect(result.issues[0]!.message).toContain('supported 2')
  })

  it('rejects foreign formats, non-object payloads and corrupt JSON with distinct keys', () => {
    const cases: [string, string][] = [
      [JSON.stringify({ ...sampleFile(), format: 'other-app' }), 'backup.badFormat'],
      ['[1,2,3]', 'backup.badShape'],
      ['{"format":"discovery-copilot"', 'backup.badJson'],
    ]
    for (const [text, key] of cases) {
      const result = validateDcopilotText(text)
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.issues[0]!.key).toBe(key)
    }
  })

  it('ignores unknown fields (a newer app may add optional data without bumping formatVersion)', () => {
    const future = sampleFile()
    const assumptions = future.assumptions as Record<string, unknown>[]
    assumptions[0] = { ...assumptions[0], sources: [], futureOptionalField: 'x' }
    const result = validateDcopilotText(JSON.stringify({ ...future, futureTopLevel: { a: 1 } }))
    expect(result.ok).toBe(true)
  })

  it('applies the same byte cap as the app, counted in UTF-8 bytes', () => {
    const text = '中文备份' // 4 characters, 12 bytes
    const tooBig = validateDcopilotText(text, { maxBytes: 11 })
    expect(tooBig.ok).toBe(false)
    if (!tooBig.ok) expect(tooBig.issues[0]!.key).toBe('backup.tooLarge')
  })
})

describe('OST links must stay intra-project (M4)', () => {
  it('rejects an OST node linked to another project\'s assumption', () => {
    const file = makeFile({
      projects: [project('p1'), project('p2')],
      assumptions: [assumption('p2', 'a2')],
      ostNodes: [ostNode('p1', 'n1', { linkedAssumptionId: 'a2' })],
    })
    const result = validateDcopilotText(JSON.stringify(file))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues[0]).toMatchObject({ key: 'backup.integrityRejected' })
    expect(result.issues[1]).toMatchObject({
      key: 'backup.ostCrossProjectAssumption',
      params: { title: 'Node n1' },
      message: 'OST node "Node n1" links to an assumption from another project',
    })
  })

  it('rejects an OST node linked to another project\'s experiment', () => {
    const file = makeFile({
      projects: [project('p1'), project('p2')],
      experiments: [experiment('p2', 'e2')],
      ostNodes: [ostNode('p1', 'n1', { linkedExperimentId: 'e2' })],
    })
    const result = validateDcopilotText(JSON.stringify(file))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues[0]).toMatchObject({ key: 'backup.integrityRejected' })
    expect(result.issues[1]).toMatchObject({
      key: 'backup.ostCrossProjectExperiment',
      params: { title: 'Node n1' },
      message: 'OST node "Node n1" links to an experiment from another project',
    })
  })

  it('accepts same-project links and keeps "missing target" distinct from "other project"', () => {
    const ok = makeFile({
      projects: [project('p1'), project('p2')],
      assumptions: [assumption('p1', 'a1')],
      experiments: [experiment('p1', 'e1')],
      ostNodes: [ostNode('p1', 'n1', { linkedAssumptionId: 'a1', linkedExperimentId: 'e1' })],
    })
    expect(validateDcopilotText(JSON.stringify(ok)).ok).toBe(true)

    const missing = makeFile({
      projects: [project('p1')],
      ostNodes: [ostNode('p1', 'n1', { linkedAssumptionId: 'ghost', linkedExperimentId: 'ghost-e' })],
    })
    const result = validateDcopilotText(JSON.stringify(missing))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues.map((issue) => issue.key)).toEqual([
      'backup.integrityRejected',
      'backup.ostMissingAssumption',
      'backup.ostMissingExperiment',
    ])
  })
})

describe('root-level issue placeholder', () => {
  it('keeps English (root) in the shared issue/message and maps it back to (根) for the browser import', () => {
    expect(ROOT_FIELD_PLACEHOLDER).toBe('(root)')
    const issue = {
      key: 'common.fieldIssue',
      params: { field: ROOT_FIELD_PLACEHOLDER, message: 'Invalid input' },
      message: `${ROOT_FIELD_PLACEHOLDER}: Invalid input`,
    }
    // CLI side: the plain English message is printed verbatim.
    expect(issue.message).toBe('(root): Invalid input')
    // Browser side: the historical localized placeholder comes back.
    expect(localizeIssue(issue)).toBe('字段 (根)：Invalid input')
  })

  it('leaves every other field path and issue untouched', () => {
    expect(
      localizeIssue({
        key: 'common.fieldIssue',
        params: { field: 'projects.0.name', message: 'Too small' },
        message: 'projects.0.name: Too small',
      }),
    ).toBe('字段 projects.0.name：Too small')
    expect(localizeIssue({ key: 'backup.badJson', message: 'file is not valid JSON (x)' })).toBe(
      '文件不是合法 JSON——可能已损坏或导出中断，请重新导出。',
    )
  })

  it('parseDcopilotFile localizes schema issues through the same seam', () => {
    const parsed = parseDcopilotFile(JSON.stringify(makeFile({ projects: [project('p1', { name: '' })] })))
    expect(parsed.ok).toBe(false)
    if (parsed.ok) return
    expect(parsed.issues[0]).toBe('文件未通过 Schema 校验（§7.3），已拒绝导入：')
    expect(parsed.issues[1]).toContain('projects.0.name')
  })
})
