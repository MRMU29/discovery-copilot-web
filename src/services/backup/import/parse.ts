import { translate } from '@/lib/i18n'
import type { FileIssue } from '../issues'
import type { DcopilotFile } from '../schema'
import { ROOT_FIELD_PLACEHOLDER, validateDcopilotText } from './validate'

/**
 * Import — parse / validate / migrate (browser-facing wrapper).
 *
 * 「只读」阶段：任何一步不过都返回 issues，绝不碰数据库。
 * 写入由 `./apply` 在单个事务里完成。
 *
 * The checks themselves live in `./validate.ts` (pure, shared with the offline
 * CLI); this module only localizes their issues with the active dictionary.
 */

export type DcopilotParseResult = { ok: true; file: DcopilotFile } | { ok: false; issues: string[] }

/**
 * The shared validator names an empty zod path `(root)` (the CLI prints that
 * English placeholder verbatim). The browser import has always rendered that
 * slot as `(根)` in every language, so the placeholder is mapped back here at
 * the localization seam — the dictionaries stay untouched.
 */
const BROWSER_ROOT_FIELD = '(根)'

/** Translates one shared-validator issue for the browser, restoring `(根)` for the root slot. */
export function localizeIssue(issue: FileIssue): string {
  const params =
    issue.key === 'common.fieldIssue' && issue.params?.field === ROOT_FIELD_PLACEHOLDER
      ? { ...issue.params, field: BROWSER_ROOT_FIELD }
      : issue.params
  return translate(issue.key, params)
}

export function parseDcopilotFile(
  text: string,
  options?: { maxBytes?: number },
): DcopilotParseResult {
  const result = validateDcopilotText(text, options)
  if (result.ok) return result
  return {
    ok: false,
    issues: result.issues.map(localizeIssue),
  }
}
