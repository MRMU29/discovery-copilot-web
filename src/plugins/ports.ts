import type { PluginDataRow, PluginInstallRow, PluginPrefRow } from '@/schemas/plugin'

/**
 * 持久化端口的窄接口：注册表只认识这三个端口，不认识 Dexie。
 * `src/services/plugins.ts` 用 repositories 组装真实实现，测试用内存实现。
 */

export interface PluginInstallPort {
  all(): Promise<PluginInstallRow[]>
  get(id: string): Promise<PluginInstallRow | undefined>
  put(row: PluginInstallRow): Promise<void>
  delete(id: string): Promise<void>
  count(): Promise<number>
}

export interface PluginPrefPort {
  all(): Promise<PluginPrefRow[]>
  get(pluginId: string): Promise<PluginPrefRow | undefined>
  put(row: PluginPrefRow): Promise<void>
  delete(pluginId: string): Promise<void>
}

export interface PluginDataPort {
  all(): Promise<PluginDataRow[]>
  byPlugin(pluginId: string): Promise<PluginDataRow[]>
  get(pluginId: string, key: string): Promise<PluginDataRow | undefined>
  put(row: PluginDataRow): Promise<void>
  deleteKey(pluginId: string, key: string): Promise<void>
  deleteByPlugin(pluginId: string): Promise<void>
  clearAll(): Promise<void>
}

export interface PluginStorePort {
  install: PluginInstallPort
  prefs: PluginPrefPort
  data: PluginDataPort
}
