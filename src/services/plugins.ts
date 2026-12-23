import { pluginDataRepo, pluginInstallsRepo, pluginPrefsRepo } from '@/db/repositories'
import { getLocale } from '@/lib/i18n'
import { BUNDLED_PLUGINS } from '@/plugins/bundled'
import type { PluginHookMap, PluginHookName } from '@/plugins/hooks'
import type { PluginStorePort } from '@/plugins/ports'
import {
  PluginRegistry,
  type PluginRegistrySnapshot,
  type ResolvedPluginCommand,
  type ResolvedReportTemplate,
  type ResolvedWidget,
} from '@/plugins/registry'
import type { ValidatePluginResult } from '@/plugins/validate'
import type {
  PluginConfigValues,
  PluginLocale,
  PluginPromptTemplate,
  PromptTask,
  WidgetSlot,
} from '@/schemas/plugin'

/**
 * 插件框架服务层入口：把 Dexie 三张表装配成注册表的窄端口，并暴露给 UI/其他
 * 服务调用的异步函数。注册表本身在 `src/plugins/registry.ts`，不依赖 Dexie。
 */

const dexiePorts: PluginStorePort = {
  install: {
    all: async () => pluginInstallsRepo.all(),
    get: async (id) => pluginInstallsRepo.get(id),
    put: async (row) => {
      await pluginInstallsRepo.put(row)
    },
    delete: async (id) => {
      await pluginInstallsRepo.delete(id)
    },
    count: async () => pluginInstallsRepo.count(),
  },
  prefs: {
    all: async () => pluginPrefsRepo.all(),
    get: async (pluginId) => pluginPrefsRepo.get(pluginId),
    put: async (row) => {
      await pluginPrefsRepo.put(row)
    },
    delete: async (pluginId) => {
      await pluginPrefsRepo.delete(pluginId)
    },
  },
  data: {
    all: async () => pluginDataRepo.all(),
    byPlugin: async (pluginId) => pluginDataRepo.byPlugin(pluginId),
    get: async (pluginId, key) => pluginDataRepo.get(pluginId, key),
    put: async (row) => {
      await pluginDataRepo.put(row)
    },
    deleteKey: async (pluginId, key) => {
      await pluginDataRepo.deleteKey(pluginId, key)
    },
    deleteByPlugin: async (pluginId) => {
      await pluginDataRepo.deleteByPlugin(pluginId)
    },
    clearAll: async () => {
      await pluginDataRepo.clearAll()
    },
  },
}

let registryInstance: PluginRegistry | null = null

export function getPluginRegistry(): PluginRegistry {
  if (!registryInstance) {
    registryInstance = new PluginRegistry({
      ports: dexiePorts,
      appVersion: __APP_VERSION__,
      getLocale: () => getLocale() as PluginLocale,
      bundled: BUNDLED_PLUGINS,
      onError: (pluginId, context, error) => {
        console.warn(`[plugin:${pluginId}] ${context}`, error)
      },
    })
  }
  return registryInstance
}

/**
 * 每次调用都从存储重新水合注册表：插件表很小，但必须在 resetDb / 清产品数据 /
 * 多标签页写入之后仍能看到最新状态（不缓存 hydrate Promise）。
 */
export async function ensurePluginsReady(): Promise<void> {
  await getPluginRegistry().hydrate()
}

export async function reloadPlugins(): Promise<void> {
  await ensurePluginsReady()
}

export function getPluginSnapshot(): PluginRegistrySnapshot {
  return getPluginRegistry().getSnapshot()
}

export async function previewPluginPackage(text: string, source = 'file'): Promise<ValidatePluginResult> {
  await ensurePluginsReady()
  return getPluginRegistry().validatePackage(text, source)
}

export async function installPluginPackage(
  text: string,
  opts: { sourceFileName?: string; source?: string } = {},
): Promise<ValidatePluginResult> {
  await ensurePluginsReady()
  return getPluginRegistry().install(text, opts)
}

export async function upgradePluginPackage(
  text: string,
  opts: { sourceFileName?: string; source?: string } = {},
): Promise<ValidatePluginResult> {
  await ensurePluginsReady()
  return getPluginRegistry().upgrade(text, { ...opts, source: opts.source ?? 'upgrade' })
}

export async function uninstallPlugin(id: string): Promise<boolean> {
  await ensurePluginsReady()
  return getPluginRegistry().uninstall(id)
}

export async function setPluginEnabled(id: string, enabled: boolean): Promise<void> {
  await ensurePluginsReady()
  await getPluginRegistry().setEnabled(id, enabled)
}

export async function setPluginConfig(id: string, patch: Record<string, unknown>): Promise<void> {
  await ensurePluginsReady()
  await getPluginRegistry().setConfig(id, patch)
}

export function getPluginConfig(id: string): PluginConfigValues {
  return getPluginRegistry().getConfig(id)
}

/** 导出声明式插件 package（canonical JSON 文本）；未知或内置插件返回 null。 */
export function exportPluginPackage(id: string): string | null {
  return getPluginRegistry().exportPackage(id)
}

export async function resolvePluginPrompts(task: PromptTask): Promise<PluginPromptTemplate[]> {
  await ensurePluginsReady()
  return getPluginRegistry().resolvePrompt(task)
}

export async function resolvePluginPromptTemplate(ref: string): Promise<PluginPromptTemplate | undefined> {
  await ensurePluginsReady()
  return getPluginRegistry().resolvePromptTemplate(ref)
}

export async function resolvePluginCommands(): Promise<ResolvedPluginCommand[]> {
  await ensurePluginsReady()
  return getPluginRegistry().resolveCommands()
}

export async function resolvePluginReportTemplates(): Promise<ResolvedReportTemplate[]> {
  await ensurePluginsReady()
  return getPluginRegistry().resolveReportTemplates()
}

export async function resolvePluginReportTemplate(ref: string): Promise<ResolvedReportTemplate | undefined> {
  await ensurePluginsReady()
  return getPluginRegistry().resolveReportTemplate(ref)
}

export async function resolvePluginWidgets(slot: WidgetSlot): Promise<ResolvedWidget[]> {
  await ensurePluginsReady()
  return getPluginRegistry().resolveWidgets(slot)
}

export async function runPluginHook<N extends PluginHookName>(
  event: N,
  payload: PluginHookMap[N],
): Promise<PluginHookMap[N]> {
  const registry = getPluginRegistry()
  // 无内置代码插件时零开销：不读库、不水合。
  if (!registry.getSnapshot().initialized && BUNDLED_PLUGINS.length === 0) return payload
  await ensurePluginsReady()
  if (!registry.hasHookHandlers(event)) return payload
  return registry.runHook(event, payload)
}

/** 重新水合注册表（maintenance 清表后调用，避免 UI 继续展示已清除的插件）。 */
export async function refreshPluginRegistryAfterClear(): Promise<void> {
  try {
    await getPluginRegistry().hydrate()
  } catch {
    // 清表/删库过程中数据库可能正关闭；下一次 ensurePluginsReady 会再水合。
  }
}
