// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  executePluginCommand,
  renderCopyText,
  resolveNavigationTarget,
  type PluginCommandEnv,
} from '@/components/plugins/execute-command'

function makeEnv(overrides: Partial<PluginCommandEnv> = {}): PluginCommandEnv & {
  navigated: string[]
  builtins: string[]
  copied: string[]
} {
  const navigated: string[] = []
  const builtins: string[] = []
  const copied: string[] = []
  return {
    projectId: 'p1',
    projectName: '宠物鲜食外卖',
    projectDescription: '城市养宠家庭',
    today: '2026-12-22',
    navigate: (to) => navigated.push(to),
    runBuiltin: (name) => {
      builtins.push(name)
    },
    copy: (text) => {
      copied.push(text)
    },
    navigated,
    builtins,
    copied,
    ...overrides,
  }
}

describe('插件命令执行（execute-command）', () => {
  it('navigate：替换 {{projectId}} 并接受站内路径', async () => {
    const env = makeEnv()
    const ok = await executePluginCommand({ kind: 'navigate', to: '/project/{{projectId}}/report' }, env)
    expect(ok).toBe(true)
    expect(env.navigated).toEqual(['/project/p1/report'])
  })

  it('navigate：运行时拒绝外链、协议相对路径与反斜杠', async () => {
    expect(resolveNavigationTarget('https://evil.example', 'p1')).toBeNull()
    expect(resolveNavigationTarget('//evil.example/x', 'p1')).toBeNull()
    expect(resolveNavigationTarget('/project/{{projectId}}\\x', 'p1')).toBeNull()
    expect(resolveNavigationTarget('/project/{{projectId}}/report', null)).toBeNull()
  })

  it('copy：替换项目变量与 today，未知变量原样保留', async () => {
    const env = makeEnv()
    await executePluginCommand(
      { kind: 'copy', text: '项目：{{project.name}}（{{project.id}}，{{today}}）\n{{project.description}} {{unknown}}' },
      env,
    )
    expect(env.copied[0]).toBe('项目：宠物鲜食外卖（p1，2026-12-22）\n城市养宠家庭 {{unknown}}')
    expect(renderCopyText('{{project.name}}', { projectName: 'X', today: 'T' })).toBe('X')
  })

  it('builtin：只分发到三个内置动作名', async () => {
    const env = makeEnv()
    await executePluginCommand({ kind: 'builtin', name: 'toggle-theme' }, env)
    expect(env.builtins).toEqual(['toggle-theme'])
  })
})
