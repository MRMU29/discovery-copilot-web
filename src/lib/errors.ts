import { translate, type TParams } from '@/lib/i18n'

/** Optional localization metadata for a DomainError (batch D). */
export interface DomainErrorI18n {
  /** Dictionary key rendered by the UI in the active locale. */
  key: string
  /** Interpolation parameters for the dictionary key. */
  params?: TParams
}

/** Domain-layer error with a stable machine code for UI mapping (plan §4.3 error discipline). */
export class DomainError extends Error {
  readonly code: DomainErrorCode
  /** i18n key when this error has a localized UI copy; message stays as the fallback. */
  readonly key?: string
  readonly params?: TParams

  constructor(code: DomainErrorCode, message: string, i18n?: DomainErrorI18n) {
    super(message)
    this.name = 'DomainError'
    this.code = code
    if (i18n) {
      this.key = i18n.key
      this.params = i18n.params
    }
  }
}

/**
 * User-facing description for an error: DomainErrors with an i18n key render in
 * the active locale; every other error keeps its original message unchanged
 * (CLI output and tests that inspect `err.message` are unaffected).
 */
export function describeError(err: unknown, t: typeof translate = translate): string {
  if (err instanceof DomainError && err.key) return t(err.key, err.params)
  return err instanceof Error ? err.message : String(err)
}

export type DomainErrorCode =
  | 'NOT_FOUND'
  | 'CAPACITY_LIMIT'
  | 'PARENT_RULE'
  | 'CYCLE'
  | 'INTEGRITY'
  | 'CORRUPT_ROW'
  | 'SECRET_REJECTED'
  | 'INVALID_INPUT'
