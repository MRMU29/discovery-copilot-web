import { readFileSync } from 'node:fs'
import type { DcopilotFile } from '@/services/backup/schema'
import { validateDcopilotText } from '@/services/backup/import/validate'

/**
 * Reads and validates one `.dcopilot` file for the CLI.
 *
 * The validation is the app's own (`validateDcopilotText`): byte cap → JSON →
 * shape → format → migration chain → zod schema → duplicate ids → referential
 * integrity. Nothing is written back, nothing is migrated on disk, no API key
 * or network is involved.
 */

export type LoadResult =
  | { ok: true; path: string; file: DcopilotFile }
  | { ok: false; path: string; kind: 'unreadable'; message: string }
  | { ok: false; path: string; kind: 'invalid'; issues: string[] }

export function loadDcopilotFile(path: string): LoadResult {
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch (error) {
    return { ok: false, path, kind: 'unreadable', message: describeReadError(path, error) }
  }
  const result = validateDcopilotText(text)
  if (result.ok) return { ok: true, path, file: result.file }
  return { ok: false, path, kind: 'invalid', issues: result.issues.map((issue) => issue.message) }
}

function describeReadError(path: string, error: unknown): string {
  const code = (error as NodeJS.ErrnoException | null)?.code
  if (code === 'ENOENT') return `cannot read '${path}': no such file or directory`
  if (code === 'EISDIR') return `cannot read '${path}': is a directory, not a .dcopilot file`
  if (code === 'EACCES' || code === 'EPERM') return `cannot read '${path}': permission denied`
  const detail = error instanceof Error ? error.message : String(error)
  return `cannot read '${path}': ${detail}`
}
