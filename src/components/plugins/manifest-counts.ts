import type { PluginManifest } from '@/schemas/plugin'

/** 清单层面的贡献计数（不含 Tier A 代码注册的贡献，仅用于导入预览摘要）。 */
export function manifestCounts(manifest: PluginManifest) {
  const c = manifest.contributes
  return {
    prompts: c.prompts?.length ?? 0,
    commands: c.commands?.length ?? 0,
    templates: c.reportTemplates?.length ?? 0,
    widgets: c.panelWidgets?.length ?? 0,
    i18n: new Set(
      Object.values(c.i18n ?? {}).flatMap((entries) => (entries ? Object.keys(entries) : [])),
    ).size,
  }
}
