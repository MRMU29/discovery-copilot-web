import type { ReportBeforeExportPayload } from '@/plugins/hooks'
import { runPluginHook } from '@/services/plugins'

/**
 * 报告导出前的薄封装：调用 `report:before-export` waterfall，返回可能被
 * Tier A 插件改写后的内容/标题。无监听者时与输入等价（runPluginHook 零开销直返）；
 * 不改变 `lib/report-export` 纯函数签名，返回值仍走原有导出链路。
 */
export async function applyReportBeforeExport(
  payload: ReportBeforeExportPayload,
): Promise<ReportBeforeExportPayload> {
  return runPluginHook('report:before-export', payload)
}
