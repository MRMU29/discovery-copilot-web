import type { CommandName } from './args'
import { METRIC_HELP, METRIC_NAMES } from './health'

/** Version comes from package.json at build time (same `__APP_VERSION__` the app uses). */
export function versionLine(): string {
  return `dcopilot ${__APP_VERSION__}`
}

function metricBlock(): string[] {
  return METRIC_NAMES.map((name) => `  ${name.padEnd(26)} ${METRIC_HELP[name]}`)
}

function exitCodeBlock(command: CommandName): string[] {
  const thresholdLine =
    command === 'health'
      ? '  1  health: at least one --fail-under threshold was not met'
      : '  1  reserved: only `dcopilot health` returns 1 (threshold missed)'
  return [
    'Exit codes',
    '  0  success',
    thresholdLine,
    '  2  usage error: unknown command or option, missing option value, wrong number of files,',
    '     bad --fail-under, or an ambiguous --project (no match, a name shared by several',
    '     projects, or one project id and another project name both matching)',
    '  3  the file could not be read, is not valid JSON, is not a .dcopilot file, or failed validation',
    '     (schema, duplicate ids, broken references, or a formatVersion newer than this build supports)',
  ]
}

function globalHelp(): string {
  return [
    'dcopilot - read-only companion CLI for Discovery Copilot .dcopilot files',
    '',
    'Usage',
    '  dcopilot inspect <file.dcopilot> [--json]',
    '  dcopilot health <file.dcopilot> [--fail-under <metric>=<threshold> ...] [--project <id|name>] [--json]',
    '  dcopilot diff <a.dcopilot> <b.dcopilot> [--json]',
    '  dcopilot --help | --version',
    '',
    'Commands',
    '  inspect   Digest of one backup: projects, assumptions, experiments, decisions, health summary.',
    '  health    Discovery-health ratios; exits 1 when any --fail-under threshold is missed.',
    '  diff      What changed from a to b: decisions, experiment conclusions, project / assumption status.',
    '',
    'Options',
    '  --json        Print machine-readable JSON instead of text.',
    '  --project     health only: restrict the ratios and --fail-under checks to one project (<id|name>).',
    '  -h, --help    This help, or help for one command: dcopilot <command> --help',
    '  --version     Print the dcopilot version.',
    '',
    'Health metrics  (ratios in [0, 1], higher is better; empty denominator = n/a: a threshold of 0',
    '                 means "no requirement" and passes, any positive threshold fails)',
    ...metricBlock(),
    '',
    ...exitCodeBlock('health'),
    '',
    'Notes',
    '  Read-only: never modifies the file, never reads API keys, never touches the network.',
    '  Validation is the app\'s own: format "discovery-copilot", formatVersion 2 (older files are',
    '  migrated in memory), at most 20 MB. A newer formatVersion is refused, never downgraded.',
    '',
    'Examples',
    '  dcopilot inspect backup.dcopilot',
    '  dcopilot inspect backup.dcopilot --json > summary.json',
    '  dcopilot health backup.dcopilot --fail-under assumptionsWithEvidence=0.5',
    '  dcopilot health backup.dcopilot --project p1 --fail-under assumptionsWithEvidence=0.5',
    '  dcopilot diff before.dcopilot after.dcopilot --json',
  ].join('\n') + '\n'
}

function inspectHelp(): string {
  return [
    'dcopilot inspect - digest of one .dcopilot file',
    '',
    'Usage',
    '  dcopilot inspect <file.dcopilot> [--json]',
    '',
    'Prints the projects (with per-project row counts), a compact list of assumptions,',
    'experiments and decisions, and the discovery-health ratios of the whole file.',
    'The JSON form carries the same data as structured objects.',
    '',
    'Options',
    '  --json        Machine-readable JSON instead of text.',
    '  -h, --help    This help.',
    '',
    ...exitCodeBlock('inspect'),
  ].join('\n') + '\n'
}

function healthHelp(): string {
  return [
    'dcopilot health - discovery-health ratios of one .dcopilot file',
    '',
    'Usage',
    '  dcopilot health <file.dcopilot> [--fail-under <metric>=<threshold> ...] [--project <id|name>] [--json]',
    '',
    'Computes the same ratios the app\'s health summary uses (src/lib/discovery-health.ts):',
    '',
    'Metrics',
    ...metricBlock(),
    '',
    'Options',
    '  --fail-under <metric>=<threshold>   Repeatable. Exits 1 when <metric> is below <threshold>.',
    '                                      <threshold> is a number in [0, 1]. A metric whose',
    '                                      denominator is 0 is reported as n/a: threshold 0 is',
    '                                      treated as "no requirement" and passes; any higher',
    '                                      threshold fails. With --project the threshold applies',
    '                                      to that project.',
    '  --project <id|name>                 Restrict ratios and --fail-under checks to one project.',
    '                                      Matched by exact project id, then by exact project name',
    '                                      (surrounding whitespace ignored, case-sensitive). No',
    '                                      match, a name shared by several projects, or an id and',
    '                                      another project name both matching exits 2 with the',
    '                                      candidates listed.',
    '  --json        Machine-readable JSON instead of text.',
    '  -h, --help    This help.',
    '',
    'Examples',
    '  dcopilot health backup.dcopilot',
    '  dcopilot health backup.dcopilot --fail-under assumptionsWithEvidence=0.5',
    '  dcopilot health backup.dcopilot --project p1 --fail-under decisionsWithEvidence=1',
    '  dcopilot health backup.dcopilot --project "Checkout flow" --json',
    '  dcopilot health backup.dcopilot --json --fail-under decisionsWithEvidence=1',
    '',
    ...exitCodeBlock('health'),
    '  (without --fail-under the exit code is 0 even when ratios are low)',
  ].join('\n') + '\n'
}

function diffHelp(): string {
  return [
    'dcopilot diff - what changed between two .dcopilot files',
    '',
    'Usage',
    '  dcopilot diff <a.dcopilot> <b.dcopilot> [--json]',
    '',
    'Matches rows by id and reports, from a to b: decisions added / removed / superseded,',
    'experiments added / removed with status or outcome changes, assumptions added / removed',
    'with status changes, and projects added / removed / renamed / status changes.',
    'Exits 0 whether or not anything changed ("No changes." in text, "identical": true in JSON).',
    '',
    'Options',
    '  --json        Machine-readable JSON instead of text.',
    '  -h, --help    This help.',
    '',
    ...exitCodeBlock('diff'),
  ].join('\n') + '\n'
}

export function helpText(command: CommandName | null): string {
  if (command === 'inspect') return inspectHelp()
  if (command === 'health') return healthHelp()
  if (command === 'diff') return diffHelp()
  return globalHelp()
}
