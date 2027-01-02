/**
 * Argument parsing for the `dcopilot` CLI — pure, no I/O, so every rule here
 * is unit-testable without spawning anything.
 *
 *   dcopilot inspect <file.dcopilot> [--json]
 *   dcopilot health  <file.dcopilot> [--fail-under <metric>=<threshold> ...]
 *                    [--project <id|name>] [--json]
 *   dcopilot diff    <a.dcopilot> <b.dcopilot> [--json]
 *   dcopilot --help | --version
 *
 * Exit-code mapping lives in `./run.ts`: this module only classifies input.
 */

export const COMMANDS = ['inspect', 'health', 'diff'] as const
export type CommandName = (typeof COMMANDS)[number]

export type ParsedArgv =
  | {
      kind: 'run'
      command: CommandName
      files: string[]
      json: boolean
      failUnder: string[]
      /** `health --project <id|name>`; null means "whole file". */
      project: string | null
    }
  | { kind: 'help'; command: CommandName | null }
  | { kind: 'version' }
  /** `message === null` means no command was given at all (bare `dcopilot`). */
  | { kind: 'usage'; message: string | null }

const HELP_FLAGS = new Set(['--help', '-h'])
const VERSION_FLAGS = new Set(['--version'])

function isCommand(value: string): value is CommandName {
  return (COMMANDS as readonly string[]).includes(value)
}

/** How many positional file arguments each command takes. */
const ARITY: Record<CommandName, number> = { inspect: 1, health: 1, diff: 2 }

export function parseArgv(argv: string[]): ParsedArgv {
  const [first, ...rest] = argv
  if (first === undefined) return { kind: 'usage', message: null }
  if (HELP_FLAGS.has(first)) return { kind: 'help', command: null }
  if (VERSION_FLAGS.has(first)) return { kind: 'version' }
  if (!isCommand(first)) {
    return { kind: 'usage', message: `unknown command '${first}' (expected one of: ${COMMANDS.join(', ')})` }
  }

  const command = first
  let json = false
  let valueFlagsDone = false
  const failUnder: string[] = []
  let project: string | null = null
  const files: string[] = []

  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index]!
    if (!valueFlagsDone && arg === '--') {
      valueFlagsDone = true
      continue
    }
    if (!valueFlagsDone && HELP_FLAGS.has(arg)) return { kind: 'help', command }
    if (!valueFlagsDone && arg.startsWith('-')) {
      if (arg === '--json') {
        json = true
        continue
      }
      if (command === 'health' && (arg === '--fail-under' || arg.startsWith('--fail-under='))) {
        const inline = arg !== '--fail-under'
        const value = inline ? arg.slice('--fail-under='.length) : rest[(index += 1)]
        if (value === undefined || value === '') {
          return { kind: 'usage', message: '--fail-under expects <metric>=<threshold>' }
        }
        if (!inline && value.startsWith('-')) {
          // `--fail-under --json`: the next token is another option, not a value.
          return {
            kind: 'usage',
            message: `--fail-under expects <metric>=<threshold> (got option '${value}')`,
          }
        }
        failUnder.push(value)
        continue
      }
      if (command === 'health' && (arg === '--project' || arg.startsWith('--project='))) {
        const inline = arg !== '--project'
        const value = inline ? arg.slice('--project='.length) : rest[(index += 1)]
        if (value === undefined || value === '') {
          return { kind: 'usage', message: '--project expects <id|name>' }
        }
        if (!inline && value.startsWith('-')) {
          // A value starting with `-` is another option (e.g. `--project --json`),
          // never a project selector; `--project=<id|name>` is the escape hatch.
          return {
            kind: 'usage',
            message: `--project expects <id|name> (got option '${value}'; use --project=<id|name> if the value starts with '-')`,
          }
        }
        if (project !== null) {
          return { kind: 'usage', message: '--project was given more than once' }
        }
        project = value
        continue
      }
      return { kind: 'usage', message: `unknown option '${arg}' for '${command}'` }
    }
    files.push(arg)
  }

  const expected = ARITY[command]
  if (files.length !== expected) {
    const label = command === 'diff' ? '<a.dcopilot> <b.dcopilot>' : '<file.dcopilot>'
    return {
      kind: 'usage',
      message: `'${command}' expects ${expected} file argument${expected > 1 ? 's' : ''}: ${label} (got ${files.length})`,
    }
  }
  return { kind: 'run', command, files, json, failUnder, project }
}
