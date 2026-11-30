import type { Experiment } from '@/schemas/entities'

/**
 * 实验停滞判定（v0.2.5）：只对「还没开始 / 正在跑」的实验计时，已完成或已放弃
 * 的不提醒。用 updatedAt 而不是新增截止日期字段——不改数据格式，老数据也能用。
 *
 * 天数由调用方传入 now，保持纯函数；页面在 liveQuery 里取一次时间。
 */

export const STALE_AFTER_DAYS = 14

export function staleDays(experiment: Experiment, now: Date): number | null {
  if (experiment.status !== 'planned' && experiment.status !== 'running') return null
  const updated = Date.parse(experiment.updatedAt)
  if (Number.isNaN(updated)) return null
  const days = Math.floor((now.getTime() - updated) / 86_400_000)
  return days >= STALE_AFTER_DAYS ? days : null
}
