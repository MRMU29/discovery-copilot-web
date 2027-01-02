/**
 * A validation problem found in a `.dcopilot` file, kept independent of how it
 * is presented. `key` + `params` feed the browser's i18n dictionary (the UI
 * stays localized); `message` is the plain English sentence for consumers that
 * have no dictionary at all — the `dcopilot` CLI. Both describe the same check,
 * so the validation logic itself exists once (`./import/validate.ts`).
 */
export interface FileIssue {
  key: string
  params?: Record<string, string | number>
  message: string
}
