import { aiRequestSchema, type AiRequest } from '@/schemas/entities'
import { aiRequestsRepo } from '@/db/repositories'

/**
 * AI usage ledger + view queries. Service-layer home for the storage side of
 * `src/ai/usage.ts` (which was split into `ai/usage-stats.ts` pure functions +
 * this file); UI and gateway use this module as the single usage entry point.
 */

/** Round to 6 decimals for stable budget math. */
function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6
}

export async function recordAiRequest(input: Omit<AiRequest, 'id'>): Promise<void> {
  await aiRequestsRepo.add(aiRequestSchema.parse(input))
}

/** 账本保留期（§audit P1-5）：超过 12 个月的用量记录在启动时清理。 */
export const AI_USAGE_RETENTION_MONTHS = 12

/**
 * Current-UTC-month usage (§6.4 用量视图/月度熔断口径), local-only.
 * `createdAt` 是索引字段，用 startsWith 走索引区间，不再全表 filter。
 */
export async function getMonthUsage(now: Date = new Date()): Promise<{ totalUsd: number; requestCount: number }> {
  // createdAt 由 nowIso() 写成 UTC ISO 串；月度前缀必须同样按 UTC 取，
  // 否则 UTC+8 的月初/月末会把本地月份错配到 UTC 日期前缀上。
  const ym = now.toISOString().slice(0, 7)
  const rows = await aiRequestsRepo.byMonthPrefix(ym)
  return {
    totalUsd: round6(rows.reduce((sum, r) => sum + (r.estimatedUsd ?? 0), 0)),
    requestCount: rows.length,
  }
}

/**
 * 删除保留期之前的用量记录，返回删除条数（启动时 best-effort 调用）。
 * 只动本机 `ai_requests` 账本，不触碰产品数据；成本预估与月度熔断只看近 12 个月。
 */
export async function pruneOldAiRequests(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - AI_USAGE_RETENTION_MONTHS, 1),
  ).toISOString()
  return aiRequestsRepo.belowCreatedAt(cutoff)
}

/**
 * 用量视图的行集：`createdAt >= sinceIso`，走 createdAt 索引区间。
 * 页面不该自己碰 `db.ai_requests`——口径（窗口起点、排序、聚合）都留在本模块。
 */
export async function listUsageSince(sinceIso: string): Promise<AiRequest[]> {
  return aiRequestsRepo.sinceCreatedAt(sinceIso)
}

export {
  summarizeUsage,
  usageSinceIso,
  usageWindow,
  groupUsageByPrompt,
  USAGE_CSV_COLUMNS,
  usageCsv,
} from '@/ai/usage-stats'
export type { UsageDaySummary, UsageSummary, UsageTaskSummary } from '@/ai/usage-stats'
