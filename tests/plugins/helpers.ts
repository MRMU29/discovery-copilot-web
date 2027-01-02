import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { validatePluginPackage, type ValidatePluginContext, type ValidatePluginResult } from '@/plugins/validate'

/** 当前应用版本：唯一来源是 package.json，抬版本无需改测试（插件清单里的 minAppVersion 才是夹具数据）。 */
const packageJson = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as { version: string }
export const APP_VERSION = packageJson.version

export const ctx: ValidatePluginContext = {
  appVersion: APP_VERSION,
  bundledIds: [],
  installed: [],
  source: 'file',
}

export function makeManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    $schema: 'dc-plugin/1',
    id: 'sample-pack',
    name: '示例插件包',
    version: '1.0.0',
    apiVersion: 1,
    minAppVersion: '0.2.8',
    enabledByDefault: true,
    description: '用于测试的示例插件包。',
    author: 'tester',
    license: 'MIT',
    capabilities: ['ai.prompt'],
    contributes: {
      prompts: [
        {
          task: 'identify-assumptions',
          id: 'sample-prompt',
          version: '1.0.0',
          title: '示例模板',
          description: '示例描述',
          instruction: '你是产品发现教练，请使用 {{language}} 输出，语气 {{tone}}，详略 {{detail}}。',
        },
      ],
    },
    ...overrides,
  }
}

export function checkManifest(
  overrides: Record<string, unknown> = {},
  context: Partial<ValidatePluginContext> = {},
): ValidatePluginResult {
  return validatePluginPackage(JSON.stringify(makeManifest(overrides)), { ...ctx, ...context })
}

export function codes(result: ValidatePluginResult): string[] {
  return result.problems.map((problem) => problem.code)
}
