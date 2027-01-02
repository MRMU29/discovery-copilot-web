import type { z } from 'zod'
import { DomainError } from '@/lib/errors'

/**
 * 读路径容错收口（C3）：所有服务的「表行 → 领域对象」都走这里。
 *
 * - `schema.parse(row)` 用 zod 默认值补齐旧行缺失的可选字段（例如
 *   assumption 旧行缺 confidence/status/priorityScore/sources）。
 * - 无法修复的坏行抛 `DomainError('CORRUPT_ROW')`，文案保持
 *   `<实体>数据损坏且无法规范化: <id>`，id 缺失时占位 `(unknown id)`。
 * - label 传 i18n 词典键（批次 D），UI 用 `describeError` 按当前语言渲染；
 *   `message` 仍用中文兜底文案，供 CLI / 日志 / 旧测试读取。
 *
 * 只依赖 zod 与 `@/lib/errors`，不碰 db / repos，服务层任何读入口都可复用。
 */
export type RowLabelKey =
  | 'errors.rowCodec.corruptRow.assumption'
  | 'errors.rowCodec.corruptRow.experiment'
  | 'errors.rowCodec.corruptRow.ostNode'
  | 'errors.rowCodec.corruptRow.report'
  | 'errors.rowCodec.corruptRow.decision'
  | 'errors.rowCodec.corruptRow.provider'

const ROW_LABEL_FALLBACKS: Record<RowLabelKey, string> = {
  'errors.rowCodec.corruptRow.assumption': '假设',
  'errors.rowCodec.corruptRow.experiment': '实验',
  'errors.rowCodec.corruptRow.ostNode': 'OST 节点',
  'errors.rowCodec.corruptRow.report': '报告',
  'errors.rowCodec.corruptRow.decision': '决策',
  'errors.rowCodec.corruptRow.provider': 'Provider 配置',
}

export function readRow<T>(schema: z.ZodType<T>, label: RowLabelKey, row: unknown): T {
  try {
    return schema.parse(row)
  } catch {
    const id = String((row as { id?: unknown } | null | undefined)?.id ?? '(unknown id)')
    throw new DomainError('CORRUPT_ROW', `${ROW_LABEL_FALLBACKS[label]}数据损坏且无法规范化: ${id}`, {
      key: label,
      params: { id },
    })
  }
}

/** `readRow` 的列表映射版：保持逐行相同的校验与错误文案。 */
export function readRows<T>(schema: z.ZodType<T>, label: RowLabelKey, rows: unknown[]): T[] {
  return rows.map((row) => readRow(schema, label, row))
}
