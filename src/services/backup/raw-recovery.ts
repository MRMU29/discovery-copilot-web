import { db } from '@/db/db'
import { nowIso } from '@/lib/clock'
import { downloadFile } from '@/lib/download'

export const RAW_RECOVERY_FORMAT = 'discovery-copilot-raw-recovery'
export const RAW_RECOVERY_FORMAT_VERSION = 1

export interface RawRecoveryDump {
  format: typeof RAW_RECOVERY_FORMAT
  formatVersion: typeof RAW_RECOVERY_FORMAT_VERSION
  exportedAt: string
  appVersion: string
  tables: Record<string, unknown[]>
  errors: Record<string, string>
}

/**
 * 坏行逃生口（M6）：绕过 zod / readRows 校验，直接逐表 `toArray()` 原始读取
 * IndexedDB。单表读取失败只记入 `errors`，不中断其他表；保证至少能把还读得出来
 * 的数据交给用户。只读，不修复、不写回、不改 `.dcopilot` / 导入流程。
 */
export async function buildRawRecoveryDump(): Promise<RawRecoveryDump> {
  const tables: Record<string, unknown[]> = {}
  const errors: Record<string, string> = {}
  for (const table of db.tables) {
    try {
      tables[table.name] = await table.toArray()
    } catch (err) {
      tables[table.name] = []
      errors[table.name] = err instanceof Error ? err.message : String(err)
    }
  }
  return {
    format: RAW_RECOVERY_FORMAT,
    formatVersion: RAW_RECOVERY_FORMAT_VERSION,
    exportedAt: nowIso(),
    appVersion: __APP_VERSION__,
    tables,
    errors,
  }
}

export function rawRecoveryFileName(now = new Date()): string {
  const stamp = now.toISOString().slice(0, 10).replaceAll('-', '')
  return `discovery-copilot-raw-recovery-${stamp}.json`
}

/** 读取原始表并下载 JSON；文件名 `discovery-copilot-raw-recovery-YYYYMMDD.json`。 */
export async function downloadRawRecoveryDump(): Promise<RawRecoveryDump> {
  const dump = await buildRawRecoveryDump()
  downloadFile(rawRecoveryFileName(new Date(dump.exportedAt)), JSON.stringify(dump, null, 2), 'application/json')
  return dump
}
