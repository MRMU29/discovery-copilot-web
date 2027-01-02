import type { DcopilotFile } from '@/services/backup/schema'

/** Provenance of a loaded file, shared by every command's report. */
export interface FileMeta {
  path: string
  format: string
  formatVersion: number
  appVersion: string
  exportedAt: string
}

export function fileMeta(path: string, file: DcopilotFile): FileMeta {
  return {
    path,
    format: file.format,
    formatVersion: file.formatVersion,
    appVersion: file.appVersion,
    exportedAt: file.exportedAt,
  }
}

/** One-line header for human-readable output. */
export function fileHeadline(meta: FileMeta): string {
  return `${meta.path}  (${meta.format} v${meta.formatVersion}, exported ${meta.exportedAt}, app ${meta.appVersion})`
}

/** 0..1 ratio with two decimals; `n/a` when the denominator is empty. */
export function formatRatio(value: number | null): string {
  return value === null ? 'n/a' : value.toFixed(2)
}
