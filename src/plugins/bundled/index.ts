import type { BundledPlugin } from '@/plugins/host'
import { exportWatermarkPlugin } from '@/plugins/bundled/export-watermark'
import { evidenceCoverageWidgetPlugin } from '@/plugins/bundled/evidence-coverage-widget'

/**
 * 随应用发布的内置 Tier A 插件（代码定义，不可卸载/导出，仅启停与配置）。
 * 只登记 `definePlugin` 定义；实际 apply / 回滚 / 配置重放由 `PluginRuntime` 驱动。
 */
export const BUNDLED_PLUGINS: readonly BundledPlugin[] = [
  { manifest: exportWatermarkPlugin.manifest, plugin: exportWatermarkPlugin },
  { manifest: evidenceCoverageWidgetPlugin.manifest, plugin: evidenceCoverageWidgetPlugin },
]