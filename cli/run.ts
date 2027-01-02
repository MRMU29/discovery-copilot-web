import type { DcopilotFile } from '@/services/backup/schema'
import { parseArgv } from './args'
import { buildDiff, renderDiffText } from './diff'
import { buildHealthReport, parseThresholds, renderHealthText, selectProject, type ProjectRow, type Threshold } from './health'
import { helpText, versionLine } from './help'
import { buildInspectReport, renderInspectText } from './inspect'
import { loadDcopilotFile } from './load'

/**
 * Dispatch for the `dcopilot` CLI. All I/O goes through `io` so tests can call
 * this directly; `main.ts` is the only place that touches the real process.
 *
 * Exit-code contract:
 *   0  success
 *   1  health: at least one --fail-under threshold missed
 *   2  usage / argument error (unknown option, bad --fail-under, --project that
 *      matches no project or several same-named projects, wrong file arity)
 *   3  file missing, unreadable, invalid JSON, wrong format, failed validation,
 *      or a formatVersion newer than this build supports
 */

export const EXIT_OK = 0
export const EXIT_THRESHOLD = 1
export const EXIT_USAGE = 2
export const EXIT_BAD_FILE = 3

export interface CliIo {
  stdout(text: string): void
  stderr(text: string): void
}

interface LoadedFile {
  path: string
  file: DcopilotFile
}

function writeJson(io: CliIo, value: unknown): void {
  io.stdout(`${JSON.stringify(value, null, 2)}\n`)
}

/** Loads every path, reporting each failure on stderr; null when any failed. */
function loadAll(paths: string[], io: CliIo): LoadedFile[] | null {
  const loaded: LoadedFile[] = []
  let failed = false
  for (const path of paths) {
    const result = loadDcopilotFile(path)
    if (result.ok) {
      loaded.push({ path: result.path, file: result.file })
      continue
    }
    failed = true
    if (result.kind === 'unreadable') {
      io.stderr(`dcopilot: ${result.message}\n`)
    } else {
      io.stderr(`dcopilot: '${result.path}' is not a usable .dcopilot file:\n`)
      for (const issue of result.issues) io.stderr(`  - ${issue}\n`)
    }
  }
  return failed ? null : loaded
}

export function runCli(argv: string[], io: CliIo): number {
  const parsed = parseArgv(argv)

  if (parsed.kind === 'version') {
    io.stdout(`${versionLine()}\n`)
    return EXIT_OK
  }
  if (parsed.kind === 'help') {
    io.stdout(helpText(parsed.command))
    return EXIT_OK
  }
  if (parsed.kind === 'usage') {
    if (parsed.message === null) {
      io.stderr(helpText(null))
    } else {
      io.stderr(`dcopilot: ${parsed.message}\nRun 'dcopilot --help' for usage.\n`)
    }
    return EXIT_USAGE
  }

  // Arguments are checked before any file is touched, so a bad threshold never
  // half-runs a command.
  let thresholds: Threshold[] = []
  if (parsed.command === 'health' && parsed.failUnder.length > 0) {
    const parsedThresholds = parseThresholds(parsed.failUnder)
    if (!parsedThresholds.ok) {
      io.stderr(`dcopilot: ${parsedThresholds.message}\n`)
      return EXIT_USAGE
    }
    thresholds = parsedThresholds.thresholds
  }

  const loaded = loadAll(parsed.files, io)
  if (loaded === null) return EXIT_BAD_FILE

  if (parsed.command === 'inspect') {
    const report = buildInspectReport(loaded[0]!.path, loaded[0]!.file)
    if (parsed.json) writeJson(io, report)
    else io.stdout(renderInspectText(report))
    return EXIT_OK
  }

  if (parsed.command === 'health') {
    const { path, file } = loaded[0]!
    let project: ProjectRow | undefined
    if (parsed.project !== null) {
      const selection = selectProject(file.projects, parsed.project)
      if (!selection.ok) {
        io.stderr(`dcopilot: ${selection.message}\n`)
        return EXIT_USAGE
      }
      project = selection.project
    }
    const report = buildHealthReport(path, file, thresholds, project ? { project } : undefined)
    if (parsed.json) writeJson(io, report)
    else io.stdout(renderHealthText(report))
    return report.ok ? EXIT_OK : EXIT_THRESHOLD
  }

  const [before, after] = loaded as [LoadedFile, LoadedFile]
  const report = buildDiff(before.path, before.file, after.path, after.file)
  if (parsed.json) writeJson(io, report)
  else io.stdout(renderDiffText(report))
  return EXIT_OK
}
