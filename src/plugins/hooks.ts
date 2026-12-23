import type { PromptTask } from '@/schemas/plugin'

/**
 * Tier A 内置代码插件的事件总线。v1 只有两个宿主事件：
 * - `ai:before-run`：AI 请求发起前，拿到已组装的 instruction / 模板引用，可改写或原样返回；
 * - `report:before-export`：报告导出前，拿到正文与标题，可追加内容（如导出水印）。
 *
 * 任一处 handler 抛错都会被隔离（记录后继续下一个），整体失败不阻断主流程。
 */

export interface AiBeforeRunPayload {
  task: PromptTask
  instruction: string
  options?: {
    tone?: string
    detail?: string
  }
}

export interface ReportBeforeExportPayload {
  content: string
  title: string
  templateRef?: string | null
  /** 导出格式：页脚类插件可只作用于 html / md，不污染 json 数据导出。 */
  format?: 'html' | 'md' | 'json'
}

export interface PluginHookMap {
  'ai:before-run': AiBeforeRunPayload
  'report:before-export': ReportBeforeExportPayload
}

export type PluginHookName = keyof PluginHookMap
export type PluginHookHandler<N extends PluginHookName> = (
  payload: PluginHookMap[N],
) => PluginHookMap[N] | void | Promise<PluginHookMap[N] | void>

type AnyHookHandler = (payload: never) => unknown

export class PluginHookBus {
  private handlers = new Map<string, Map<PluginHookName, AnyHookHandler[]>>()

  register<N extends PluginHookName>(pluginId: string, event: N, handler: PluginHookHandler<N>): void {
    let byEvent = this.handlers.get(pluginId)
    if (!byEvent) {
      byEvent = new Map()
      this.handlers.set(pluginId, byEvent)
    }
    const list = byEvent.get(event) ?? []
    list.push(handler as unknown as AnyHookHandler)
    byEvent.set(event, list)
  }

  handlersFor(pluginId: string, event: PluginHookName): AnyHookHandler[] {
    return this.handlers.get(pluginId)?.get(event) ?? []
  }

  /** 摘除某个插件的全部 handler（停用 / 重放 / 失败回滚时调用）。 */
  clearPlugin(pluginId: string): void {
    this.handlers.delete(pluginId)
  }

  clear(): void {
    this.handlers.clear()
  }
}

/**
 * 顺序执行一条 hook 链；handler 可原地改 payload 或返回新对象。
 * 返回 `undefined` 视为「不改写」；非对象返回值被忽略；异常只上报不抛出。
 */
export async function runHookChain<N extends PluginHookName>(
  handlers: AnyHookHandler[],
  payload: PluginHookMap[N],
  onError?: (error: unknown) => void,
): Promise<PluginHookMap[N]> {
  let current = payload
  for (const handler of handlers) {
    try {
      const result = (await (handler as unknown as (p: PluginHookMap[N]) => unknown)(current)) as unknown
      if (result !== null && typeof result === 'object') {
        current = result as PluginHookMap[N]
      }
    } catch (error) {
      onError?.(error)
    }
  }
  return current
}
