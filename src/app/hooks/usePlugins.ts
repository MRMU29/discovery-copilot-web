import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { getLocale, useT } from '@/lib/i18n'
import { resolvePluginText } from '@/plugins/text'
import type { PluginLocale, PluginRegistrySnapshot } from '@/schemas/plugin'
import {
  executePluginCommand,
  type PluginCommandEnv,
  type PluginPaletteCommand,
} from '@/components/plugins/execute-command'
import { ensurePluginsReady, getPluginRegistry } from '@/services/plugins'

/**
 * 订阅插件注册表快照：首次挂载时触发一次水合（读三张插件表 + 挂内置插件）。
 * 注册表用 useSyncExternalStore 暴露稳定快照，安装/启用/卸载后自动重渲染。
 */
export function usePlugins(): PluginRegistrySnapshot {
  const registry = getPluginRegistry()
  const snapshot = useSyncExternalStore(registry.subscribe, registry.getSnapshot, registry.getSnapshot)
  useEffect(() => {
    let cancelled = false
    void ensurePluginsReady().catch(() => {
      if (!cancelled) {
        // 水合失败时保留 initialized=false，页面呈现空态；下一次操作会重试。
      }
    })
    return () => {
      cancelled = true
    }
  }, [])
  return snapshot
}

export interface PluginCommandRuntime {
  projectId: string | null
  projectName?: string
  projectDescription?: string
  today: string
  navigate: PluginCommandEnv['navigate']
  runBuiltin: PluginCommandEnv['runBuiltin']
  copy: PluginCommandEnv['copy']
}

/**
 * 把所有 active 插件的命令转成命令面板条目：`when === 'project'` 且无项目上下文时
 * 灰显并给出提示；顺序 = 快照顺序（内置在前、已安装按 id），插件内保持声明顺序。
 */
export function usePluginCommands(runtime: PluginCommandRuntime): PluginPaletteCommand[] {
  const snapshot = usePlugins()
  const t = useT()
  const locale = getLocale() as PluginLocale
  const { projectId, projectName, projectDescription, today, navigate, runBuiltin, copy } = runtime
  return useMemo(() => {
    const out: PluginPaletteCommand[] = []
    for (const plugin of snapshot.plugins) {
      if (plugin.status !== 'active') continue
      const dict = plugin.manifest.contributes.i18n
      const pluginName = resolvePluginText(plugin.id, plugin.name, dict, locale)
      for (const command of plugin.manifest.contributes.commands ?? []) {
        const disabled = command.when === 'project' && !projectId
        const title = resolvePluginText(plugin.id, command.title, dict, locale)
        const description = resolvePluginText(plugin.id, command.description, dict, locale)
        const env: PluginCommandEnv = {
          projectId,
          projectName,
          projectDescription,
          today,
          navigate,
          runBuiltin,
          copy,
        }
        out.push({
          id: `plugin-${plugin.id}-${command.id}`,
          label: title,
          hint: disabled ? t('palette.needProject') : description || pluginName,
          disabled,
          run: async () => {
            await executePluginCommand(command.action, env).catch(() => false)
          },
        })
      }
    }
    return out
  }, [snapshot, locale, t, projectId, projectName, projectDescription, today, navigate, runBuiltin, copy])
}