import type { CommandBuiltin, PluginCommandAction } from '@/schemas/plugin'
import { interpolate } from '@/plugins/text'

export interface PluginCommandEnv {
  projectId: string | null
  projectName?: string
  projectDescription?: string
  /** YYYY-MM-DD（本地日期）。 */
  today: string
  navigate: (to: string) => void
  runBuiltin: (name: CommandBuiltin) => void | Promise<void>
  copy: (text: string) => void | Promise<void>
}

export interface PluginPaletteCommand {
  id: string
  label: string
  hint?: string
  disabled?: boolean
  run: () => void | Promise<void>
}

/**
 * 导航目标运行时校验（安装时已做白名单静态校验，这里是第二道闸）：
 * 只允许站内绝对路径（以单个 `/` 开头，不含 `//`、反斜杠、空白或控制字符）。
 */
export function resolveNavigationTarget(to: string, projectId: string | null): string | null {
  let resolved = to
  if (resolved.includes('{{projectId}}')) {
    if (!projectId) return null
    resolved = resolved.replaceAll('{{projectId}}', encodeURIComponent(projectId))
  }
  if (!resolved.startsWith('/') || resolved.startsWith('//')) return null
  if (resolved.includes('\\')) return null
  for (const ch of resolved) {
    const code = ch.charCodeAt(0)
    if (code <= 0x20 || code === 0x7f) return null
  }
  return resolved
}

/** 替换 `copy` 命令文本里的运行时变量（未知变量保留原样）。 */
export function renderCopyText(
  text: string,
  vars: { projectName?: string; projectId?: string | null; projectDescription?: string; today: string },
): string {
  return interpolate(text, {
    'project.name': vars.projectName ?? '',
    'project.id': vars.projectId ?? '',
    'project.description': vars.projectDescription ?? '',
    today: vars.today,
  })
}

/** 执行一条插件命令；导航/内置动作/复制三种 action 都只走宿主提供的能力。 */
export async function executePluginCommand(
  action: PluginCommandAction,
  env: PluginCommandEnv,
): Promise<boolean> {
  switch (action.kind) {
    case 'navigate': {
      const target = resolveNavigationTarget(action.to, env.projectId)
      if (!target) return false
      env.navigate(target)
      return true
    }
    case 'builtin': {
      await env.runBuiltin(action.name)
      return true
    }
    case 'copy': {
      const text = renderCopyText(action.text, {
        projectName: env.projectName,
        projectId: env.projectId,
        projectDescription: env.projectDescription,
        today: env.today,
      })
      await env.copy(text)
      return true
    }
  }
}
