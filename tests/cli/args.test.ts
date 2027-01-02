import { describe, expect, it } from 'vitest'
import { COMMANDS, parseArgv } from '../../cli/args'

describe('parseArgv — global forms', () => {
  it('treats a bare invocation as "no command"', () => {
    expect(parseArgv([])).toEqual({ kind: 'usage', message: null })
  })

  it('recognises --help / -h, globally and after a command', () => {
    expect(parseArgv(['--help'])).toEqual({ kind: 'help', command: null })
    expect(parseArgv(['-h'])).toEqual({ kind: 'help', command: null })
    expect(parseArgv(['health', '--help'])).toEqual({ kind: 'help', command: 'health' })
    expect(parseArgv(['inspect', 'backup.dcopilot', '-h'])).toEqual({ kind: 'help', command: 'inspect' })
  })

  it('recognises --version', () => {
    expect(parseArgv(['--version'])).toEqual({ kind: 'version' })
  })

  it('rejects unknown commands with the list of valid ones', () => {
    const parsed = parseArgv(['export', 'a.dcopilot'])
    expect(parsed.kind).toBe('usage')
    if (parsed.kind !== 'usage') return
    expect(parsed.message).toContain("unknown command 'export'")
    for (const command of COMMANDS) expect(parsed.message).toContain(command)
  })
})

describe('parseArgv — per-command forms', () => {
  it('parses inspect with and without --json, flags before or after the file', () => {
    expect(parseArgv(['inspect', 'a.dcopilot'])).toEqual({
      kind: 'run',
      command: 'inspect',
      files: ['a.dcopilot'],
      json: false,
      failUnder: [],
      project: null,
    })
    expect(parseArgv(['inspect', '--json', 'a.dcopilot'])).toMatchObject({ json: true, files: ['a.dcopilot'] })
    expect(parseArgv(['inspect', 'a.dcopilot', '--json'])).toMatchObject({ json: true, files: ['a.dcopilot'] })
  })

  it('parses repeated --fail-under in both spellings', () => {
    const parsed = parseArgv([
      'health',
      'a.dcopilot',
      '--fail-under',
      'assumptionsWithEvidence=0.5',
      '--fail-under=decisionsWithEvidence=1',
      '--json',
    ])
    expect(parsed).toEqual({
      kind: 'run',
      command: 'health',
      files: ['a.dcopilot'],
      json: true,
      failUnder: ['assumptionsWithEvidence=0.5', 'decisionsWithEvidence=1'],
      project: null,
    })
  })

  it('parses --project in both spellings for health only', () => {
    expect(parseArgv(['health', 'a.dcopilot', '--project', 'p1'])).toMatchObject({
      kind: 'run',
      command: 'health',
      project: 'p1',
      json: false,
    })
    expect(parseArgv(['health', '--project=对账助手', 'a.dcopilot', '--json'])).toMatchObject({
      kind: 'run',
      command: 'health',
      project: '对账助手',
      json: true,
    })
  })

  it('rejects a missing option value when the next token is another option (L4)', () => {
    const project = parseArgv(['health', 'a.dcopilot', '--project', '--json'])
    expect(project.kind).toBe('usage')
    if (project.kind === 'usage') {
      expect(project.message).toContain('--project expects <id|name>')
      expect(project.message).toContain("got option '--json'")
      expect(project.message).toContain('--project=<id|name>')
    }

    const failUnder = parseArgv(['health', 'a.dcopilot', '--fail-under', '--json'])
    expect(failUnder.kind).toBe('usage')
    if (failUnder.kind === 'usage') {
      expect(failUnder.message).toContain('--fail-under expects <metric>=<threshold>')
      expect(failUnder.message).toContain("got option '--json'")
    }

    // The `=` spelling is the escape hatch for values that legitimately start with `-`.
    expect(parseArgv(['health', 'a.dcopilot', '--project', '-weird-id'])).toMatchObject({
      kind: 'usage',
    })
    expect(parseArgv(['health', 'a.dcopilot', '--project=-weird-id'])).toMatchObject({
      kind: 'run',
      project: '-weird-id',
    })
    expect(parseArgv(['health', 'a.dcopilot', '--json', '--project', 'p1'])).toMatchObject({
      kind: 'run',
      project: 'p1',
      json: true,
    })
  })

  it('rejects a --project without a value, repeated, or on another command', () => {
    const missing = parseArgv(['health', 'a.dcopilot', '--project'])
    expect(missing.kind).toBe('usage')
    if (missing.kind === 'usage') expect(missing.message).toContain('--project expects <id|name>')

    const empty = parseArgv(['health', 'a.dcopilot', '--project='])
    expect(empty.kind).toBe('usage')
    if (empty.kind === 'usage') expect(empty.message).toContain('--project expects <id|name>')

    const twice = parseArgv(['health', 'a.dcopilot', '--project', 'p1', '--project', 'p2'])
    expect(twice.kind).toBe('usage')
    if (twice.kind === 'usage') expect(twice.message).toContain('--project was given more than once')

    for (const command of ['inspect', 'diff']) {
      const parsed = parseArgv(
        command === 'diff' ? ['diff', 'a.dcopilot', 'b.dcopilot', '--project', 'p1'] : ['inspect', 'a.dcopilot', '--project', 'p1'],
      )
      expect(parsed.kind, command).toBe('usage')
      if (parsed.kind === 'usage') expect(parsed.message, command).toContain("unknown option '--project'")
    }
  })

  it('rejects a trailing --fail-under without a value', () => {
    const parsed = parseArgv(['health', 'a.dcopilot', '--fail-under'])
    expect(parsed.kind).toBe('usage')
    if (parsed.kind === 'usage') expect(parsed.message).toContain('--fail-under expects <metric>=<threshold>')
  })

  it('rejects --fail-under on commands other than health', () => {
    const parsed = parseArgv(['inspect', 'a.dcopilot', '--fail-under', 'assumptionsWithEvidence=0.5'])
    expect(parsed.kind).toBe('usage')
    if (parsed.kind === 'usage') expect(parsed.message).toContain("unknown option '--fail-under'")
  })

  it('enforces the file arity of each command', () => {
    expect(parseArgv(['inspect']).kind).toBe('usage')
    expect(parseArgv(['inspect', 'a.dcopilot', 'b.dcopilot']).kind).toBe('usage')
    expect(parseArgv(['health']).kind).toBe('usage')
    expect(parseArgv(['diff', 'a.dcopilot']).kind).toBe('usage')
    expect(parseArgv(['diff', 'a.dcopilot', 'b.dcopilot'])).toMatchObject({
      kind: 'run',
      command: 'diff',
      files: ['a.dcopilot', 'b.dcopilot'],
    })
    expect(parseArgv(['diff', 'a', 'b', 'c']).kind).toBe('usage')
  })

  it('rejects unknown options', () => {
    const parsed = parseArgv(['inspect', 'a.dcopilot', '--pretty'])
    expect(parsed.kind).toBe('usage')
    if (parsed.kind === 'usage') expect(parsed.message).toContain("unknown option '--pretty'")
  })

  it('treats everything after -- as a file name', () => {
    expect(parseArgv(['inspect', '--', '--json'])).toMatchObject({
      kind: 'run',
      files: ['--json'],
      json: false,
    })
  })
})
