import { runCli } from './run'

// Process entry for the bundled executable (dist-cli/dcopilot.mjs).
// Everything testable lives in ./run.ts; this file only wires stdio + exit code.
process.exitCode = runCli(process.argv.slice(2), {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
})
